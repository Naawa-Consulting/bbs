import { NextRequest, NextResponse } from "next/server";
import { getRequestAuthz } from "../../_lib/authz";
import { getSupabaseAdminConfig, supabaseAdminPostgrest, supabaseAuthAdmin } from "../../_lib/supabase-admin";
import { adminUserStatus, emailLang, type AuthAdminUser } from "../../_lib/admin-users";
import { loadScopeTaxonomy, saveUserAccess, type UserScopesInput } from "../../_lib/user-access";

export const dynamic = "force-dynamic";

const ALLOWED_ROLES = new Set(["owner", "admin", "analyst", "viewer"]);

function normalizeRole(value: unknown) {
  const role = typeof value === "string" ? value.trim().toLowerCase() : "";
  return ALLOWED_ROLES.has(role) ? role : "viewer";
}

async function supabaseAuthRequest(
  path: string,
  init: {
    method?: "GET" | "POST" | "PATCH" | "DELETE";
    body?: unknown;
    headers?: Record<string, string>;
  } = {}
) {
  const { url, serviceRoleKey } = getSupabaseAdminConfig();
  const method = init.method || "GET";
  const response = await fetch(`${url}/auth/v1/${path.replace(/^\/+/, "")}`, {
    method,
    headers: {
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
      "Content-Type": "application/json",
      ...init.headers,
    },
    body: init.body == null ? undefined : JSON.stringify(init.body),
    cache: "no-store",
  });
  const text = await response.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  return { response, data };
}

async function requireAdminAccess(request: NextRequest) {
  const authz = await getRequestAuthz(request);
  if (!authz.is_admin_module_allowed) {
    return {
      denied: NextResponse.json({ detail: "Forbidden: insufficient permissions" }, { status: 403 }),
      authz,
    };
  }
  return { denied: null, authz };
}

export async function GET(request: NextRequest) {
  const { denied } = await requireAdminAccess(request);
  if (denied) return denied;

  const [usersResult, rolesResult, permissionsResult, scopesResult, taxonomy] = await Promise.all([
    supabaseAuthAdmin("users?per_page=1000&page=1"),
    supabaseAdminPostgrest("user_roles?select=user_id,role"),
    supabaseAdminPostgrest("user_permissions?select=user_id,permission"),
    supabaseAdminPostgrest("user_access_scopes?select=user_id,scope_type"),
    loadScopeTaxonomy().catch(() => []),
  ]);

  if (!usersResult.response.ok) {
    return NextResponse.json(
      { detail: "Failed to load auth users.", error: usersResult.data },
      { status: usersResult.response.status || 500 }
    );
  }

  const roleByUser = new Map<string, string>();
  if (Array.isArray(rolesResult.data)) {
    for (const row of rolesResult.data as Array<{ user_id?: string; role?: string }>) {
      if (typeof row.user_id === "string") {
        roleByUser.set(row.user_id, normalizeRole(row.role));
      }
    }
  }

  const canToggleByUser = new Set<string>();
  if (Array.isArray(permissionsResult.data)) {
    for (const row of permissionsResult.data as Array<{ user_id?: string; permission?: string }>) {
      if (typeof row.user_id === "string" && row.permission === "brands.toggle") {
        canToggleByUser.add(row.user_id);
      }
    }
  }

  const scopeCountsByUser = new Map<
    string,
    { market_sector: number; market_subsector: number; market_category: number }
  >();
  if (Array.isArray(scopesResult.data)) {
    for (const row of scopesResult.data as Array<{ user_id?: string; scope_type?: string }>) {
      if (typeof row.user_id !== "string") continue;
      const current = scopeCountsByUser.get(row.user_id) || {
        market_sector: 0,
        market_subsector: 0,
        market_category: 0,
      };
      const type = typeof row.scope_type === "string" ? row.scope_type.toLowerCase() : "";
      if (type === "market_sector" || type === "sector") current.market_sector += 1;
      if (type === "market_subsector" || type === "subsector") current.market_subsector += 1;
      if (type === "market_category" || type === "category") current.market_category += 1;
      scopeCountsByUser.set(row.user_id, current);
    }
  }

  const usersPayload = usersResult.data as { users?: AuthAdminUser[] };
  const users = Array.isArray(usersPayload?.users) ? usersPayload.users : [];
  const items = users
    .map((user) => {
      const id = typeof user.id === "string" ? user.id : "";
      if (!id) return null;
      const role = normalizeRole(roleByUser.get(id));
      const status = adminUserStatus(user);
      return {
        id,
        email: typeof user.email === "string" ? user.email : null,
        role,
        status,
        lang: emailLang(user.user_metadata?.lang),
        created_at: user.created_at ?? null,
        invited_at: user.invited_at ?? null,
        last_sign_in_at: user.last_sign_in_at ?? null,
        email_confirmed_at: user.email_confirmed_at ?? null,
        disabled: status === "disabled",
        can_toggle_brands: role === "owner" || role === "admin" || canToggleByUser.has(id),
        scope_counts: scopeCountsByUser.get(id) || { market_sector: 0, market_subsector: 0, market_category: 0 },
      };
    })
    .filter((item): item is NonNullable<typeof item> => Boolean(item))
    .sort((a, b) => {
      const emailA = a.email || "";
      const emailB = b.email || "";
      return emailA.localeCompare(emailB);
    });

  return NextResponse.json({ items, taxonomy });
}

export async function POST(request: NextRequest) {
  const { denied } = await requireAdminAccess(request);
  if (denied) return denied;

  // B-020: la invitación trae rol, idioma de los correos, permiso de marcas y alcances en un solo paso.
  const payload = (await request.json().catch(() => ({}))) as {
    email?: string;
    role?: string;
    lang?: string;
    can_toggle_brands?: boolean;
    scopes?: UserScopesInput;
  };
  const email = typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "";
  const role = normalizeRole(payload.role);
  const lang = emailLang(payload.lang);
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ detail: "A valid email is required." }, { status: 400 });
  }

  const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || request.nextUrl.origin).replace(/\/+$/, "");
  const redirectTo = `${siteUrl}/auth/callback?next=${encodeURIComponent("/auth/reset")}`;

  const inviteResult = await supabaseAuthRequest("invite", {
    method: "POST",
    body: {
      email,
      // Las plantillas de correo de Supabase eligen idioma con {{ .Data.lang }}.
      data: { invited_by_bbs_admin: true, lang },
      redirect_to: redirectTo,
    },
  });

  if (!inviteResult.response.ok) {
    const detail =
      (inviteResult.data as { message?: string; error_description?: string } | null)?.message ||
      (inviteResult.data as { message?: string; error_description?: string } | null)?.error_description ||
      "Failed to invite user.";
    const normalized = detail.toLowerCase();
    const status = normalized.includes("already") || normalized.includes("exists") ? 409 : 500;
    return NextResponse.json(
      {
        detail:
          status === 409
            ? "User already exists. Use password recovery for this email."
            : "Failed to create user invitation.",
        error: inviteResult.data,
      },
      { status }
    );
  }

  const invitePayload = (inviteResult.data || {}) as {
    id?: string;
    user?: { id?: string };
  };
  let userId = "";
  if (typeof invitePayload.id === "string" && invitePayload.id) {
    userId = invitePayload.id;
  } else if (invitePayload.user && typeof invitePayload.user.id === "string" && invitePayload.user.id) {
    userId = invitePayload.user.id;
  } else {
    const usersResult = await supabaseAuthAdmin("users?per_page=1000&page=1");
    const usersPayload = usersResult.data as { users?: AuthAdminUser[] } | null;
    const users = Array.isArray(usersPayload?.users) ? usersPayload!.users! : [];
    const matched = users.find((user) => (user.email || "").toLowerCase() === email);
    if (matched?.id) userId = matched.id;
  }

  if (!userId) {
    return NextResponse.json(
      {
        detail: "Invitation sent, but user id could not be resolved for role assignment.",
        invite: { sent: true, method: "invite" },
      },
      { status: 202 }
    );
  }

  const roleResult = await supabaseAdminPostgrest("user_roles?on_conflict=user_id", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=representation" },
    body: [{ user_id: userId, role }],
  });
  const access = await saveUserAccess(userId, { can_toggle_brands: payload.can_toggle_brands, scopes: payload.scopes });
  // La invitación ya salió: si el rol o los accesos no se guardaron se avisa, pero sin error, para corregir
  // desde el detalle del usuario en lugar de reinvitar.
  const warnings: string[] = [];
  if (!roleResult.response.ok) warnings.push("role");
  if (!access.ok) warnings.push("access");

  return NextResponse.json({
    ok: true,
    warnings,
    user: {
      id: userId,
      email,
      role,
      lang,
    },
    invite: {
      sent: true,
      method: "invite",
      manual_link: null,
      error: null,
    },
  });
}
