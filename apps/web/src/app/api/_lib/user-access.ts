// Guardado del permiso de marcas y de los alcances de un usuario. Lo usan la edición de accesos
// (`admin/users/[userId]/access`) y la invitación (`admin/users` POST), que ya trae los accesos (B-020).
import { supabaseAdminPostgrest } from "./supabase-admin";

export type UserScopesInput = {
  market_sector?: string[];
  market_subsector?: string[];
  market_category?: string[];
};

export type SaveUserAccessResult =
  | {
      ok: true;
      scope_mode: "market" | "legacy";
      scopes: { market_sector: string[]; market_subsector: string[]; market_category: string[] };
    }
  | { ok: false; status: number; detail: string; error: unknown };

/** Ternas sector–subsector–categoría del catálogo de estudios, para el árbol de alcances. */
export async function loadScopeTaxonomy(): Promise<Array<{ sector: string; subsector: string; category: string }>> {
  let result = await supabaseAdminPostgrest("study_catalog?select=market_sector,market_subsector,market_category");
  let legacy = false;
  if (!result.response.ok) {
    result = await supabaseAdminPostgrest("study_catalog?select=sector,subsector,category");
    legacy = true;
  }
  if (!Array.isArray(result.data)) return [];
  const seen = new Map<string, { sector: string; subsector: string; category: string }>();
  for (const row of result.data as Array<Record<string, string | null | undefined>>) {
    const pickValue = (market: string, plain: string) => String((legacy ? row[plain] : row[market] || row[plain]) || "").trim();
    const triple = {
      sector: pickValue("market_sector", "sector"),
      subsector: pickValue("market_subsector", "subsector"),
      category: pickValue("market_category", "category"),
    };
    if (!triple.sector) continue;
    seen.set(`${triple.sector}\u0000${triple.subsector}\u0000${triple.category}`, triple);
  }
  return [...seen.values()];
}

export function normalizeStrings(values: unknown): string[] {
  if (!Array.isArray(values)) return [];
  return Array.from(
    new Set(values.map((value) => (typeof value === "string" ? value.trim() : "")).filter(Boolean))
  ).sort();
}

function isScopeTypeConstraintError(error: unknown) {
  if (!error || typeof error !== "object") return false;
  const payload = error as { code?: string; message?: string; details?: string; hint?: string };
  const code = typeof payload.code === "string" ? payload.code : "";
  const details = `${payload.message || ""} ${payload.details || ""} ${payload.hint || ""}`.toLowerCase();
  return code === "23514" || code === "PGRST204" || details.includes("scope_type") || details.includes("check constraint");
}

export async function saveUserAccess(
  userId: string,
  input: { can_toggle_brands?: boolean; scopes?: UserScopesInput }
): Promise<SaveUserAccessResult> {
  const canToggleBrands = Boolean(input.can_toggle_brands);
  const sector = normalizeStrings(input.scopes?.market_sector ?? []);
  const subsector = normalizeStrings(input.scopes?.market_subsector ?? []);
  const category = normalizeStrings(input.scopes?.market_category ?? []);
  const scopes = { market_sector: sector, market_subsector: subsector, market_category: category };
  const id = encodeURIComponent(userId);

  const deletePerms = await supabaseAdminPostgrest(`user_permissions?user_id=eq.${id}`, { method: "DELETE" });
  if (!deletePerms.response.ok) {
    return { ok: false, status: deletePerms.response.status || 500, detail: "Failed to clear user permissions.", error: deletePerms.data };
  }

  if (canToggleBrands) {
    const insertPerms = await supabaseAdminPostgrest("user_permissions", {
      method: "POST",
      headers: { Prefer: "resolution=ignore-duplicates,return=minimal" },
      body: [{ user_id: userId, permission: "brands.toggle" }],
    });
    if (!insertPerms.response.ok) {
      return {
        ok: false,
        status: insertPerms.response.status || 500,
        detail: "Failed to save user permission brands.toggle.",
        error: insertPerms.data,
      };
    }
  }

  const deleteScopes = await supabaseAdminPostgrest(`user_access_scopes?user_id=eq.${id}`, { method: "DELETE" });
  if (!deleteScopes.response.ok) {
    return { ok: false, status: deleteScopes.response.status || 500, detail: "Failed to clear user scopes.", error: deleteScopes.data };
  }

  const rows = (types: [string, string, string]) => [
    ...sector.map((scope_key) => ({ user_id: userId, scope_type: types[0], scope_key })),
    ...subsector.map((scope_key) => ({ user_id: userId, scope_type: types[1], scope_key })),
    ...category.map((scope_key) => ({ user_id: userId, scope_type: types[2], scope_key })),
  ];
  const marketRows = rows(["market_sector", "market_subsector", "market_category"]);
  if (!marketRows.length) return { ok: true, scope_mode: "market", scopes };

  const insert = (body: unknown) =>
    supabaseAdminPostgrest("user_access_scopes", {
      method: "POST",
      headers: { Prefer: "resolution=ignore-duplicates,return=minimal" },
      body,
    });

  let result = await insert(marketRows);
  let scopeMode: "market" | "legacy" = "market";
  if (!result.response.ok && isScopeTypeConstraintError(result.data)) {
    result = await insert(rows(["sector", "subsector", "category"]));
    scopeMode = "legacy";
  }
  if (!result.response.ok) {
    return { ok: false, status: result.response.status || 500, detail: "Failed to save user scopes.", error: result.data };
  }
  return { ok: true, scope_mode: scopeMode, scopes };
}
