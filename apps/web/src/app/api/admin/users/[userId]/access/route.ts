import { NextRequest, NextResponse } from "next/server";
import { getRequestAuthz } from "../../../../_lib/authz";
import { supabaseAdminPostgrest } from "../../../../_lib/supabase-admin";
import { normalizeStrings, saveUserAccess } from "../../../../_lib/user-access";

export const dynamic = "force-dynamic";

async function requireAdminAccess(request: NextRequest) {
  const authz = await getRequestAuthz(request);
  if (!authz.is_admin_module_allowed) {
    return {
      denied: NextResponse.json({ detail: "Forbidden: insufficient permissions" }, { status: 403 }),
    };
  }
  return { denied: null };
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ userId: string }> }
) {
  const { denied } = await requireAdminAccess(request);
  if (denied) return denied;

  const userId = (await context.params).userId;
  if (!userId) {
    return NextResponse.json({ detail: "User id is required." }, { status: 400 });
  }

  const [permissionsResult, scopesResult, taxonomyResult] = await Promise.all([
    supabaseAdminPostgrest(
      `user_permissions?select=permission&user_id=eq.${encodeURIComponent(userId)}`
    ),
    supabaseAdminPostgrest(
      `user_access_scopes?select=scope_type,scope_key&user_id=eq.${encodeURIComponent(userId)}`
    ),
    supabaseAdminPostgrest("study_catalog?select=market_sector,market_subsector,market_category"),
  ]);
  const effectiveTaxonomyResult =
    taxonomyResult.response.ok
      ? taxonomyResult
      : await supabaseAdminPostgrest("study_catalog?select=sector,subsector,category");

  const canToggleBrands =
    Array.isArray(permissionsResult.data) &&
    (permissionsResult.data as Array<{ permission?: string }>).some(
      (row) => row.permission === "brands.toggle"
    );

  const scopes = { market_sector: [] as string[], market_subsector: [] as string[], market_category: [] as string[] };
  if (Array.isArray(scopesResult.data)) {
    for (const row of scopesResult.data as Array<{ scope_type?: string; scope_key?: string }>) {
      const key = typeof row.scope_key === "string" ? row.scope_key.trim() : "";
      const type = typeof row.scope_type === "string" ? row.scope_type.toLowerCase() : "";
      if (!key) continue;
      if (type === "market_sector" || type === "sector") scopes.market_sector.push(key);
      if (type === "market_subsector" || type === "subsector") scopes.market_subsector.push(key);
      if (type === "market_category" || type === "category") scopes.market_category.push(key);
    }
  }

  let taxonomy: Array<{ sector: string; subsector: string; category: string }> = [];
  const available = { market_sector: [] as string[], market_subsector: [] as string[], market_category: [] as string[] };
  if (Array.isArray(effectiveTaxonomyResult.data)) {
    const sectorSet = new Set<string>();
    const subsectorSet = new Set<string>();
    const categorySet = new Set<string>();
    const tripleSet = new Set<string>();
    for (const row of effectiveTaxonomyResult.data as Array<{
      market_sector?: string | null;
      market_subsector?: string | null;
      market_category?: string | null;
      sector?: string | null;
      subsector?: string | null;
      category?: string | null;
    }>) {
      const sector = row.market_sector || row.sector;
      const subsector = row.market_subsector || row.subsector;
      const category = row.market_category || row.category;
      if (typeof sector === "string" && sector.trim()) sectorSet.add(sector.trim());
      // Ternas para el árbol de alcances (B-020); las listas planas de abajo se conservan.
      tripleSet.add(JSON.stringify([sector?.trim() || "", subsector?.trim() || "", category?.trim() || ""]));
      if (typeof row.market_subsector === "string" && row.market_subsector.trim()) {
        subsectorSet.add(row.market_subsector.trim());
      }
      if (typeof subsector === "string" && subsector.trim()) {
        subsectorSet.add(subsector.trim());
      }
      if (typeof row.market_category === "string" && row.market_category.trim()) {
        categorySet.add(row.market_category.trim());
      }
      if (typeof category === "string" && category.trim()) {
        categorySet.add(category.trim());
      }
    }
    available.market_sector = Array.from(sectorSet).sort();
    available.market_subsector = Array.from(subsectorSet).sort();
    available.market_category = Array.from(categorySet).sort();
    taxonomy = Array.from(tripleSet).map((value) => {
      const [sector, subsector, category] = JSON.parse(value) as [string, string, string];
      return { sector, subsector, category };
    });
  }

  return NextResponse.json({
    user_id: userId,
    can_toggle_brands: canToggleBrands,
    scopes: {
      market_sector: normalizeStrings(scopes.market_sector),
      market_subsector: normalizeStrings(scopes.market_subsector),
      market_category: normalizeStrings(scopes.market_category),
    },
    available,
    taxonomy,
  });
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ userId: string }> }
) {
  const { denied } = await requireAdminAccess(request);
  if (denied) return denied;

  const userId = (await context.params).userId;
  if (!userId) {
    return NextResponse.json({ detail: "User id is required." }, { status: 400 });
  }

  const payload = (await request.json().catch(() => ({}))) as {
    can_toggle_brands?: boolean;
    scopes?: { market_sector?: string[]; market_subsector?: string[]; market_category?: string[] };
  };

  const result = await saveUserAccess(userId, payload);
  if (!result.ok) {
    return NextResponse.json({ detail: result.detail, error: result.error }, { status: result.status });
  }
  return NextResponse.json({
    ok: true,
    user_id: userId,
    can_toggle_brands: Boolean(payload.can_toggle_brands),
    scope_mode: result.scope_mode,
    scopes: result.scopes,
  });
}
