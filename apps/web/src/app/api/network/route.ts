import { NextRequest, NextResponse } from "next/server";
import { callSupabaseRpc, getDataSource, handleWithDataSource } from "../_lib/backend";
import { basesByBrand, fetchStudyBrandBases } from "../_lib/sample-bases";
import { type ScopeContext, scopeStudyIdsCsv } from "../_lib/access-scope";
import { resolveMarketLens } from "../_lib/market-lens";
import { applyMarketFilterToStudyIds } from "../_lib/market-filter-scope";
import { expandNseInQuery } from "../_lib/demographics";
import { withBrandPrivacy } from "../_lib/brand-privacy";

export const dynamic = "force-dynamic";

type NetworkNodeLike = Record<string, unknown> & {
  sector?: string | null;
  subsector?: string | null;
  category?: string | null;
  market_sector?: string | null;
  market_subsector?: string | null;
  market_category?: string | null;
  context_sources?: Array<Record<string, unknown>> | null;
};

type TouchpointRowLike = {
  brand?: string | null;
  study_id?: string | null;
  sector?: string | null;
  subsector?: string | null;
  category?: string | null;
  market_sector?: string | null;
  market_subsector?: string | null;
  market_category?: string | null;
};

function topNonEmpty(values: Array<string | null | undefined>): string | null {
  const counts = new Map<string, number>();
  for (const value of values) {
    if (typeof value !== "string") continue;
    const key = value.trim();
    if (!key) continue;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  let best: string | null = null;
  let bestCount = -1;
  for (const [key, count] of counts.entries()) {
    if (count > bestCount) {
      best = key;
      bestCount = count;
    }
  }
  return best;
}

type TaxonomySelection = { sector: string | null; subsector: string | null; category: string | null };
type MarketTriple = { market_sector: string; market_subsector: string; market_category: string };

/**
 * Terna sector–subsector–categoría de una marca, tomada completa de sus estudios (B-008). `bbs_network`
 * resuelve cada nivel con `max()` por separado, así que una marca medida en varios estudios podía quedar en
 * una combinación que no existe (Walmart: Retail & Commerce · Pharma Retail · Pharmacies). Se toma la terna
 * más frecuente entre los estudios que caen en la selección activa.
 */
function coherentBrandTriple(
  sources: Array<Record<string, unknown>>,
  selection: TaxonomySelection | null
): MarketTriple | null {
  const text = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : null);
  const counts = new Map<string, { triple: MarketTriple; count: number }>();
  for (const source of sources) {
    const sector = text(source.market_sector);
    const subsector = text(source.market_subsector);
    const category = text(source.market_category);
    if (!sector || !subsector || !category) continue;
    if (selection?.sector && sector !== selection.sector) continue;
    if (selection?.subsector && subsector !== selection.subsector) continue;
    if (selection?.category && category !== selection.category) continue;
    const key = `${sector}||${subsector}||${category}`;
    const entry = counts.get(key) ?? {
      triple: { market_sector: sector, market_subsector: subsector, market_category: category },
      count: 0,
    };
    entry.count += 1;
    counts.set(key, entry);
  }
  let best: { triple: MarketTriple; count: number } | null = null;
  for (const entry of counts.values()) if (!best || entry.count > best.count) best = entry;
  return best?.triple ?? null;
}

function remapNodeToMarketLens(node: NetworkNodeLike, selection: TaxonomySelection | null = null): NetworkNodeLike {
  const resolvedMarket = resolveMarketLens({
    sector: typeof node.sector === "string" ? node.sector : null,
    subsector: typeof node.subsector === "string" ? node.subsector : null,
    category: typeof node.category === "string" ? node.category : null,
    market_sector: typeof node.market_sector === "string" ? node.market_sector : null,
    market_subsector: typeof node.market_subsector === "string" ? node.market_subsector : null,
    market_category: typeof node.market_category === "string" ? node.market_category : null,
  });
  const market = {
    market_sector:
      typeof node.market_sector === "string" && node.market_sector.trim()
        ? node.market_sector
        : resolvedMarket.market_sector,
    market_subsector:
      typeof node.market_subsector === "string" && node.market_subsector.trim()
        ? node.market_subsector
        : resolvedMarket.market_subsector,
    market_category:
      typeof node.market_category === "string" && node.market_category.trim()
        ? node.market_category
        : resolvedMarket.market_category,
  };

  const contextSources = Array.isArray(node.context_sources)
    ? node.context_sources.map((source) => {
        const resolvedSourceMarket = resolveMarketLens({
          sector: typeof source.sector === "string" ? source.sector : null,
          subsector: typeof source.subsector === "string" ? source.subsector : null,
          category: typeof source.category === "string" ? source.category : null,
          market_sector: typeof source.market_sector === "string" ? source.market_sector : null,
          market_subsector: typeof source.market_subsector === "string" ? source.market_subsector : null,
          market_category: typeof source.market_category === "string" ? source.market_category : null,
        });
        const sourceMarket = {
          market_sector:
            typeof source.market_sector === "string" && source.market_sector.trim()
              ? source.market_sector
              : resolvedSourceMarket.market_sector,
          market_subsector:
            typeof source.market_subsector === "string" && source.market_subsector.trim()
              ? source.market_subsector
              : resolvedSourceMarket.market_subsector,
          market_category:
            typeof source.market_category === "string" && source.market_category.trim()
              ? source.market_category
              : resolvedSourceMarket.market_category,
        };
        return {
          ...source,
          market_sector: sourceMarket.market_sector,
          market_subsector: sourceMarket.market_subsector,
          market_category: sourceMarket.market_category,
          sector: sourceMarket.market_sector,
          subsector: sourceMarket.market_subsector,
          category: sourceMarket.market_category,
        };
      })
    : node.context_sources;

  const inferredMarketSector = topNonEmpty(
    Array.isArray(contextSources)
      ? contextSources.map((source) =>
          typeof source.market_sector === "string" ? source.market_sector : null
        )
      : []
  );
  const inferredMarketSubsector = topNonEmpty(
    Array.isArray(contextSources)
      ? contextSources.map((source) =>
          typeof source.market_subsector === "string" ? source.market_subsector : null
        )
      : []
  );
  const inferredMarketCategory = topNonEmpty(
    Array.isArray(contextSources)
      ? contextSources.map((source) =>
          typeof source.market_category === "string" ? source.market_category : null
        )
      : []
  );
  const brandTriple =
    node.type === "brand" && Array.isArray(contextSources) ? coherentBrandTriple(contextSources, selection) : null;
  const effectiveMarket = brandTriple ?? {
    market_sector: market.market_sector || inferredMarketSector || "Unassigned",
    market_subsector: market.market_subsector || inferredMarketSubsector || "Unassigned",
    market_category: market.market_category || inferredMarketCategory || "Unassigned",
  };

  return {
    ...node,
    market_sector: effectiveMarket.market_sector,
    market_subsector: effectiveMarket.market_subsector,
    market_category: effectiveMarket.market_category,
    // Keep legacy fields aligned with current consumers.
    sector: effectiveMarket.market_sector,
    subsector: effectiveMarket.market_subsector,
    category: effectiveMarket.market_category,
    context_sources: contextSources,
  };
}

async function fetchBrandContextSourcesFromTouchpoints(
  queryObj: Record<string, string>
): Promise<Map<string, Array<Record<string, unknown>>>> {
  const byBrand = new Map<string, Array<Record<string, unknown>>>();
  if (getDataSource() !== "supabase") return byBrand;
  // Solo las combinaciones distintas marca–estudio–taxonomía, en el orden de la tabla de touchpoints
  // (supabase/sql/042). Antes se pedía la tabla completa (~10 mil filas) para lo mismo (B-001).
  const payload = { query: queryObj };
  try {
    const { response, data } = await callSupabaseRpc("bbs_network_brand_sources", payload);
    if (!response.ok) return byBrand;
    const root = (data || {}) as { rows?: TouchpointRowLike[] };
    const rows = Array.isArray(root.rows) ? root.rows : [];
    const dedupe = new Set<string>();
    for (const row of rows) {
      const brand = typeof row.brand === "string" ? row.brand.trim() : "";
      if (!brand) continue;
      const source = {
        study_id: typeof row.study_id === "string" ? row.study_id : null,
        sector:
          typeof row.market_sector === "string" && row.market_sector.trim()
            ? row.market_sector
            : typeof row.sector === "string"
              ? row.sector
              : null,
        subsector:
          typeof row.market_subsector === "string" && row.market_subsector.trim()
            ? row.market_subsector
            : typeof row.subsector === "string"
              ? row.subsector
              : null,
        category:
          typeof row.market_category === "string" && row.market_category.trim()
            ? row.market_category
            : typeof row.category === "string"
              ? row.category
              : null,
      };
      const key = `${brand}|${source.study_id || ""}|${source.sector || ""}|${source.subsector || ""}|${source.category || ""}`;
      if (dedupe.has(key)) continue;
      dedupe.add(key);
      const bucket = byBrand.get(brand) || [];
      bucket.push(source);
      byBrand.set(brand, bucket);
    }
  } catch {
    return byBrand;
  }
  return byBrand;
}

const finiteOrNull = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;

const labelOrUnassigned = (value: unknown): string =>
  typeof value === "string" && value.trim() ? value.trim() : "Unassigned";

/**
 * Reemplaza los nodos de marca por un nodo por categoría (sector · subsector · categoría) y agrega
 * sus enlaces con la misma ponderación que usa el cliente (`buildBenchmarkViewData`: peso = n_base,
 * repartido entre las categorías de la marca), de modo que al reagregar por nivel en el navegador
 * las cifras coinciden con las que se obtenían desde el detalle por marca.
 */
function aggregateBrandsToCategory(
  nodes: NetworkNodeLike[],
  links: Array<Record<string, unknown>>,
  metric: string
): { nodes: NetworkNodeLike[]; links: Array<Record<string, unknown>> } {
  type Triple = { sector: string; subsector: string; category: string };
  const brandTriples = new Map<string, Triple[]>();
  const touchpoints = new Map<string, NetworkNodeLike>();
  for (const node of nodes) {
    const id = typeof node.id === "string" ? node.id : "";
    if (!id) continue;
    if (node.type !== "brand") {
      touchpoints.set(id, node);
      continue;
    }
    const triples = new Map<string, Triple>();
    const sources = Array.isArray(node.context_sources) ? node.context_sources : [];
    for (const source of sources) {
      const triple = {
        sector: labelOrUnassigned(source.sector),
        subsector: labelOrUnassigned(source.subsector),
        category: labelOrUnassigned(source.category),
      };
      triples.set(`${triple.sector}|${triple.subsector}|${triple.category}`, triple);
    }
    if (!triples.size) {
      const triple = {
        sector: labelOrUnassigned(node.sector),
        subsector: labelOrUnassigned(node.subsector),
        category: labelOrUnassigned(node.category),
      };
      triples.set(`${triple.sector}|${triple.subsector}|${triple.category}`, triple);
    }
    brandTriples.set(id, Array.from(triples.values()));
  }

  const awarenessOf = (brandId: string): number | null => {
    const node = nodes.find((n) => n.id === brandId);
    const meta = (node?.colorMeta || null) as Record<string, unknown> | null;
    return finiteOrNull(meta?.kpi_awareness);
  };
  const awarenessCache = new Map<string, number | null>();

  const groups = new Map<string, Triple & { id: string; aw: number; awW: number }>();
  const pairs = new Map<
    string,
    {
      source: string;
      target: string;
      r: number;
      rW: number;
      c: number;
      cW: number;
      p: number;
      pW: number;
      baseN: number;
      people: number | null;
      recallers: number | null;
    }
  >();

  for (const link of links) {
    const source = typeof link.source === "string" ? link.source : "";
    const target = typeof link.target === "string" ? link.target : "";
    const triples = brandTriples.get(target);
    if (!triples || !touchpoints.has(source)) continue;
    const w = Math.max(1, finiteOrNull(link.n_base) ?? 0);
    const recall = finiteOrNull(link.w_recall_raw);
    const consideration = finiteOrNull(link.w_consideration_raw);
    const purchase = finiteOrNull(link.w_purchase_raw);
    if (!awarenessCache.has(target)) awarenessCache.set(target, awarenessOf(target));
    const awareness = awarenessCache.get(target) ?? null;
    const split = w / triples.length;
    const people = finiteOrNull(link.n_people);
    const recallers = finiteOrNull(link.n_recall);

    for (const triple of triples) {
      const groupId = `level:${triple.sector}|${triple.subsector}|${triple.category}`;
      const group = groups.get(groupId) || { ...triple, id: groupId, aw: 0, awW: 0 };
      if (awareness !== null) {
        group.aw += awareness * split;
        group.awW += split;
      }
      groups.set(groupId, group);

      const pairKey = `${source}||${groupId}`;
      const pair = pairs.get(pairKey) || {
        source,
        target: groupId,
        r: 0,
        rW: 0,
        c: 0,
        cW: 0,
        p: 0,
        pW: 0,
        baseN: 0,
        people: null,
        recallers: null,
      };
      pair.baseN += split;
      // Personas (B-003): se reparten entre las categorías de la marca igual que el peso.
      if (people !== null) pair.people = (pair.people ?? 0) + people / triples.length;
      if (recallers !== null) pair.recallers = (pair.recallers ?? 0) + recallers / triples.length;
      if (recall !== null) {
        pair.r += recall * split;
        pair.rW += split;
      }
      if (consideration !== null) {
        pair.c += consideration * split;
        pair.cW += split;
      }
      if (purchase !== null) {
        pair.p += purchase * split;
        pair.pW += split;
      }
      pairs.set(pairKey, pair);
    }
  }

  const usedTouchpoints = new Set(Array.from(pairs.values(), (pair) => pair.source));
  const groupNodes: NetworkNodeLike[] = Array.from(groups.values()).map((group) => ({
    id: group.id,
    type: "brand",
    label: group.category,
    size: 18,
    group: "brand",
    sector: group.sector,
    subsector: group.subsector,
    category: group.category,
    market_sector: group.sector,
    market_subsector: group.subsector,
    market_category: group.category,
    context_sources: [{ sector: group.sector, subsector: group.subsector, category: group.category }],
    colorMeta: {
      aggregated: true,
      benchmark_level: "category",
      kpi_awareness: group.awW > 0 ? group.aw / group.awW : null,
    },
  }));
  const tpNodes = Array.from(touchpoints.values()).filter((node) => usedTouchpoints.has(String(node.id)));

  const aggregatedLinks = Array.from(pairs.values()).map((pair) => {
    const recall = pair.rW > 0 ? pair.r / pair.rW : null;
    const consideration = pair.cW > 0 ? pair.c / pair.cW : null;
    const purchase = pair.pW > 0 ? pair.p / pair.pW : null;
    const weight = metric === "consideration" ? consideration : metric === "purchase" ? purchase : recall;
    return {
      source: pair.source,
      target: pair.target,
      type: "primary_tp_brand",
      weight: weight ?? 0,
      w_recall_raw: recall,
      w_consideration_raw: consideration,
      w_purchase_raw: purchase,
      n_base: pair.baseN,
      n_people: pair.people,
      n_recall: pair.recallers,
    };
  });

  return { nodes: [...groupNodes, ...tpNodes], links: aggregatedLinks };
}

function matchesSelection(
  node: NetworkNodeLike,
  selection: { sector: string | null; subsector: string | null; category: string | null }
) {
  if (node.type !== "brand") return false;
  const sector = typeof node.sector === "string" ? node.sector : null;
  const subsector = typeof node.subsector === "string" ? node.subsector : null;
  const category = typeof node.category === "string" ? node.category : null;
  if (selection.sector && sector !== selection.sector) return false;
  if (selection.subsector && subsector !== selection.subsector) return false;
  if (selection.category && category !== selection.category) return false;
  return true;
}

async function handleGET(request: NextRequest, scopeContext: ScopeContext) {
  if (scopeContext.allowedStudyIds && scopeContext.allowedStudyIds.length === 0) {
    return NextResponse.json({
      ok: true,
      metric: "recall",
      filters: {},
      nodes: [],
      links: [],
      meta: { source: "supabase", warning: "No studies allowed for current user scope." },
    });
  }

  const initialQuery = expandNseInQuery(Object.fromEntries(request.nextUrl.searchParams.entries()));
  if (initialQuery.taxonomy_view === "standard") {
    console.warn("[network] Ignoring legacy taxonomy_view=standard and forcing market.");
  }
  const marketScoped = await applyMarketFilterToStudyIds({
    query: initialQuery,
    payload: {},
    allowedStudyIds: scopeContext.allowedStudyIds,
  });
  const queryObj = marketScoped.query;
  queryObj.taxonomy_view = "market";
  if (scopeContext.allowedStudyIds !== null) {
    const scopedCsv = scopeStudyIdsCsv(queryObj.studies || queryObj.study_ids, scopeContext.allowedStudyIds);
    queryObj.studies = scopedCsv || "";
    queryObj.study_ids = scopedCsv || "";
  }
  if (!scopeContext.authz.can_toggle_brands) {
    queryObj.brands = "";
    queryObj.brands_mode = "disable";
    queryObj.network_brands = "disable";
  }
  const queryString = new URLSearchParams(queryObj).toString();
  const query = queryString ? `?${queryString}` : "";
  // Las fuentes de contexto por marca (estudio + taxonomía) no dependen del filtro demográfico: se piden
  // sin él, por la ruta rápida y en paralelo con el grafo. Con el filtro eran una segunda consulta
  // filtrada que, con varias peticiones a la vez, saturaba la base (B-001).
  const contextQuery: Record<string, string> = { ...queryObj };
  for (const key of ["gender", "nse", "age_min", "age_max"]) delete contextQuery[key];
  const brandContextSourcesPromise = fetchBrandContextSourcesFromTouchpoints(contextQuery);
  // Base de personas por marca con el mismo alcance y filtros que el grafo (aviso de muestra chica, B-003).
  const brandBasesPromise = fetchStudyBrandBases(queryObj).then((entries) => (entries ? basesByBrand(entries) : null));
  const response = await handleWithDataSource(
    request,
    `/network${query}`,
    "bbs_network",
    {
      query: queryObj,
      payload: {},
    },
    { method: "GET" }
  );

  const taxonomyView = "market" as const;
  if (!response.ok || taxonomyView !== "market") {
    return response;
  }
  const selection = {
    sector: typeof initialQuery.sector === "string" ? initialQuery.sector : null,
    subsector: typeof initialQuery.subsector === "string" ? initialQuery.subsector : null,
    category: typeof initialQuery.category === "string" ? initialQuery.category : null,
  };

  const payload = await response.json().catch(() => null);
  if (!payload || typeof payload !== "object") {
    return response;
  }

  const root = payload as Record<string, unknown>;
  const brandContextSources = await brandContextSourcesPromise;
  const brandBases = await brandBasesPromise;
  // n_people: personas en la base de la marca (suma de sus estudios en el alcance). n_recall: quienes
  // recuerdan la marca en ese touchpoint (base × recall), que es la base de consideración y compra.
  // Aproximado: si un touchpoint no se preguntó en todos los estudios de la marca, la base real es menor.
  const withBases = (links: unknown): unknown =>
    Array.isArray(links) && brandBases
      ? (links as Array<Record<string, unknown>>).map((link) => {
          const people = typeof link.target === "string" ? brandBases.get(link.target) ?? null : null;
          const recall = finiteOrNull(link.w_recall_raw);
          return {
            ...link,
            n_people: people,
            n_recall: people !== null && recall !== null ? people * recall : null,
          };
        })
      : links;
  const remappedNodes = Array.isArray(root.nodes)
    ? root.nodes.map((node) => {
        const current = (node || {}) as NetworkNodeLike;
        const brandName = typeof current.label === "string" ? current.label.trim() : "";
        const contextSources = brandName ? brandContextSources.get(brandName) : undefined;
        const enriched: NetworkNodeLike =
          contextSources && current.type === "brand"
            ? { ...current, context_sources: contextSources }
            : current;
        return remapNodeToMarketLens(enriched, selection);
      })
    : root.nodes;
  // Sin permiso de marcas, la respuesta sale agregada por categoría: el detalle por marca nunca llega
  // al navegador (B-002). El cliente sigue agregando hacia subsector/sector como antes.
  const respond = (nodes: unknown, rawLinks: unknown) => {
    const links = withBases(rawLinks);
    const body =
      !scopeContext.authz.can_toggle_brands && Array.isArray(nodes) && Array.isArray(links)
        ? {
            ...root,
            ...aggregateBrandsToCategory(
              nodes as NetworkNodeLike[],
              links as Array<Record<string, unknown>>,
              typeof root.metric === "string" ? root.metric : "recall"
            ),
            meta: { ...((root.meta as Record<string, unknown>) || {}), brand_detail: "aggregated_by_category" },
          }
        : { ...root, nodes, links };
    return NextResponse.json(body, { status: response.status });
  };

  if (!Array.isArray(remappedNodes) || (!selection.sector && !selection.subsector && !selection.category)) {
    return respond(remappedNodes, root.links);
  }

  const allowedNodeIds = new Set<string>();
  for (const node of remappedNodes) {
    const n = node as NetworkNodeLike;
    if (matchesSelection(n, selection) && typeof n.id === "string") {
      allowedNodeIds.add(n.id);
    }
  }
  const links = Array.isArray(root.links) ? (root.links as Array<Record<string, unknown>>) : [];
  const connectedTouchpoints = new Set<string>();
  for (const link of links) {
    const source = typeof link.source === "string" ? link.source : null;
    const target = typeof link.target === "string" ? link.target : null;
    if (!source || !target) continue;
    if (allowedNodeIds.has(source) || allowedNodeIds.has(target)) {
      connectedTouchpoints.add(source);
      connectedTouchpoints.add(target);
    }
  }
  const filteredNodes = remappedNodes.filter((node) => {
    const rawId = (node as NetworkNodeLike).id;
    const id = typeof rawId === "string" ? rawId : "";
    return allowedNodeIds.has(id) || connectedTouchpoints.has(id);
  });
  const filteredNodeIds = new Set(filteredNodes.map((node) => String((node as NetworkNodeLike).id || "")));
  const filteredLinks = links.filter((link) => {
    const source = typeof link.source === "string" ? link.source : "";
    const target = typeof link.target === "string" ? link.target : "";
    return filteredNodeIds.has(source) && filteredNodeIds.has(target);
  });

  return respond(filteredNodes, filteredLinks);
}

// Alias de estudio y privacidad de marcas (B-022/B-023).
export function GET(request: NextRequest) {
  return withBrandPrivacy(request, handleGET);
}
