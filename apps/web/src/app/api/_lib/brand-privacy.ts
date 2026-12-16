/**
 * Privacidad de marcas (B-022): para quien no tiene `can_toggle_brands`, ninguna cifra por marca sale del
 * servidor. Journey y Touchpoints se agregan por estudio y categoría; Tendencias colapsa el desglose por
 * marca a la categoría seleccionada. Network tiene su propia agregación en `api/network/route.ts` (B-002).
 */

import { NextRequest, NextResponse } from "next/server";
import { type ScopeContext, getScopeContext } from "./access-scope";
import { aliasStudyIdsDeep, dealiasStudyIds, loadStudyAliasMap } from "./study-alias";

type Row = Record<string, unknown>;

export type BrandPrivacyLimit = { limitMode: string; sortBy: string; sortDir: "asc" | "desc" };

/** Campos de Journey que el cliente promedia (etapas del embudo + CSAT/NPS oficiales). */
const JOURNEY_METRIC_FIELDS = [
  "brand_awareness",
  "ad_awareness",
  "brand_consideration",
  "brand_purchase",
  "brand_satisfaction",
  "brand_recommendation",
  "csat",
  "nps",
] as const;

const TOUCHPOINT_METRIC_FIELDS = ["recall", "consideration", "purchase"] as const;

const toNumber = (value: unknown): number | null => {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
};

const text = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value.trim() : null);

const taxonomyOf = (row: Row) => ({
  sector: text(row.sector) ?? "Unassigned",
  subsector: text(row.subsector) ?? "Unassigned",
  category: text(row.category) ?? "Unassigned",
});

const limitCount = (limitMode: string): number | null =>
  limitMode === "top10" ? 10 : limitMode === "top25" ? 25 : null;

/** Ordena grupos por una métrica y aplica top10/top25 sobre grupos, no sobre filas. */
function sortAndLimitGroups<T extends { sortValue: number | null; label: string }>(
  groups: T[],
  limit: BrandPrivacyLimit | null
): T[] {
  const dir = limit?.sortDir === "asc" ? 1 : -1;
  const sorted = [...groups].sort((a, b) => {
    if (a.sortValue === null && b.sortValue === null) return a.label.localeCompare(b.label);
    if (a.sortValue === null) return 1;
    if (b.sortValue === null) return -1;
    return (a.sortValue - b.sortValue) * dir || a.label.localeCompare(b.label);
  });
  const count = limit ? limitCount(limit.limitMode) : null;
  return count === null ? sorted : sorted.slice(0, count);
}

/**
 * Journey: por cada estudio + categoría + año devuelve k filas sintéticas idénticas (k = marcas del grupo).
 * Cada métrica lleva el promedio ponderado del grupo en tantas filas como marcas la tenían, así los
 * promedios ponderados del cliente (`buildJourneyModel`), la base por estudio y la cobertura salen iguales
 * que con el detalle por marca, sin que ninguna fila corresponda a una marca.
 */
export function aggregateJourneyRows(rows: unknown, limit: BrandPrivacyLimit | null = null): unknown {
  if (!Array.isArray(rows)) return rows;
  type Group = {
    key: string;
    first: Row;
    taxonomy: { sector: string; subsector: string; category: string };
    members: number;
    weightSum: number;
    metrics: Map<string, { sum: number; weight: number; count: number }>;
  };
  const groups = new Map<string, Group>();
  for (const raw of rows) {
    if (!raw || typeof raw !== "object") continue;
    const row = raw as Row;
    const studyId = text(row.study_id) ?? "";
    const taxonomy = taxonomyOf(row);
    const year = toNumber(row.year) ?? toNumber(row.y);
    const key = `${studyId}|${taxonomy.sector}|${taxonomy.subsector}|${taxonomy.category}|${year ?? ""}`;
    const group = groups.get(key) || { key, first: row, taxonomy, members: 0, weightSum: 0, metrics: new Map() };
    const weight = toNumber(row.base_n_population) ?? toNumber(row.aggregation_weight_n) ?? 1;
    const w = weight > 0 ? weight : 1;
    group.members += 1;
    group.weightSum += w;
    for (const field of JOURNEY_METRIC_FIELDS) {
      const value = toNumber(row[field]);
      if (value === null) continue;
      const acc = group.metrics.get(field) || { sum: 0, weight: 0, count: 0 };
      acc.sum += value * w;
      acc.weight += w;
      acc.count += 1;
      group.metrics.set(field, acc);
    }
    groups.set(key, group);
  }

  const sortField = limit?.sortBy && (JOURNEY_METRIC_FIELDS as readonly string[]).includes(limit.sortBy)
    ? limit.sortBy
    : "brand_awareness";
  const prepared = Array.from(groups.values()).map((group) => {
    const acc = group.metrics.get(sortField);
    return {
      group,
      label: `${group.taxonomy.category} ${group.key}`,
      sortValue: acc && acc.weight > 0 ? acc.sum / acc.weight : null,
    };
  });

  const out: Row[] = [];
  for (const { group } of sortAndLimitGroups(prepared, limit)) {
    const weight = group.weightSum / group.members;
    const year = toNumber(group.first.year) ?? toNumber(group.first.y);
    const base: Row = {
      study_id: group.first.study_id ?? null,
      year,
      y: year,
      brand: group.taxonomy.category,
      sector: group.taxonomy.sector,
      subsector: group.taxonomy.subsector,
      category: group.taxonomy.category,
      market_sector: group.taxonomy.sector,
      market_subsector: group.taxonomy.subsector,
      market_category: group.taxonomy.category,
      base_n_population: weight,
      aggregation_weight_n: weight,
      aggregated: true,
      aggregated_brands: group.members,
    };
    for (let i = 0; i < group.members; i += 1) {
      const row: Row = { ...base };
      for (const field of JOURNEY_METRIC_FIELDS) {
        const acc = group.metrics.get(field);
        row[field] = acc && i < acc.count && acc.weight > 0 ? acc.sum / acc.weight : null;
      }
      out.push(row);
    }
  }
  return out;
}

/** Touchpoints: una fila por estudio + categoría + año + touchpoint con el promedio entre marcas. */
export function aggregateTouchpointRows(rows: unknown, limit: BrandPrivacyLimit | null = null): unknown {
  if (!Array.isArray(rows)) return rows;
  type Group = {
    first: Row;
    taxonomy: { sector: string; subsector: string; category: string };
    touchpoint: string;
    members: number;
    metrics: Map<string, { sum: number; count: number }>;
  };
  const groups = new Map<string, Group>();
  for (const raw of rows) {
    if (!raw || typeof raw !== "object") continue;
    const row = raw as Row;
    const touchpoint = text(row.touchpoint);
    if (!touchpoint) continue;
    const taxonomy = taxonomyOf(row);
    const year = toNumber(row.year) ?? toNumber(row.y);
    const key = `${text(row.study_id) ?? ""}|${taxonomy.sector}|${taxonomy.subsector}|${taxonomy.category}|${year ?? ""}|${touchpoint}`;
    const group = groups.get(key) || { first: row, taxonomy, touchpoint, members: 0, metrics: new Map() };
    group.members += 1;
    for (const field of TOUCHPOINT_METRIC_FIELDS) {
      const value = toNumber(row[field]);
      if (value === null) continue;
      const acc = group.metrics.get(field) || { sum: 0, count: 0 };
      acc.sum += value;
      acc.count += 1;
      group.metrics.set(field, acc);
    }
    groups.set(key, group);
  }

  const sortField = limit?.sortBy && (TOUCHPOINT_METRIC_FIELDS as readonly string[]).includes(limit.sortBy)
    ? limit.sortBy
    : "recall";
  const prepared = Array.from(groups.values()).map((group) => {
    const acc = group.metrics.get(sortField);
    return { group, label: `${group.touchpoint} ${group.taxonomy.category}`, sortValue: acc ? acc.sum / acc.count : null };
  });

  return sortAndLimitGroups(prepared, limit).map(({ group }) => {
    const year = toNumber(group.first.year) ?? toNumber(group.first.y);
    const row: Row = {
      study_id: group.first.study_id ?? null,
      year,
      y: year,
      brand: group.taxonomy.category,
      touchpoint: group.touchpoint,
      sector: group.taxonomy.sector,
      subsector: group.taxonomy.subsector,
      category: group.taxonomy.category,
      market_sector: group.taxonomy.sector,
      market_subsector: group.taxonomy.subsector,
      market_category: group.taxonomy.category,
      aggregated: true,
      aggregated_brands: group.members,
    };
    for (const field of TOUCHPOINT_METRIC_FIELDS) {
      const acc = group.metrics.get(field);
      row[field] = acc ? acc.sum / acc.count : null;
    }
    return row;
  });
}

type MetricSeries = { values?: Record<string, unknown>; deltas?: Record<string, unknown> };
type EntityRow = { entity?: unknown; metrics?: Record<string, MetricSeries> };

/**
 * Tendencias: sin permiso de marcas no hay `brand_rows`, y si el desglose resultó por marca (categoría
 * seleccionada) las filas se colapsan en una sola entidad con el promedio por periodo, la misma regla que
 * usa la ruta al reagrupar series (`mergeTrackingRows`).
 */
export function collapseTrackingBrands(payload: unknown, categoryLabel: string | null): unknown {
  if (!payload || typeof payload !== "object") return payload;
  const series = payload as Row;
  const breakdown = typeof series.resolved_breakdown === "string" ? series.resolved_breakdown.toLowerCase() : "";
  const next: Row = { ...series, brand_rows: [] };

  if (breakdown === "brand") {
    const rows = Array.isArray(series.entity_rows) ? (series.entity_rows as EntityRow[]) : [];
    const periods = Array.isArray(series.periods)
      ? (series.periods as Array<{ key?: unknown }>).map((p) => String(p.key ?? "")).filter(Boolean)
      : [];
    const sums = new Map<string, Map<string, { sum: number; count: number }>>();
    for (const row of rows) {
      for (const [metric, values] of Object.entries(row.metrics || {})) {
        const byPeriod = sums.get(metric) || new Map<string, { sum: number; count: number }>();
        for (const [period, raw] of Object.entries(values?.values || {})) {
          const value = toNumber(raw);
          if (value === null) continue;
          const acc = byPeriod.get(period) || { sum: 0, count: 0 };
          acc.sum += value;
          acc.count += 1;
          byPeriod.set(period, acc);
        }
        sums.set(metric, byPeriod);
      }
    }
    const metrics: Record<string, { values: Record<string, number | null>; deltas: Record<string, number | null> }> = {};
    for (const [metric, byPeriod] of sums) {
      const values: Record<string, number | null> = {};
      for (const period of periods.length ? periods : Array.from(byPeriod.keys())) {
        const acc = byPeriod.get(period);
        values[period] = acc && acc.count > 0 ? acc.sum / acc.count : null;
      }
      const deltas: Record<string, number | null> = {};
      for (let i = 1; i < periods.length; i += 1) {
        const from = values[periods[i - 1]];
        const to = values[periods[i]];
        deltas[`d_${periods[i - 1]}_${periods[i]}`] =
          typeof from === "number" && typeof to === "number" ? to - from : null;
      }
      metrics[metric] = { values, deltas };
    }
    // Base de la categoría (B-003): la población de los estudios del periodo, que agrega el gateway.
    const meta = (series.meta && typeof series.meta === "object" ? series.meta : {}) as Row;
    const periodBases = meta.period_bases && typeof meta.period_bases === "object" ? meta.period_bases : null;
    next.entity_rows = rows.length
      ? [{ entity: categoryLabel || "Benchmark", metrics, ...(periodBases ? { bases: periodBases } : {}) }]
      : [];
    next.resolved_breakdown = "category";
    next.entity_label = "Categoría comercial";
  }

  return next;
}

type RouteHandler = (request: NextRequest, scopeContext: ScopeContext) => Promise<Response>;
type Transform = (payload: Row, limit: BrandPrivacyLimit, input: { query: URLSearchParams; body: Row }) => unknown;

const STUDY_INPUT_KEYS = ["studies", "study_ids"] as const;

/**
 * Envuelve un handler de la API: con permiso de marcas la respuesta no cambia; sin permiso, pide todas las
 * filas al backend (el top10/top25 se aplica después, sobre grupos), transforma la respuesta y sustituye los
 * IDs de estudio por alias opacos (B-023). Los alias que llegan en `studies`/`study_ids` (URL o cuerpo) se
 * traducen al ID real antes del handler, también para quien tiene permiso (URLs compartidas).
 */
export async function withBrandPrivacy(
  request: NextRequest,
  handler: RouteHandler,
  transform: Transform = (payload) => payload,
  options: { forceAllRows?: boolean; defaultSortBy?: string } = {}
): Promise<Response> {
  const scopeContext = await getScopeContext(request);
  const privileged = scopeContext.authz.can_toggle_brands;
  const params = request.nextUrl.searchParams;

  // El cuerpo se lee una vez aquí (la transformación y los alias lo necesitan) y se reenvía al handler.
  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  const bodyText = hasBody ? await request.text() : undefined;
  let body: Row = {};
  let bodyIsObject = false;
  try {
    const parsed = bodyText ? JSON.parse(bodyText) : {};
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      body = parsed as Row;
      bodyIsObject = Boolean(bodyText);
    }
  } catch {
    body = {};
  }

  const inputHasAlias =
    STUDY_INPUT_KEYS.some((key) => (params.get(key) || "").includes("st_")) ||
    STUDY_INPUT_KEYS.some((key) => JSON.stringify(body[key] ?? "").includes("st_"));
  if (privileged && !inputHasAlias) {
    return handler(
      hasBody ? new NextRequest(request.url, { method: request.method, headers: request.headers, body: bodyText }) : request,
      scopeContext
    );
  }

  const aliasMap = await loadStudyAliasMap();
  const url = new URL(request.url);
  for (const key of STUDY_INPUT_KEYS) {
    const value = url.searchParams.get(key);
    if (value) url.searchParams.set(key, String(dealiasStudyIds(aliasMap, value)));
  }
  let upstreamBody = bodyText;
  if (bodyIsObject) {
    for (const key of STUDY_INPUT_KEYS) {
      if (key in body) body[key] = dealiasStudyIds(aliasMap, body[key]);
    }
    upstreamBody = JSON.stringify(body);
  }
  if (!privileged && options.forceAllRows) url.searchParams.set("limit_mode", "all");
  const headers = new Headers(request.headers);
  headers.delete("content-length");
  const upstream = new NextRequest(url, { method: request.method, headers, body: upstreamBody });

  const response = await handler(upstream, scopeContext);
  if (privileged || !response.ok) return response;

  const limit: BrandPrivacyLimit = {
    limitMode: params.get("limit_mode") || "all",
    sortBy: params.get("sort_by") || options.defaultSortBy || "",
    sortDir: params.get("sort_dir") === "asc" ? "asc" : "desc",
  };
  const payload = await response.json().catch(() => null);
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    // Forma inesperada: no se puede garantizar que no haya marcas, así que no se devuelve.
    return NextResponse.json({ detail: "Unexpected API payload." }, { status: 502 });
  }
  const transformed = transform(payload as Row, limit, { query: params, body }) as Row;
  const meta = (transformed.meta && typeof transformed.meta === "object" ? transformed.meta : {}) as Row;
  const aliased = aliasStudyIdsDeep({ ...transformed, meta: { ...meta, brand_detail: "aggregated" } }, aliasMap);
  return NextResponse.json(aliased, { status: response.status });
}
