"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { createPortal } from "react-dom";

import RadialNetworkView, {
  type RadialEntity,
  type RadialLevel,
  type RadialLinkMode,
  type RadialNode,
} from "../../components/demand-network/views/RadialNetworkView";
import MatrixView from "../../components/demand-network/views/MatrixView";
import SankeyView from "../../components/demand-network/views/SankeyView";
import SmallMultiplesView from "../../components/demand-network/views/SmallMultiplesView";
import TimeView from "../../components/demand-network/views/TimeView";
import type { DNViewMode } from "../../components/demand-network/views/types";
import { ChipToggleGroup, Toolbar } from "../../components/demand-network/ControlsToolbar";
import { useScope, type StudyOption } from "../../components/layout/ScopeProvider";
import { pick, useLang, type Lang } from "../../lib/i18n";
import { localizeServerMessage, localizeServerNotice } from "../../lib/server-messages";
import { isSmallBase, SMALL_BASE_MARK, SMALL_BASE_N } from "../../lib/sample-size";
import { getLinkBase } from "../../components/demand-network/views/helpers";

type NetworkNode = {
  id: string;
  type: string;
  label: string;
  size: number;
  group: string;
  sector?: string | null;
  subsector?: string | null;
  category?: string | null;
  context_key?: string | null;
  halo_key?: string | null;
  context_sources?: Array<{
    study_id?: string;
    sector?: string | null;
    subsector?: string | null;
    category?: string | null;
  }> | null;
  colorMeta?: Record<string, unknown> | null;
};

type NetworkLink = {
  source: string;
  target: string;
  weight: number;
  type: string;
  w_recall_raw?: number | null;
  w_consideration_raw?: number | null;
  w_purchase_raw?: number | null;
  w_recall_norm?: number | null;
  w_consideration_norm?: number | null;
  w_purchase_norm?: number | null;
  n_base?: number | null;
  /** Personas en la base (B-003): las de la marca para recall, quienes recuerdan para consideración/compra. */
  n_people?: number | null;
  n_recall?: number | null;
  colorMeta?: Record<string, unknown> | null;
};

type NetworkResponse = {
  ok: boolean;
  metric: string;
  filters: Record<string, unknown>;
  nodes: NetworkNode[];
  links: NetworkLink[];
  meta: {
    cache_hit: boolean;
    generated_at: string;
    note?: string | null;
    warning?: string | null;
    synthetic?: boolean;
    empty_reason?: string | null;
    node_counts?: { brand?: number; touchpoint?: number };
    link_count?: number;
    link_metric_counts?: { recall?: number; consideration?: number; purchase?: number };
  };
};

const METRICS = ["recall", "consideration", "purchase"] as const;
// Vistas del rediseño naawa. El grafo de fuerzas anterior («Grafo») se retiró por decisión del usuario.
const VIEW_OPTIONS: Array<{ label: { es: string; en: string }; value: DNViewMode }> = [
  { label: { es: "Red", en: "Network" }, value: "radial" },
  { label: { es: "Matriz", en: "Matrix" }, value: "matrix" },
  { label: { es: "Flujo", en: "Flow" }, value: "sankey" },
  { label: { es: "Por sector", en: "By sector" }, value: "multiples" },
  { label: { es: "En el tiempo", en: "Over time" }, value: "time" },
];

type LoadState = "idle" | "loading" | "error";

type MetricKey = (typeof METRICS)[number];
type BrandsMode = "enable" | "disable";
type BenchmarkGroupLevel = "sector" | "subsector" | "category" | "selection_benchmark";

const BRANDS_MODE_STORAGE_KEY = "bbs_brands_mode";

const metricLabel = (metric: MetricKey, lang: Lang) => {
  switch (metric) {
    case "consideration":
      return pick(lang, "Consideración", "Consideration");
    case "purchase":
      return pick(lang, "Compra", "Purchase");
    default:
      return "Recall";
  }
};


const asFinite = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;

const scaleValues = (values: number[], minSize: number, maxSize: number): number[] => {
  if (!values.length) return [];
  const min = Math.min(...values);
  const max = Math.max(...values);
  if (max <= min) return values.map(() => (minSize + maxSize) / 2);
  const span = max - min;
  return values.map((value) => minSize + ((value - min) / span) * (maxSize - minSize));
};

const taxonomyValueFromNode = (node: NetworkNode | undefined, level: Exclude<BenchmarkGroupLevel, "selection_benchmark">) => {
  if (!node) return null;
  const direct = level === "sector" ? node.sector : level === "subsector" ? node.subsector : node.category;
  if (typeof direct === "string" && direct.trim()) return direct.trim();
  const fromSources = (node.context_sources || [])
    .map((item) => (level === "sector" ? item.sector : level === "subsector" ? item.subsector : item.category))
    .find((value) => typeof value === "string" && value.trim());
  return typeof fromSources === "string" ? fromSources.trim() : null;
};

const taxonomyValueFromNodeByStudy = (
  node: NetworkNode | undefined,
  level: Exclude<BenchmarkGroupLevel, "selection_benchmark">,
  studyId: string | null
) => {
  if (!node || !studyId) return null;
  const sources = Array.isArray(node.context_sources) ? node.context_sources : [];
  const matched = sources.find((item) => {
    const sourceStudyId = typeof item.study_id === "string" ? item.study_id.trim() : "";
    return sourceStudyId.length > 0 && sourceStudyId === studyId;
  });
  if (!matched) return null;
  const value =
    level === "sector"
      ? matched.sector
      : level === "subsector"
      ? matched.subsector
      : matched.category;
  return typeof value === "string" && value.trim() ? value.trim() : null;
};

const taxonomyValueFromStudyCatalog = (
  studiesById: Map<string, StudyOption>,
  level: Exclude<BenchmarkGroupLevel, "selection_benchmark">,
  studyId: string | null
) => {
  if (!studyId) return null;
  const study = studiesById.get(studyId);
  if (!study) return null;
  const value = level === "sector" ? study.sector : level === "subsector" ? study.subsector : study.category;
  return typeof value === "string" && value.trim() ? value.trim() : null;
};

const buildBenchmarkViewData = (
  data: NetworkResponse,
  groupLevel: BenchmarkGroupLevel,
  selectionLabel?: string | null,
  studiesById: Map<string, StudyOption> = new Map()
): { nodes: NetworkNode[]; links: NetworkLink[] } => {
  const nodeById = new Map(data.nodes.map((node) => [node.id, node]));
  const groupStats = new Map<
    string,
    {
      id: string;
      label: string;
      metricMass: number;
      awarenessWeighted: number;
      awarenessWeight: number;
      weightedRecall: number;
      weightedConsideration: number;
      weightedPurchase: number;
      weightRecall: number;
      weightConsideration: number;
      weightPurchase: number;
      baseN: number;
    }
  >();
  const tpStats = new Map<string, number>();
  const pairStats = new Map<
    string,
    {
      source: string;
      target: string;
      weightedRecall: number;
      weightedConsideration: number;
      weightedPurchase: number;
      weightRecall: number;
      weightConsideration: number;
      weightPurchase: number;
      baseN: number;
      people: number | null;
      recallers: number | null;
      studies: Set<string>;
    }
  >();

  const resolveGroupLabels = (
    brandNode: NetworkNode,
    linkStudyId: string | null
  ): string[] => {
    if (groupLevel === "selection_benchmark") {
      return [selectionLabel?.trim() || "Selection Benchmark"];
    }
    const level = groupLevel as Exclude<BenchmarkGroupLevel, "selection_benchmark">;
    if (linkStudyId) {
      const direct =
        taxonomyValueFromStudyCatalog(studiesById, level, linkStudyId) ||
        taxonomyValueFromNodeByStudy(brandNode, level, linkStudyId) ||
        taxonomyValueFromNode(brandNode, level) ||
        "Unassigned";
      return [direct];
    }
    const sources = Array.isArray(brandNode.context_sources) ? brandNode.context_sources : [];
    const fromSources = Array.from(
      new Set(
        sources
          .map((source) => {
            const value =
              level === "sector"
                ? source.sector
                : level === "subsector"
                  ? source.subsector
                  : source.category;
            return typeof value === "string" ? value.trim() : "";
          })
          .filter((value) => value.length > 0)
      )
    );
    if (fromSources.length) return fromSources;
    return [taxonomyValueFromNode(brandNode, level) || "Unassigned"];
  };

  for (const link of data.links) {
    if (link.type !== "primary_tp_brand") continue;
    const brandNode = nodeById.get(link.target);
    const tpNode = nodeById.get(link.source);
    if (!brandNode || !tpNode) continue;
    const linkStudyId =
      typeof link.colorMeta?.study_id === "string" ? link.colorMeta.study_id : null;
    const w = Math.max(1, asFinite(link.n_base) || 0);
    const recall = asFinite(link.w_recall_raw);
    const consideration = asFinite(link.w_consideration_raw);
    const purchase = asFinite(link.w_purchase_raw);
    const metricMass = recall ?? consideration ?? purchase ?? 0;
    const labels = resolveGroupLabels(brandNode, linkStudyId);
    const splitFactor = labels.length > 0 ? 1 / labels.length : 1;

    for (const groupLabel of labels) {
      const groupId = `bench:${groupLevel}:${groupLabel}`;
      const splitWeight = w * splitFactor;
      if (!groupStats.has(groupId)) {
        groupStats.set(groupId, {
          id: groupId,
          label: groupLabel,
          metricMass: 0,
          awarenessWeighted: 0,
          awarenessWeight: 0,
          weightedRecall: 0,
          weightedConsideration: 0,
          weightedPurchase: 0,
          weightRecall: 0,
          weightConsideration: 0,
          weightPurchase: 0,
          baseN: 0,
        });
      }
      const group = groupStats.get(groupId)!;
      group.metricMass += metricMass * splitWeight;
      group.baseN += splitWeight;
      if (recall !== null) {
        group.weightedRecall += recall * splitWeight;
        group.weightRecall += splitWeight;
      }
      if (consideration !== null) {
        group.weightedConsideration += consideration * splitWeight;
        group.weightConsideration += splitWeight;
      }
      if (purchase !== null) {
        group.weightedPurchase += purchase * splitWeight;
        group.weightPurchase += splitWeight;
      }
      const brandAwarenessPct = asFinite(brandNode.colorMeta?.kpi_awareness);
      if (brandAwarenessPct !== null) {
        group.awarenessWeighted += (brandAwarenessPct / 100) * splitWeight;
        group.awarenessWeight += splitWeight;
      }

      tpStats.set(link.source, (tpStats.get(link.source) || 0) + metricMass * splitWeight);
      const pairKey = `${link.source}||${groupId}`;
      if (!pairStats.has(pairKey)) {
        pairStats.set(pairKey, {
          source: link.source,
          target: groupId,
          weightedRecall: 0,
          weightedConsideration: 0,
          weightedPurchase: 0,
          weightRecall: 0,
          weightConsideration: 0,
          weightPurchase: 0,
          baseN: 0,
          people: null,
          recallers: null,
          studies: new Set<string>(),
        });
      }
      const pair = pairStats.get(pairKey)!;
      pair.baseN += splitWeight;
      // Personas (B-003): se reparten entre los grupos de la marca igual que el peso.
      const people = asFinite(link.n_people);
      const recallers = asFinite(link.n_recall);
      if (people !== null) pair.people = (pair.people ?? 0) + people * splitFactor;
      if (recallers !== null) pair.recallers = (pair.recallers ?? 0) + recallers * splitFactor;
      const studyId = link.colorMeta?.study_id;
      if (typeof studyId === "string" && studyId) pair.studies.add(studyId);
      if (recall !== null) {
        pair.weightedRecall += recall * splitWeight;
        pair.weightRecall += splitWeight;
      }
      if (consideration !== null) {
        pair.weightedConsideration += consideration * splitWeight;
        pair.weightConsideration += splitWeight;
      }
      if (purchase !== null) {
        pair.weightedPurchase += purchase * splitWeight;
        pair.weightPurchase += splitWeight;
      }
    }
  }

  const touchpointNodes = Array.from(tpStats.keys())
    .map((id) => nodeById.get(id))
    .filter((node): node is NetworkNode => Boolean(node))
    .sort((a, b) => a.label.localeCompare(b.label));
  const groupNodesRaw = Array.from(groupStats.values()).sort((a, b) => a.label.localeCompare(b.label));

  const tpSizes = scaleValues(
    touchpointNodes.map((node) => tpStats.get(node.id) || 0),
    10,
    28
  );
  const groupSizes = scaleValues(
    groupNodesRaw.map((group) =>
      group.awarenessWeight > 0 ? group.awarenessWeighted / group.awarenessWeight : group.metricMass || 0
    ),
    14,
    34
  );

  const nodes: NetworkNode[] = [
    ...groupNodesRaw.map((group, index) => ({
      id: group.id,
      type: "brand",
      label: group.label,
      size: groupSizes[index] || 18,
      group: "benchmark",
      sector: groupLevel === "sector" ? group.label : null,
      subsector: groupLevel === "subsector" ? group.label : null,
      category: groupLevel === "category" ? group.label : null,
      context_key: group.label,
      halo_key: group.label,
      colorMeta: {
        aggregated: true,
        benchmark_level: groupLevel,
        base_n: group.baseN,
        kpi_awareness:
          group.awarenessWeight > 0
            ? Math.round((group.awarenessWeighted / group.awarenessWeight) * 1000) / 10
            : null,
      },
    })),
    ...touchpointNodes.map((node, index) => ({
      ...node,
      size: tpSizes[index] || node.size,
    })),
  ];

  const links: NetworkLink[] = Array.from(pairStats.values()).map((pair) => ({
    source: pair.source,
    target: pair.target,
    type: "primary_tp_brand",
    weight: pair.weightRecall > 0 ? pair.weightedRecall / pair.weightRecall : 0,
    w_recall_raw: pair.weightRecall > 0 ? pair.weightedRecall / pair.weightRecall : null,
    w_consideration_raw:
      pair.weightConsideration > 0 ? pair.weightedConsideration / pair.weightConsideration : null,
    w_purchase_raw: pair.weightPurchase > 0 ? pair.weightedPurchase / pair.weightPurchase : null,
    n_base: pair.baseN,
    n_people: pair.people,
    n_recall: pair.recallers,
    colorMeta: {
      aggregated: true,
      benchmark_link: true,
      studies: pair.studies.size,
      consideration_given_recall:
        pair.weightConsideration > 0 ? pair.weightedConsideration / pair.weightConsideration : null,
      purchase_given_recall: pair.weightPurchase > 0 ? pair.weightedPurchase / pair.weightPurchase : null,
    },
  }));

  return { nodes, links };
};

function InlineSelect({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: Array<{ value: string; label: string }>;
  onChange: (value: string) => void;
}) {
  return (
    <label className="flex items-center gap-2.5">
      <span className="etiqueta text-[11px]">{label}</span>
      <span className="relative">
        <select
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className="h-11 appearance-none border border-borde bg-white pl-3 pr-8 text-sm font-medium text-tinta hover:border-gris focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-marca"
        >
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <span aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gris">
          ▾
        </span>
      </span>
    </label>
  );
}

export default function DemandNetworkPage() {
  const { t, lang } = useLang();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { scope, studies, dateOptions } = useScope();
  const advancedOpen = searchParams.get("scope_advanced") === "1";
  const brandsModeFromQuery: BrandsMode = (() => {
    const shared = searchParams.get("brands_mode");
    if (shared === "enable" || shared === "disable") return shared;
    return searchParams.get("network_brands") === "enable" ? "enable" : "disable";
  })();
  const [metric, setMetric] = useState<MetricKey>("recall");
  const [viewMode, setViewMode] = useState<DNViewMode>("radial");
  // Nivel de la vista Red. null = automático (sigue a la selección del alcance).
  const [radialLevelPick, setRadialLevelPick] = useState<RadialLevel | null>(null);
  const [radialLinkMode, setRadialLinkMode] = useState<RadialLinkMode>("featured");
  const [highlightPick, setHighlightPick] = useState<string | null>(null);
  const [brandsMode, setBrandsMode] = useState<BrandsMode>(brandsModeFromQuery);
  const [canToggleBrands, setCanToggleBrands] = useState(true);
  const [reloadTick, setReloadTick] = useState(0);
  const [data, setData] = useState<NetworkResponse | null>(null);
  const [state, setState] = useState<LoadState>("idle");
  const [error, setError] = useState<string | null>(null);
  const [advancedSlot, setAdvancedSlot] = useState<HTMLElement | null>(null);
  const requestSeqRef = useRef(0);
  const requestAbortRef = useRef<AbortController | null>(null);
  const activeQueryRef = useRef("");

  useEffect(() => {
    let active = true;
    fetch("/api/auth/me", { cache: "no-store" })
      .then((response) => response.json())
      .then((payload: { can_toggle_brands?: boolean }) => {
        if (!active) return;
        setCanToggleBrands(payload?.can_toggle_brands !== false);
      })
      .catch(() => {
        if (!active) return;
        setCanToggleBrands(true);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    setBrandsMode(brandsModeFromQuery);
  }, [brandsModeFromQuery]);

  useEffect(() => {
    if (!canToggleBrands && brandsMode === "enable") {
      setBrandsMode("disable");
    }
  }, [canToggleBrands, brandsMode]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const hasShared = searchParams.has("brands_mode");
    const hasLegacy = searchParams.has("network_brands") || searchParams.has("journey_brands");
    if (hasShared || hasLegacy) return;
    const stored = window.localStorage.getItem(BRANDS_MODE_STORAGE_KEY);
    if (stored !== "enable" && stored !== "disable") return;
    const params = new URLSearchParams(searchParams.toString());
    params.set("brands_mode", stored);
    params.set("network_brands", stored);
    if (stored === "enable") params.set("journey_brands", "1");
    else params.delete("journey_brands");
    router.replace(`${pathname}${params.toString() ? `?${params.toString()}` : ""}`, { scroll: false });
  }, [pathname, router, searchParams]);

  useEffect(() => {
    if (typeof document === "undefined") return;
    if (!advancedOpen) {
      setAdvancedSlot(null);
      return;
    }
    const syncSlot = () => {
      setAdvancedSlot(document.getElementById("dn-advanced-controls-slot"));
    };
    syncSlot();
    const frame = window.requestAnimationFrame(syncSlot);
    return () => window.cancelAnimationFrame(frame);
  }, [advancedOpen]);

  const setBrandsModeWithUrl = useCallback(
    (nextMode: BrandsMode) => {
      if (nextMode === "enable" && !canToggleBrands) return;
      setBrandsMode(nextMode);
      if (typeof window !== "undefined") {
        window.localStorage.setItem(BRANDS_MODE_STORAGE_KEY, nextMode);
      }
      const params = new URLSearchParams(searchParams.toString());
      params.set("brands_mode", nextMode);
      params.set("network_brands", nextMode);
      if (nextMode === "enable") params.set("journey_brands", "1");
      else params.delete("journey_brands");
      router.replace(`${pathname}${params.toString() ? `?${params.toString()}` : ""}`, { scroll: false });
    },
    [canToggleBrands, pathname, router, searchParams]
  );

  const query = useMemo(() => {
    const params = new URLSearchParams({ metric_mode: metric });
    params.set("taxonomy_view", scope.taxonomyView);
    if (scope.studyIds.length) {
      params.set("study_ids", scope.studyIds.join(","));
    }
    if (scope.sector) params.set("sector", scope.sector);
    if (scope.subsector) params.set("subsector", scope.subsector);
    if (scope.category) {
      params.set("category", scope.category);
    }
    if (brandsMode === "enable" && scope.brands.length) {
      params.set("brands", scope.brands.join(","));
    }
    if (scope.gender.length) params.set("gender", scope.gender.join(","));
    if (scope.nse.length) params.set("nse", scope.nse.join(","));
    if (scope.state.length) params.set("state", scope.state.join(","));
    if (scope.ageMin !== null) params.set("age_min", String(scope.ageMin));
    if (scope.ageMax !== null) params.set("age_max", String(scope.ageMax));
    if (scope.years.length) params.set("years", scope.years.join(","));
    return params.toString();
  }, [brandsMode, metric, scope]);

  useEffect(() => {
    const seq = requestSeqRef.current + 1;
    requestSeqRef.current = seq;
    activeQueryRef.current = query;
    requestAbortRef.current?.abort();
    const abortController = new AbortController();
    requestAbortRef.current = abortController;

    const handle = setTimeout(() => {
      const load = async () => {
        setState("loading");
        setError(null);
        try {
          const response = await fetch(`/network?${query}`, { signal: abortController.signal });
          if (
            abortController.signal.aborted ||
            seq !== requestSeqRef.current ||
            activeQueryRef.current !== query
          ) {
            return;
          }
          const payload = (await response.json().catch(() => null)) as (NetworkResponse & { detail?: unknown }) | null;
          if (!response.ok || !payload?.ok) {
            throw new Error(typeof payload?.detail === "string" ? payload.detail : `HTTP ${response.status}`);
          }
          setData(payload);
          setState("idle");
        } catch (err) {
          if (
            abortController.signal.aborted ||
            seq !== requestSeqRef.current ||
            activeQueryRef.current !== query
          ) {
            return;
          }
          setState("error");
          setError(err instanceof Error ? err.message : null);
        }
      };

      load();
    }, 250);

    return () => {
      clearTimeout(handle);
      abortController.abort();
    };
  }, [query, reloadTick]);

  const benchmarkGroupLevel: BenchmarkGroupLevel = useMemo(() => {
    if (!scope.sector) return "sector";
    if (!scope.subsector) return "subsector";
    if (!scope.category) return "category";
    return "selection_benchmark";
  }, [scope.category, scope.sector, scope.subsector]);

  const studiesById = useMemo(() => {
    const map = new Map<string, StudyOption>();
    for (const study of studies) {
      if (typeof study.study_id !== "string" || !study.study_id.trim()) continue;
      map.set(study.study_id.trim(), {
        ...study,
        sector:
          scope.taxonomyView === "market"
            ? study.market_sector ?? study.sector ?? null
            : study.sector ?? null,
        subsector:
          scope.taxonomyView === "market"
            ? study.market_subsector ?? study.subsector ?? null
            : study.subsector ?? null,
        category:
          scope.taxonomyView === "market"
            ? study.market_category ?? study.category ?? null
            : study.category ?? null,
      });
    }
    return map;
  }, [scope.taxonomyView, studies]);

  const viewData = useMemo(() => {
    if (!data) return null;
    if (brandsMode === "enable") {
      return { nodes: data.nodes, links: data.links };
    }
    return buildBenchmarkViewData(data, benchmarkGroupLevel, scope.category, studiesById);
  }, [benchmarkGroupLevel, brandsMode, data, scope.category, studiesById]);

  const selectedBrandsWithoutLinks = useMemo(() => {
    if (brandsMode === "disable" || !scope.brands.length || !viewData) return 0;
    const renderedBrands = new Set(
      viewData.nodes
        .filter((node) => node.type === "brand")
        .map((node) => node.label.toLowerCase().trim())
    );
    return scope.brands.filter((brand) => !renderedBrands.has(brand.toLowerCase().trim())).length;
  }, [brandsMode, scope.brands, viewData]);
  // ---- Rediseño naawa: datos de apoyo para Red / Matriz / Flujo / Por sector / En el tiempo ----
  const rawSectors = useMemo(() => {
    // Solo sectores con al menos una conexión: un sector sin datos de touchpoints no se puede resaltar.
    const connected = new Set((data?.links ?? []).filter((link) => link.type === "primary_tp_brand").map((link) => link.target));
    const set = new Set<string>();
    for (const node of data?.nodes ?? []) {
      if (node.type !== "brand" || !connected.has(node.id)) continue;
      const sector = (node as NetworkNode & { market_sector?: string | null }).market_sector || node.sector;
      if (sector && sector !== "Unassigned") set.add(sector);
    }
    return Array.from(set).sort();
  }, [data]);
  // Resaltar: lo elegido; si no, el sector del alcance.
  const highlightSector = highlightPick ?? scope.sector ?? null;
  const entityLabels =
    brandsMode === "enable"
      ? { plural: t("marcas", "brands"), singular: t("marca", "brand") }
      : benchmarkGroupLevel === "sector"
        ? { plural: t("sectores", "sectors"), singular: "sector" }
        : benchmarkGroupLevel === "subsector"
          ? { plural: t("subsectores", "subsectors"), singular: "subsector" }
          : benchmarkGroupLevel === "category"
            ? { plural: t("categorías", "categories"), singular: t("categoría", "category") }
            : { plural: "benchmark", singular: "benchmark" };
  const scopeYears = useMemo(() => {
    if (scope.years.length) return scope.years.slice().sort();
    const set = new Set<string>();
    for (const value of dateOptions.quarters) {
      const match = String(value).match(/(19|20)\d{2}/);
      if (match) set.add(match[0]);
    }
    return Array.from(set).sort();
  }, [dateOptions.quarters, scope.years]);
  const yearsText = scopeYears.length
    ? scopeYears.length === 1
      ? scopeYears[0]
      : `${scopeYears[0]}–${scopeYears[scopeYears.length - 1]}`
    : "";
  const sourceText = t(
    `Fuente: BBS, base consolidada de estudios${yearsText ? ` ${yearsText}` : ""}.`,
    `Source: BBS, consolidated study base${yearsText ? ` ${yearsText}` : ""}.`
  );
  const RADIAL_LEVEL_LABEL: Record<RadialLevel, string> = {
    sector: "Sector",
    subsector: "Subsector",
    category: t("Categoría", "Category"),
  };
  const defaultRadialLevel: RadialLevel =
    brandsMode === "enable" ? "category" : benchmarkGroupLevel === "selection_benchmark" ? "category" : benchmarkGroupLevel;
  const radialLevel = radialLevelPick ?? defaultRadialLevel;
  useEffect(() => {
    setRadialLevelPick(null);
  }, [brandsMode, scope.sector, scope.subsector, scope.category]);

  const radial = useMemo(() => {
    if (!data) return null;
    // Sector al que pertenece cada subsector / categoría, según el catálogo de estudios.
    const parentSector = new Map<string, string>();
    // Subsector al que pertenece cada categoría: rótulo intermedio cuando se agrupa por categoría.
    const parentSubsector = new Map<string, string>();
    for (const study of studiesById.values()) {
      if (study.category && study.subsector) parentSubsector.set(study.category, study.subsector);
      if (!study.sector) continue;
      if (study.subsector) parentSector.set(`subsector:${study.subsector}`, study.sector);
      if (study.category) parentSector.set(`category:${study.category}`, study.sector);
    }

    if (brandsMode === "enable") {
      const nodes: RadialNode[] = data.nodes.map((raw) => {
        if (raw.type !== "brand") return raw;
        const node = raw as NetworkNode & {
          market_sector?: string | null;
          market_subsector?: string | null;
          market_category?: string | null;
        };
        const sector = node.market_sector || node.sector || null;
        const subsector = node.market_subsector || node.subsector || null;
        const category = node.market_category || node.category || null;
        return {
          id: node.id,
          type: node.type,
          label: node.label,
          sector,
          // Misma jerarquía que el modo por nivel, con las marcas como último nivel.
          groups: (radialLevel === "sector"
            ? [sector]
            : radialLevel === "subsector"
              ? [sector, subsector]
              : [sector, subsector, category]
          ).filter((value): value is string => Boolean(value)),
          detail: [sector, subsector, category].filter(Boolean).join(" · "),
        };
      });
      const grouping =
        radialLevel === "sector" ? "sector" : radialLevel === "subsector" ? "sector y subsector" : "sector, subsector y categoría";
      const groupingEn =
        radialLevel === "sector" ? "sector" : radialLevel === "subsector" ? "sector and subsector" : "sector, subsector and category";
      const entity: RadialEntity = {
        plural: "marcas",
        singular: "marca",
        feminine: true,
        description: `una marca, agrupada por ${grouping}`,
        en: { plural: "brands", singular: "brand", description: `a brand, grouped by ${groupingEn}` },
      };
      return { nodes, links: data.links, entity };
    }

    // Por nivel: nunca se muestran marcas, solo el agregado de cada sector, subsector o categoría.
    const aggregated = buildBenchmarkViewData(data, radialLevel, scope.category, studiesById);
    const nodes: RadialNode[] = aggregated.nodes.map((node) => {
      if (node.type !== "brand") return node;
      const sector = radialLevel === "sector" ? node.label : parentSector.get(`${radialLevel}:${node.label}`) ?? null;
      const subsector = radialLevel === "category" ? parentSubsector.get(node.label) ?? null : null;
      return {
        id: node.id,
        type: node.type,
        label: node.label,
        sector,
        groups: radialLevel === "sector" ? [] : [sector, subsector].filter((value): value is string => Boolean(value)),
        detail: radialLevel === "sector" ? null : [sector, subsector].filter(Boolean).join(" · "),
      };
    });
    const entity: RadialEntity =
      radialLevel === "sector"
        ? {
            plural: "sectores",
            singular: "sector",
            feminine: false,
            description: "un sector",
            en: { plural: "sectors", singular: "sector", description: "a sector" },
          }
        : radialLevel === "subsector"
          ? {
              plural: "subsectores",
              singular: "subsector",
              feminine: false,
              description: "un subsector, agrupado por sector",
              en: { plural: "subsectors", singular: "subsector", description: "a subsector, grouped by sector" },
            }
          : {
              plural: "categorías",
              singular: "categoría",
              feminine: true,
              description: "una categoría, agrupada por sector y subsector",
              en: { plural: "categories", singular: "category", description: "a category, grouped by sector and subsector" },
            };
    return { nodes, links: aggregated.links, entity };
  }, [brandsMode, data, radialLevel, scope.category, studiesById]);

  const timeBaseQuery = useMemo(() => {
    const params = new URLSearchParams(query);
    params.delete("years");
    return params.toString();
  }, [query]);

  const advancedControlsContent = advancedOpen ? (
    <Toolbar className="w-full max-w-full">
      <ChipToggleGroup
        label={t("Marcas", "Brands")}
        tooltip={t(
          "Por marca muestra cada marca; por nivel agrupa en benchmarks (sector, subsector o categoría).",
          "By brand shows each brand; by level groups them into benchmarks (sector, subsector or category)."
        )}
        value={brandsMode}
        options={[
          {
            label: t("Por marca", "By brand"),
            value: "enable" as const,
            disabled: !canToggleBrands,
            tooltip: !canToggleBrands ? t("Sin permiso para ver marcas.", "No permission to view brands.") : undefined,
          },
          { label: t("Por nivel", "By level"), value: "disable" as const },
        ]}
        onChange={setBrandsModeWithUrl}
      />
    </Toolbar>
  ) : null;

  // Aviso de muestra chica (B-003): conexiones de la vista activa cuya base es menor a 30 personas.
  const { smallBaseCount, smallBaseTotal } = useMemo(() => {
    const links = viewMode === "radial" ? radial?.links ?? [] : viewData?.links ?? [];
    let count = 0;
    let total = 0;
    for (const link of links) {
      if (link.type !== "primary_tp_brand") continue;
      total += 1;
      if (isSmallBase(getLinkBase(link, metric))) count += 1;
    }
    return { smallBaseCount: count, smallBaseTotal: total };
  }, [metric, radial, viewData, viewMode]);

  return (
    <main className="flex flex-col gap-8">
      {advancedControlsContent && advancedSlot ? createPortal(advancedControlsContent, advancedSlot) : null}

      <div className="flex flex-col gap-3.5">
        {/* Igual que la pestaña del menú. */}
        <h1 className="m-0 text-[40px] font-semibold leading-[1.1] tracking-[-0.02em]">Network</h1>
        <p className="m-0 max-w-[760px] font-serif text-[17px] leading-relaxed text-prosa">
          {t(
            "Todas las conexiones entre marcas y medios: cada marca medida, unida a cada touchpoint donde los usuarios la recuerdan.",
            "Every connection between brands and media: each measured brand, linked to every touchpoint where people recall it."
          )}
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-t border-b-filete border-t-tinta py-2.5">
        <div role="group" aria-label={t("Vista", "View")} className="flex flex-wrap divide-x divide-filete border border-borde">
          {VIEW_OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              aria-pressed={viewMode === option.value}
              onClick={() => setViewMode(option.value)}
              className={`min-h-[44px] px-4 text-sm font-medium transition-colors ${
                viewMode === option.value ? "bg-marca text-white" : "bg-white text-tinta hover:bg-niebla"
              }`}
            >
              {option.label[lang]}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-5">
          {viewMode === "radial" ? (
            <InlineSelect
              label={brandsMode === "enable" ? t("Agrupar marcas por", "Group brands by") : t("Agrupar por", "Group by")}
              value={radialLevel}
              options={(["sector", "subsector", "category"] as const).map((level) => ({
                value: level,
                label: RADIAL_LEVEL_LABEL[level],
              }))}
              onChange={(value) => setRadialLevelPick(value as RadialLevel)}
            />
          ) : null}
          {viewMode === "radial" ? (
            <InlineSelect
              label={t("Conexiones", "Connections")}
              value={radialLinkMode}
              options={[
                { value: "featured", label: t("Destacadas", "Featured") },
                { value: "all", label: t("Todas", "All") },
              ]}
              onChange={(value) => setRadialLinkMode(value as RadialLinkMode)}
            />
          ) : null}
          {viewMode !== "time" ? (
            <InlineSelect
              label={t("Resaltar", "Highlight")}
              value={highlightSector ?? ""}
              options={[{ value: "", label: t("Ninguno", "None") }, ...rawSectors.map((sector) => ({ value: sector, label: sector }))]}
              onChange={(value) => setHighlightPick(value || null)}
            />
          ) : null}
          <InlineSelect
            label={t("Métrica", "Metric")}
            value={metric}
            options={METRICS.map((item) => ({ value: item, label: metricLabel(item, lang) }))}
            onChange={(value) => setMetric(value as MetricKey)}
          />
        </div>
      </div>

      <section className="relative">
        {data?.meta?.warning && (
          <div className="mb-4 border border-borde bg-white px-4 py-3 font-serif text-sm text-prosa">{localizeServerNotice(lang, data.meta.warning)}</div>
        )}
        {smallBaseCount > 0 && viewMode !== "time" && (
          <div className="mb-4 border border-borde bg-white px-4 py-3 font-serif text-sm text-prosa">
            {t(
              `${SMALL_BASE_MARK} ${smallBaseCount} de ${smallBaseTotal} conexiones tienen una base menor a ${SMALL_BASE_N} personas${
                metric === "recall" ? "" : " (para consideración y compra, la base son quienes recuerdan la marca en ese touchpoint)"
              }. Se muestran, pero pocas respuestas pueden moverlas mucho; en la matriz y en el detalle de la red van marcadas con ${SMALL_BASE_MARK}.`,
              `${SMALL_BASE_MARK} ${smallBaseCount} of ${smallBaseTotal} connections have a base under ${SMALL_BASE_N} people${
                metric === "recall" ? "" : " (for consideration and purchase, the base is those who recall the brand at that touchpoint)"
              }. They are shown, but a few answers can move them a lot; the matrix and the network detail mark them with ${SMALL_BASE_MARK}.`
            )}
          </div>
        )}
        {selectedBrandsWithoutLinks > 0 && (
          <div className="mb-4 border border-borde bg-white px-4 py-3 font-serif text-sm text-prosa">
            {selectedBrandsWithoutLinks === 1
              ? t(
                  "1 marca seleccionada no tiene conexiones en el alcance actual.",
                  "1 selected brand has no connections in the current scope."
                )
              : t(
                  `${selectedBrandsWithoutLinks} marcas seleccionadas no tienen conexiones en el alcance actual.`,
                  `${selectedBrandsWithoutLinks} selected brands have no connections in the current scope.`
                )}
          </div>
        )}
        {data?.meta?.empty_reason && (
          <div className="mb-4 border border-borde bg-white px-4 py-3 font-serif text-sm text-prosa">{localizeServerNotice(lang, data.meta.empty_reason)}</div>
        )}

        {state === "loading" && viewMode !== "time" && (
          <div className="h-[640px] animate-pulse border border-filete bg-humo" aria-label={t("Cargando la red", "Loading the network")} />
        )}

        {state === "error" && (
          <div className="border border-terracota/40 bg-white p-6">
            <p className="m-0 font-serif text-sm text-terracota">
              {localizeServerMessage(lang, error, { es: "No se pudo cargar la red.", en: "Could not load the network." })}
            </p>
            <button
              className="mt-4 h-10 border border-borde bg-white px-4 text-sm font-medium text-marca hover:border-marca"
              type="button"
              onClick={() => setReloadTick((prev) => prev + 1)}
            >
              {t("Reintentar", "Retry")}
            </button>
          </div>
        )}

        {state === "idle" && radial && viewMode === "radial" && (
          <RadialNetworkView
            nodes={radial.nodes}
            links={radial.links}
            metric={metric}
            entity={radial.entity}
            highlightSector={highlightSector}
            linkMode={radialLinkMode}
            maxFeaturedPerEntity={brandsMode === "enable" ? 3 : null}
            source={sourceText}
          />
        )}
        {state === "idle" && data && viewData && viewMode === "matrix" && (
          <MatrixView
            nodes={viewData.nodes}
            links={viewData.links}
            metricMode={metric}
            highlight={highlightSector}
            entityLabel={entityLabels.plural}
            source={sourceText}
          />
        )}
        {state === "idle" && data && viewData && viewMode === "sankey" && (
          <SankeyView
            nodes={viewData.nodes}
            links={viewData.links}
            metricMode={metric}
            highlight={highlightSector}
            entityLabel={entityLabels.plural}
            entitySingular={entityLabels.singular}
            source={sourceText}
          />
        )}
        {state === "idle" && data && viewData && viewMode === "multiples" && (
          <SmallMultiplesView
            nodes={viewData.nodes}
            links={viewData.links}
            metricMode={metric}
            highlight={highlightSector}
            entityLabel={entityLabels.plural}
            entitySingular={entityLabels.singular}
            source={sourceText}
          />
        )}
        {viewMode === "time" && (
          <TimeView baseQuery={timeBaseQuery} years={scopeYears} metricMode={metric} sourcePrefix={sourceText} />
        )}
      </section>
    </main>
  );
}
