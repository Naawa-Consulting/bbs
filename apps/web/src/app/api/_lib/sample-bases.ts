// Base de personas por estudio × marca, para el aviso de muestra chica (B-003) en Network y Tendencias.
// Ni `bbs_network` ni `bbs_tracking_series` devuelven cuántas personas hay detrás de cada cifra (el
// `n_base` de Network cuenta filas de estudio). `bbs_journey_table_multi` sí: su `base_n_population` ya
// respeta los filtros demográficos y de alcance. Se pide aquí con el mismo alcance (y queda en la caché
// de respuestas, B-024). Decisión del usuario 2026-12-16: hacerlo en el gateway, sin tocar el SQL.
// Solo en modo supabase; en legacy devuelve null y las vistas no marcan nada.

import { callSupabaseRpc, getDataSource } from "./backend";

export type StudyBrandBase = {
  studyId: string;
  brand: string;
  year: string | null;
  sector: string | null;
  subsector: string | null;
  category: string | null;
  base: number;
};

const text = (value: unknown): string | null =>
  typeof value === "string" && value.trim() ? value.trim() : null;

const positive = (value: unknown): number | null => {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
};

/**
 * Una entrada por estudio × marca (filas repetidas cuentan una vez, el máximo). `query` y `payload` son
 * los mismos que recibe la RPC principal (filtros, años, estudios permitidos); aquí se fuerzan
 * `response_mode=full` y `limit_mode=all`. null si falla: el aviso es secundario y nunca debe romper la
 * respuesta principal.
 */
export async function fetchStudyBrandBases(
  query: Record<string, unknown>,
  payload: Record<string, unknown> = {}
): Promise<StudyBrandBase[] | null> {
  if (getDataSource() !== "supabase") return null;
  try {
    const { response, data } = await callSupabaseRpc("bbs_journey_table_multi", {
      query: { ...query, response_mode: "full", limit_mode: "all", taxonomy_view: "market" },
      payload,
    });
    if (!response.ok) return null;
    const rows = (data && typeof data === "object" && Array.isArray((data as { rows?: unknown }).rows)
      ? (data as { rows: Array<Record<string, unknown>> }).rows
      : []) as Array<Record<string, unknown>>;
    const byKey = new Map<string, StudyBrandBase>();
    for (const row of rows) {
      const studyId = text(row.study_id);
      const brand = text(row.brand);
      const base = positive(row.base_n_population) ?? positive(row.aggregation_weight_n);
      if (!studyId || !brand || !base) continue;
      const key = `${studyId}|${brand}`;
      const prev = byKey.get(key);
      if (prev && prev.base >= base) continue;
      const yearRaw = row.year ?? row.y;
      byKey.set(key, {
        studyId,
        brand,
        year: yearRaw == null || yearRaw === "" ? null : String(yearRaw),
        sector: text(row.market_sector) ?? text(row.sector),
        subsector: text(row.market_subsector) ?? text(row.subsector),
        category: text(row.market_category) ?? text(row.category),
        base,
      });
    }
    return Array.from(byKey.values());
  } catch {
    return null;
  }
}

/** Personas por marca: suma de sus estudios. */
export function basesByBrand(entries: StudyBrandBase[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const entry of entries) out.set(entry.brand, (out.get(entry.brand) ?? 0) + entry.base);
  return out;
}

/** Personas por estudio (el máximo entre sus marcas: la población del estudio). */
export function basesByStudy(entries: StudyBrandBase[]): Map<string, StudyBrandBase> {
  const out = new Map<string, StudyBrandBase>();
  for (const entry of entries) {
    const prev = out.get(entry.studyId);
    if (!prev || entry.base > prev.base) out.set(entry.studyId, entry);
  }
  return out;
}

// ---- Tendencias ------------------------------------------------------------------------------------

type Selection = { sector: string | null; subsector: string | null; category: string | null };

const listOf = (value: unknown): string[] | null => {
  if (Array.isArray(value)) {
    const out = value.map((v) => (typeof v === "string" || typeof v === "number" ? String(v).trim() : "")).filter(Boolean);
    return out.length ? out : null;
  }
  if (typeof value === "string" && value.trim()) return value.split(",").map((v) => v.trim()).filter(Boolean);
  return null;
};

/**
 * Agrega a la respuesta de `tracking/series` la base de personas por entidad y periodo (B-003):
 * `entity_rows[].bases`, `brand_rows[].bases` y, para los touchpoints, `meta.period_bases` (población de
 * los estudios del periodo; la base de recall). Se calcula con los mismos filtros demográficos, años,
 * marcas y estudios permitidos; la taxonomía se aplica aquí sobre las filas, con la vista de mercado.
 * Solo periodos anuales (los de Supabase); con trimestres no se agrega nada y no se marca.
 */
export async function attachTrackingBases(
  response: Response,
  body: Record<string, unknown>,
  allowedStudyIds: string[] | null,
  selection: Selection
): Promise<Response> {
  if (!response.ok) return response;
  const json = (await response.clone().json().catch(() => null)) as Record<string, unknown> | null;
  if (!json || typeof json !== "object") return response;

  const requested = listOf(body.study_ids) ?? listOf(body.studies);
  const studyIds =
    allowedStudyIds === null ? requested : (requested ?? allowedStudyIds).filter((id) => allowedStudyIds.includes(id));
  if (studyIds && studyIds.length === 0) return response;
  const payload: Record<string, unknown> = {};
  for (const key of ["gender", "nse", "years", "brands"] as const) {
    const list = listOf(body[key]);
    if (list) payload[key] = list;
  }
  for (const key of ["age_min", "age_max"] as const) {
    if (body[key] !== null && body[key] !== undefined && body[key] !== "") payload[key] = body[key];
  }
  if (studyIds) payload.study_ids = studyIds;

  const entries = await fetchStudyBrandBases({}, payload);
  if (!entries) return response;
  const inScope = entries.filter(
    (e) =>
      e.year &&
      (!selection.sector || e.sector === selection.sector) &&
      (!selection.subsector || e.subsector === selection.subsector) &&
      (!selection.category || e.category === selection.category)
  );

  const breakdown = typeof json.resolved_breakdown === "string" ? json.resolved_breakdown : "";
  const entityOf = (e: StudyBrandBase): string | null =>
    breakdown === "brand"
      ? e.brand
      : breakdown === "category"
        ? e.category
        : breakdown === "subsector"
          ? e.subsector
          : breakdown === "sector"
            ? e.sector
            : null;

  // Taxonomía: población del estudio (máximo entre sus marcas), sumada entre estudios. Marca: la base de
  // la marca en cada estudio, sumada.
  const sumBy = (keyOf: (e: StudyBrandBase) => string | null, perStudy: boolean) => {
    const acc = new Map<string, Map<string, Map<string, number>>>();
    for (const e of inScope) {
      const key = keyOf(e);
      if (!key) continue;
      const byYear = acc.get(key) ?? new Map<string, Map<string, number>>();
      const byStudy = byYear.get(e.year!) ?? new Map<string, number>();
      const slot = perStudy ? e.studyId : `${e.studyId}|${e.brand}`;
      byStudy.set(slot, Math.max(byStudy.get(slot) ?? 0, e.base));
      byYear.set(e.year!, byStudy);
      acc.set(key, byYear);
    }
    const out = new Map<string, Record<string, number>>();
    for (const [key, byYear] of acc) {
      const bases: Record<string, number> = {};
      for (const [year, byStudy] of byYear) bases[year] = Array.from(byStudy.values()).reduce((s, n) => s + n, 0);
      out.set(key, bases);
    }
    return out;
  };

  const entityBases = sumBy(entityOf, breakdown !== "brand");
  const brandBases = sumBy((e) => e.brand, false);
  const periodBases = sumBy(() => "*", true).get("*") ?? {};

  const withBases = (rows: unknown, field: string, map: Map<string, Record<string, number>>) =>
    Array.isArray(rows)
      ? rows.map((row) => {
          const name = row && typeof row === "object" ? (row as Record<string, unknown>)[field] : null;
          const bases = typeof name === "string" ? map.get(name) : undefined;
          return bases ? { ...(row as Record<string, unknown>), bases } : row;
        })
      : rows;

  const next = {
    ...json,
    entity_rows: withBases(json.entity_rows, "entity", entityBases),
    brand_rows: withBases(json.brand_rows, "brand", brandBases),
    meta: { ...((json.meta as Record<string, unknown>) || {}), period_bases: periodBases },
  };
  return new Response(JSON.stringify(next), { status: response.status, headers: { "content-type": "application/json" } });
}
