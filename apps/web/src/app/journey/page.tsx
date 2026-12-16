"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { postJourneyTableMultiDetailed } from "../../lib/api";
import { useScope } from "../../components/layout/ScopeProvider";
import { buildJourneyModel } from "../../features/journey/data/journeyDerived";
import { runJourneyDataSanityChecks } from "../../features/journey/data/journeyDataSanity";
import JourneyFlow, {
  FLOW_STAGES,
  FocusKpis,
  toUnit,
  type FlowEntity,
} from "../../features/journey/components/JourneyFlow";
import JourneyInsights from "../../features/journey/components/JourneyInsights";
import JourneyHeatmapTable from "../../features/journey/components/JourneyHeatmapTable";
import { generateJourneyInsights } from "../../features/journey/insights/generateJourneyInsights";
import type { JourneyInsight } from "../../features/journey/insights/generateJourneyInsights";
import { journeySamples, buildJourneyHeatmap } from "../../features/journey/heatmap/buildJourneyHeatmap";
import FocusPicker from "../../features/journey/components/FocusPicker";
import type { JourneyModel } from "../../features/journey/data/journeySchema";
import { pctEs, pts, signedPts, stageName } from "../../features/journey/data/stageNames";
import { pick, useLang, type Lang } from "../../lib/i18n";
import { genderLabel } from "../../lib/demographic-labels";
import { serverMessagePair } from "../../lib/server-messages";

type TableRow = {
  [key: string]: unknown;
  study_id: string;
  sector: string | null;
  subsector: string | null;
  category: string | null;
  brand: string;
  brand_awareness: number | null;
  ad_awareness: number | null;
  brand_consideration: number | null;
  brand_purchase: number | null;
  brand_satisfaction: number | null;
  brand_recommendation: number | null;
  csat: number | null;
  nps: number | null;
};

type JourneyHierarchyLevel = "sector" | "subsector" | "category";

type JourneyTableMultiPayload = {
  rows?: TableRow[];
  selection_rows?: TableRow[];
  global_rows?: TableRow[];
  summary_global?: Record<string, unknown>;
  summary_selection?: Record<string, unknown>;
  meta?: {
    cache_hit?: boolean;
    total_ms?: number;
    query_ms?: number;
    collect_ms?: number;
    aggregate_ms?: number;
    studies_processed?: number;
    response_mode?: string;
  };
};


const BRANDS_MODE_STORAGE_KEY = "bbs_brands_mode";

const toNonEmptyString = (value: unknown): string | null => {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length ? trimmed : null;
};

const resolveHierarchyLevel = (
  sector: string | null,
  subsector: string | null
): JourneyHierarchyLevel => {
  if (!sector) return "sector";
  if (!subsector) return "subsector";
  return "category";
};

const hierarchyFieldByLevel: Record<JourneyHierarchyLevel, keyof Pick<TableRow, "sector" | "subsector" | "category">> =
  {
    sector: "sector",
    subsector: "subsector",
    category: "category",
  };

const hierarchyPluralByLevel: Record<JourneyHierarchyLevel, { es: string; en: string }> = {
  sector: { es: "sectores", en: "sectors" },
  subsector: { es: "subsectores", en: "subsectors" },
  category: { es: "categorías", en: "categories" },
};

const hierarchySingularByLevel: Record<JourneyHierarchyLevel, { es: string; en: string }> = {
  sector: { es: "sector", en: "sector" },
  subsector: { es: "subsector", en: "subsector" },
  category: { es: "categoría", en: "category" },
};

type LocalizedText = { es: string; en: string };
/** Mensaje de error: el `detail` del backend tal cual, o un texto propio en los dos idiomas. */
type StatusMessage = string | LocalizedText | null;

const SELECTION_BENCH_KEY = "__benchmark_selection__";
const GLOBAL_BENCH_KEY = "__benchmark_global__";

const toFlowEntity = (
  key: string,
  name: string,
  aggregate: {
    stageAggregates: JourneyModel["benchmarkStageAggregates"]["stageAggregates"];
    csat: { value: number | null };
    nps: { value: number | null };
  },
  index: number | null | undefined,
  base: number | null = null
): FlowEntity => ({
  key,
  name,
  values: FLOW_STAGES.map((stage) => {
    const value = aggregate.stageAggregates.find((item) => item.stage === stage)?.value;
    return typeof value === "number" && Number.isFinite(value) ? value : null;
  }),
  csat: toUnit(aggregate.csat.value),
  nps: toUnit(aggregate.nps.value),
  index: typeof index === "number" && Number.isFinite(index) ? index : null,
  base: typeof base === "number" && base > 0 ? base : null,
});

function UpdatingOverlay({ label }: { label: string }) {
  return (
    <div className="pointer-events-none absolute inset-0 z-20 flex items-start justify-end bg-papel/60 p-4">
      <span className="border border-borde bg-papel px-3 py-1.5 text-xs font-medium text-marca">{label}</span>
    </div>
  );
}

const resolveHierarchyFocusLabel = (
  level: JourneyHierarchyLevel,
  scope: { sector: string | null; subsector: string | null; category: string | null }
): string | null => {
  if (level === "category") return scope.category;
  if (level === "subsector") return scope.subsector;
  if (level === "sector") return scope.sector;
  return null;
};

const computeRowsSampleN = (
  rows: Array<{
    studyId?: string | null;
    study_id?: string | null;
    basePopulationN?: number | null;
    base_population_n?: number | null;
    base_n_population?: number | string | null;
    baseN?: number | null;
    base_n?: number | string | null;
    sample_n?: number | string | null;
  }>
): number => {
  const asPositiveNumber = (value: unknown): number | null => {
    if (typeof value === "number") return Number.isFinite(value) && value > 0 ? value : null;
    if (typeof value === "string") {
      const n = Number(value);
      return Number.isFinite(n) && n > 0 ? n : null;
    }
    return null;
  };

  const byStudy = new Map<string, number>();
  for (const row of rows) {
    const studyId = row.studyId ?? row.study_id ?? null;
    if (!studyId) continue;
    const sample =
      asPositiveNumber(row.basePopulationN) ??
      asPositiveNumber(row.base_population_n) ??
      asPositiveNumber(row.base_n_population) ??
      asPositiveNumber(row.baseN) ??
      asPositiveNumber(row.base_n) ??
      asPositiveNumber(row.sample_n);
    if (!sample) continue;
    const prev = byStudy.get(studyId) ?? 0;
    if (sample > prev) byStudy.set(studyId, sample);
  }
  return Array.from(byStudy.values()).reduce((sum, n) => sum + n, 0);
};

const computeModelSampleN = (model: JourneyModel): number => computeRowsSampleN(model.rows);

function aggregateJourneyRowsByLevel(rows: TableRow[], level: JourneyHierarchyLevel): TableRow[] {
  const levelField = hierarchyFieldByLevel[level];
  return rows.flatMap((row) => {
    const label = toNonEmptyString(row[levelField]);
    if (!label) return [];

    const sector = level === "sector" ? label : toNonEmptyString(row.sector);
    const subsector =
      level === "sector" ? null : level === "subsector" ? label : toNonEmptyString(row.subsector);
    const category = level === "category" ? label : null;

    return [
      {
        ...row,
        brand: label,
        sector,
        subsector,
        category,
      },
    ];
  });
}


const buildBenchmarkOnlyInsights = (
  selectionModel: JourneyModel,
  globalModel: JourneyModel,
  lang: Lang
): JourneyInsight[] => {
  const sn = (stage: string) => stageName(stage, lang);
  const totalStudies = new Set(selectionModel.rows.map((row) => row.studyId)).size;
  const selectionStageMap = new Map(
    selectionModel.benchmarkStageAggregates.stageAggregates.map((stage) => [stage.stage, stage])
  );
  const globalStageMap = new Map(
    globalModel.benchmarkStageAggregates.stageAggregates.map((stage) => [stage.stage, stage])
  );
  const globalLinkMap = new Map(
    globalModel.benchmarkStageAggregates.links.map((link) => [`${link.fromStage}->${link.toStage}`, link])
  );

  let biggestDrop = selectionModel.benchmarkStageAggregates.links[0] ?? null;
  for (const link of selectionModel.benchmarkStageAggregates.links) {
    if (
      typeof link.dropAbs === "number" &&
      (!biggestDrop || (typeof biggestDrop.dropAbs === "number" ? link.dropAbs > biggestDrop.dropAbs : true))
    ) {
      biggestDrop = link;
    }
  }

  let strongestStage: { stage: string; delta: number; studies: number } | null = null;
  let weakestStage: { stage: string; delta: number; studies: number } | null = null;
  for (const stage of selectionModel.benchmarkStageAggregates.stageAggregates) {
    const global = globalStageMap.get(stage.stage);
    if (typeof stage.value !== "number" || typeof global?.value !== "number") continue;
    const delta = stage.value - global.value;
    if (!strongestStage || delta > strongestStage.delta) {
      strongestStage = { stage: stage.stage, delta, studies: stage.stageCoverageStudies };
    }
    if (!weakestStage || delta < weakestStage.delta) {
      weakestStage = { stage: stage.stage, delta, studies: stage.stageCoverageStudies };
    }
  }

  const csatSelection = selectionModel.benchmarkStageAggregates.csat.value;
  const csatGlobal = globalModel.benchmarkStageAggregates.csat.value;
  const npsSelection = selectionModel.benchmarkStageAggregates.nps.value;
  const npsGlobal = globalModel.benchmarkStageAggregates.nps.value;

  const biggestDropBench =
    biggestDrop && globalLinkMap.get(`${biggestDrop.fromStage}->${biggestDrop.toStage}`)?.dropAbs;

  return [
    {
      id: "drop-benchmark-selection-vs-global",
      title: pick(lang, "Salida entre etapas", "Drop-off between stages"),
      description: biggestDrop
        ? pick(
            lang,
            `De ${sn(biggestDrop.fromStage)} a ${sn(biggestDrop.toStage)} salen ${pts(biggestDrop.dropAbs)} de la base${
              typeof biggestDropBench === "number" ? `; en el benchmark global salen ${pts(biggestDropBench)}` : ""
            }.`,
            `From ${sn(biggestDrop.fromStage)} to ${sn(biggestDrop.toStage)}, ${pts(biggestDrop.dropAbs)} of the base drops off${
              typeof biggestDropBench === "number" ? `; in the global benchmark, ${pts(biggestDropBench)} drops off` : ""
            }.`
          )
        : pick(
            lang,
            "No hay información suficiente para calcular salidas entre etapas.",
            "Not enough information to calculate drop-offs between stages."
          ),
      severity: "warning",
      relatedLink: biggestDrop ? { fromStage: biggestDrop.fromStage, toStage: biggestDrop.toStage } : undefined,
      coverage: {
        level:
          totalStudies > 0 && biggestDrop
            ? biggestDrop.linkCoverageStudies / totalStudies >= 0.75
              ? "high"
              : biggestDrop.linkCoverageStudies / totalStudies >= 0.45
                ? "med"
                : "low"
            : "low",
        studies: biggestDrop?.linkCoverageStudies ?? 0,
        totalStudies,
      },
      stats: {
        drop: biggestDrop?.dropAbs ?? null,
        benchmarkDrop: biggestDropBench ?? null,
      },
      score: Math.abs(biggestDrop?.dropAbs ?? 0),
    },
    {
      id: "stage-strength-benchmark-selection-vs-global",
      title: pick(lang, "Fortaleza frente al benchmark", "Strength vs. benchmark"),
      description: strongestStage
        ? pick(
            lang,
            `${sn(strongestStage.stage)} está ${signedPts(strongestStage.delta)} frente al benchmark global.`,
            `${sn(strongestStage.stage)} is ${signedPts(strongestStage.delta)} vs. the global benchmark.`
          )
        : pick(
            lang,
            "No hay información suficiente para identificar una fortaleza.",
            "Not enough information to identify a strength."
          ),
      severity: "positive",
      relatedStage: strongestStage?.stage as JourneyInsight["relatedStage"],
      coverage: {
        level:
          totalStudies > 0 && strongestStage
            ? strongestStage.studies / totalStudies >= 0.75
              ? "high"
              : strongestStage.studies / totalStudies >= 0.45
                ? "med"
                : "low"
            : "low",
        studies: strongestStage?.studies ?? 0,
        totalStudies,
      },
      stats: {
        delta: strongestStage?.delta ?? null,
      },
      score: Math.abs(strongestStage?.delta ?? 0),
    },
    {
      id: "stage-opportunity-benchmark-selection-vs-global",
      title: pick(lang, "Oportunidad frente al benchmark", "Opportunity vs. benchmark"),
      description: weakestStage
        ? pick(
            lang,
            `${sn(weakestStage.stage)} está ${signedPts(weakestStage.delta)} frente al benchmark global.`,
            `${sn(weakestStage.stage)} is ${signedPts(weakestStage.delta)} vs. the global benchmark.`
          )
        : pick(
            lang,
            "No hay información suficiente para identificar una oportunidad.",
            "Not enough information to identify an opportunity."
          ),
      severity: "warning",
      relatedStage: weakestStage?.stage as JourneyInsight["relatedStage"],
      coverage: {
        level:
          totalStudies > 0 && weakestStage
            ? weakestStage.studies / totalStudies >= 0.75
              ? "high"
              : weakestStage.studies / totalStudies >= 0.45
                ? "med"
                : "low"
            : "low",
        studies: weakestStage?.studies ?? 0,
        totalStudies,
      },
      stats: {
        delta: weakestStage?.delta ?? null,
      },
      score: Math.abs(weakestStage?.delta ?? 0),
    },
    {
      id: "csat-benchmark-selection-vs-global",
      title: "CSAT",
      description:
        typeof csatSelection === "number" && typeof csatGlobal === "number"
          ? pick(
              lang,
              `CSAT de ${pctEs(csatSelection)}, ${signedPts(csatSelection - csatGlobal)} frente al benchmark global.`,
              `CSAT of ${pctEs(csatSelection)}, ${signedPts(csatSelection - csatGlobal)} vs. the global benchmark.`
            )
          : pick(lang, "CSAT no disponible para comparar.", "CSAT not available for comparison."),
      severity:
        typeof csatSelection === "number" && typeof csatGlobal === "number" && csatSelection - csatGlobal < 0
          ? "warning"
          : "positive",
      relatedStage: "Brand Satisfaction",
      coverage: {
        level: "med",
        studies: selectionStageMap.get("Brand Satisfaction")?.stageCoverageStudies ?? 0,
        totalStudies,
      },
      stats: {
        csat: csatSelection ?? null,
        benchmark: csatGlobal ?? null,
      },
      score: Math.abs((csatSelection ?? 0) - (csatGlobal ?? 0)),
    },
    {
      id: "nps-benchmark-selection-vs-global",
      title: "NPS",
      description:
        typeof npsSelection === "number" && typeof npsGlobal === "number"
          ? pick(
              lang,
              `NPS de ${pctEs(npsSelection)}, ${signedPts(npsSelection - npsGlobal)} frente al benchmark global.`,
              `NPS of ${pctEs(npsSelection)}, ${signedPts(npsSelection - npsGlobal)} vs. the global benchmark.`
            )
          : pick(lang, "NPS no disponible para comparar.", "NPS not available for comparison."),
      severity:
        typeof npsSelection === "number" && typeof npsGlobal === "number" && npsSelection - npsGlobal < 0
          ? "warning"
          : "positive",
      relatedStage: "Brand Recommendation",
      coverage: {
        level: "med",
        studies: selectionStageMap.get("Brand Recommendation")?.stageCoverageStudies ?? 0,
        totalStudies,
      },
      stats: {
        nps: npsSelection ?? null,
        benchmark: npsGlobal ?? null,
      },
      score: Math.abs((npsSelection ?? 0) - (npsGlobal ?? 0)),
    },
  ];
};

export default function JourneyPage() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { scope, setScope, dateOptions } = useScope();
  const { t, lang } = useLang();

  const advancedOpen = searchParams.get("scope_advanced") === "1";
  const [advancedSlot, setAdvancedSlot] = useState<HTMLElement | null>(null);
  const [includeAdAwareness, setIncludeAdAwareness] = useState(false);
  const [insightsState, setInsightsState] = useState<ReturnType<typeof generateJourneyInsights>>([]);
  const [isInsightsPending, startInsightsTransition] = useTransition();
  const [selectionRows, setSelectionRows] = useState<TableRow[]>([]);
  const [coreRows, setCoreRows] = useState<TableRow[]>([]);
  const [detailRows, setDetailRows] = useState<TableRow[] | null>(null);
  const [coreLoading, setCoreLoading] = useState(false);
  const [selectionLoading, setSelectionLoading] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [coreMessage, setCoreMessage] = useState<StatusMessage>(null);
  const [selectionMessage, setSelectionMessage] = useState<StatusMessage>(null);
  const [detailMessage, setDetailMessage] = useState<StatusMessage>(null);
  const [benchmarkMode, setBenchmarkMode] = useState<"selection" | "global">("selection");
  const [brandsEnabled, setBrandsEnabled] = useState(false);
  const [canToggleBrands, setCanToggleBrands] = useState(true);
  const coreReqSeqRef = useRef(0);
  const selectionReqSeqRef = useRef(0);
  const detailReqSeqRef = useRef(0);
  const coreAbortRef = useRef<AbortController | null>(null);
  const selectionAbortRef = useRef<AbortController | null>(null);
  const detailAbortRef = useRef<AbortController | null>(null);
  const coreFingerprintRef = useRef<string>("");
  const selectionFingerprintRef = useRef<string>("");
  const detailFingerprintRef = useRef<string>("");

  const activeSelectionRows = useMemo(() => {
    if (brandsEnabled && detailRows && detailRows.length) return detailRows;
    if (selectionRows.length) return selectionRows;
    return coreRows;
  }, [brandsEnabled, coreRows, detailRows, selectionRows]);
  const globalBenchmarkRows = coreRows;

  const availableBrands = useMemo(
    () => Array.from(new Set(activeSelectionRows.map((row) => row.brand).filter(Boolean))).sort(),
    [activeSelectionRows]
  );

  const selectedBrands = useMemo(() => {
    if (!scope.brands.length) return [];
    const set = new Set(availableBrands);
    return scope.brands.filter((brand) => set.has(brand));
  }, [availableBrands, scope.brands]);

  const scopeKey = useMemo(
    () =>
      JSON.stringify({
        studyIds: scope.studyIds,
        sector: scope.sector,
        subsector: scope.subsector,
        category: scope.category,
        years: scope.years,
        gender: scope.gender,
        nse: scope.nse,
        state: scope.state,
        ageMin: scope.ageMin,
        ageMax: scope.ageMax,
        timeGranularity: scope.timeGranularity,
      }),
    [
      scope.ageMax,
      scope.ageMin,
      scope.category,
      scope.years,
      scope.gender,
      scope.nse,
      scope.sector,
      scope.state,
      scope.studyIds,
      scope.subsector,
      scope.timeGranularity,
    ]
  );

  const modelFilters = useMemo(
    () => ({
      studyIds: scope.studyIds,
      sector: scope.sector,
      subsector: scope.subsector,
      category: scope.category,
      years: scope.years,
      gender: scope.gender,
      nse: scope.nse,
      state: scope.state,
      ageMin: scope.ageMin,
      ageMax: scope.ageMax,
    }),
    [scopeKey]
  );

  const fetchInputs = useMemo(() => {
    const payload = {
      study_ids: scope.studyIds,
      taxonomy_view: scope.taxonomyView,
      sector: scope.sector,
      subsector: scope.subsector,
      category: scope.category,
      years: scope.years.length ? scope.years : null,
      gender: scope.gender.length ? scope.gender : null,
      nse: scope.nse.length ? scope.nse : null,
      state: scope.state.length ? scope.state : null,
      age_min: scope.ageMin,
      age_max: scope.ageMax,
      date_grain: scope.timeGranularity,
    };
    const fingerprint = JSON.stringify(payload);
    return { payload, fingerprint };
  }, [scopeKey, scope.taxonomyView]);

  const globalFetchInputs = useMemo(() => {
    const payload = {
      study_ids: null,
      taxonomy_view: scope.taxonomyView,
      sector: null,
      subsector: null,
      category: null,
      years: null,
      gender: null,
      nse: null,
      state: null,
      age_min: null,
      age_max: null,
      date_grain: null,
    };
    const fingerprint = JSON.stringify(payload);
    return { payload, fingerprint };
  }, [scope.taxonomyView]);

  useEffect(() => {
    let active = true;
    fetch("/api/auth/me", { cache: "no-store" })
      .then((response) => response.json())
      .then((data: { can_toggle_brands?: boolean }) => {
        if (!active) return;
        setCanToggleBrands(data?.can_toggle_brands !== false);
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
    if (!canToggleBrands && brandsEnabled) {
      setJourneyBrandsEnabledAndQuery(false);
    }
  }, [canToggleBrands, brandsEnabled]);

  useEffect(() => {
    const includeAd = searchParams.get("include_ad_awareness");
    setIncludeAdAwareness(includeAd === "1");
    const sharedBrandsMode = searchParams.get("brands_mode");
    if (sharedBrandsMode === "enable") {
      setBrandsEnabled(true);
    } else if (sharedBrandsMode === "disable") {
      setBrandsEnabled(false);
    } else {
      const legacyEnabled = searchParams.get("journey_brands") === "1";
      if (legacyEnabled) {
        setBrandsEnabled(true);
      } else if (typeof window !== "undefined") {
        const stored = window.localStorage.getItem(BRANDS_MODE_STORAGE_KEY);
        setBrandsEnabled(stored === "enable");
      } else {
        setBrandsEnabled(false);
      }
    }
  }, [searchParams]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const hasShared = searchParams.has("brands_mode");
    const hasLegacy = searchParams.has("journey_brands") || searchParams.has("network_brands");
    if (hasShared || hasLegacy) return;
    const stored = window.localStorage.getItem(BRANDS_MODE_STORAGE_KEY);
    if (stored !== "enable" && stored !== "disable") return;
    const params = new URLSearchParams(searchParams.toString());
    params.set("brands_mode", stored);
    if (stored === "enable") {
      params.set("journey_brands", "1");
      params.set("network_brands", "enable");
    } else {
      params.delete("journey_brands");
      params.set("network_brands", "disable");
    }
    router.replace(`${pathname}${params.toString() ? `?${params.toString()}` : ""}`, { scroll: false });
  }, [pathname, router, searchParams]);

  useEffect(() => {
    if (brandsEnabled) return;
    if (!scope.brands.length) return;
    setScope({ brands: [] });
  }, [brandsEnabled, scope.brands.length, setScope]);

  useEffect(() => {
    if (typeof document === "undefined") return;
    if (!advancedOpen) {
      setAdvancedSlot(null);
      return;
    }
    const syncSlot = () => setAdvancedSlot(document.getElementById("journey-advanced-controls-slot"));
    syncSlot();
    const frame = window.requestAnimationFrame(syncSlot);
    return () => window.cancelAnimationFrame(frame);
  }, [advancedOpen]);

  const setIncludeAdAwarenessAndQuery = (nextIncludeAdAwareness: boolean) => {
    setIncludeAdAwareness(nextIncludeAdAwareness);
    const params = new URLSearchParams(searchParams.toString());
    if (nextIncludeAdAwareness) params.set("include_ad_awareness", "1");
    else params.delete("include_ad_awareness");
    router.replace(`${pathname}${params.toString() ? `?${params.toString()}` : ""}`, { scroll: false });
  };

  const setJourneyBrandsEnabledAndQuery = (nextEnabled: boolean) => {
    setBrandsEnabled(nextEnabled);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(BRANDS_MODE_STORAGE_KEY, nextEnabled ? "enable" : "disable");
    }
    if (!nextEnabled && scope.brands.length) {
      setScope({ brands: [] });
    }
    const params = new URLSearchParams(searchParams.toString());
    params.set("brands_mode", nextEnabled ? "enable" : "disable");
    if (nextEnabled) {
      params.set("journey_brands", "1");
      params.set("network_brands", "enable");
    } else {
      params.delete("journey_brands");
      params.set("network_brands", "disable");
    }
    router.replace(`${pathname}${params.toString() ? `?${params.toString()}` : ""}`, { scroll: false });
  };

  const selectionSourceRows = useMemo(
    () => (selectionRows.length ? selectionRows : coreRows),
    [selectionRows, coreRows]
  );
  const hierarchyLevel = useMemo<JourneyHierarchyLevel>(
    () => resolveHierarchyLevel(scope.sector, scope.subsector),
    [scope.sector, scope.subsector]
  );
  const hierarchyRows = useMemo(
    () => aggregateJourneyRowsByLevel(selectionSourceRows, hierarchyLevel),
    [selectionSourceRows, hierarchyLevel]
  );

  const selectionJourneyModel = useMemo(() => {
    const t0 = performance.now();
    const model = buildJourneyModel(selectionSourceRows, modelFilters,
      { includeAdAwareness, benchmarkScope: "category" }
    );
    if (process.env.NODE_ENV !== "production") {
      const t1 = performance.now();
      console.debug("[JourneyPerf] model_ms", Number((t1 - t0).toFixed(2)));
    }
    return model;
  }, [selectionSourceRows, includeAdAwareness, modelFilters]);

  const globalBenchmarkJourneyModel = useMemo(() => {
    const t0 = performance.now();
    const model = buildJourneyModel(selectionSourceRows, modelFilters, {
      includeAdAwareness,
      benchmarkScope: "category",
      benchmarkRows: globalBenchmarkRows,
    });
    if (process.env.NODE_ENV !== "production") {
      const t1 = performance.now();
      console.debug("[JourneyPerf] global_model_ms", Number((t1 - t0).toFixed(2)));
    }
    return model;
  }, [selectionSourceRows, globalBenchmarkRows, includeAdAwareness, modelFilters]);

  const hierarchyJourneyModel = useMemo(
    () =>
      buildJourneyModel(hierarchyRows, modelFilters, {
        includeAdAwareness,
        benchmarkScope: "category",
      }),
    [hierarchyRows, includeAdAwareness, modelFilters]
  );

  const selectionBenchName = t("Benchmark de la selección", "Selection benchmark");
  const globalBenchName = t("Benchmark global", "Global benchmark");
  const benchmarkLabel = benchmarkMode === "global" ? globalBenchName : selectionBenchName;
  const journeyModel = benchmarkMode === "global" ? globalBenchmarkJourneyModel : selectionJourneyModel;
  const nonBrandJourneyModel = hierarchyJourneyModel;
  const nonBrandEntityNamesByJourneyIndex = useMemo(() => {
    return nonBrandJourneyModel.brandStageAggregates
      .slice()
      .sort((a, b) => {
        const aIndex = nonBrandJourneyModel.journeyIndexByBrand[a.key]?.value;
        const bIndex = nonBrandJourneyModel.journeyIndexByBrand[b.key]?.value;
        const ai = typeof aIndex === "number" ? aIndex : Number.NEGATIVE_INFINITY;
        const bi = typeof bIndex === "number" ? bIndex : Number.NEGATIVE_INFINITY;
        return bi - ai || (b.totalConversion ?? 0) - (a.totalConversion ?? 0) || a.brandName.localeCompare(b.brandName);
      })
      .map((item) => item.brandName);
  }, [nonBrandJourneyModel]);
  const nonBrandInsightEntityNames = useMemo(
    () => (hierarchyLevel === "sector" ? nonBrandEntityNamesByJourneyIndex.slice(0, 5) : nonBrandEntityNamesByJourneyIndex),
    [hierarchyLevel, nonBrandEntityNamesByJourneyIndex]
  );
  const hierarchyFocusLabel = useMemo(
    () => resolveHierarchyFocusLabel(hierarchyLevel, scope),
    [hierarchyLevel, scope]
  );

  // Gráfica 1 (rediseño naawa): foco + referencia + top 5 por Journey Index.
  const selectionBenchEntity = useMemo(
    () =>
      toFlowEntity(
        SELECTION_BENCH_KEY,
        selectionBenchName,
        selectionJourneyModel.benchmarkStageAggregates,
        selectionJourneyModel.benchmarkJourneyIndex.value,
        computeModelSampleN(selectionJourneyModel)
      ),
    [selectionBenchName, selectionJourneyModel]
  );
  const globalBenchEntity = useMemo(
    () =>
      toFlowEntity(
        GLOBAL_BENCH_KEY,
        globalBenchName,
        globalBenchmarkJourneyModel.benchmarkStageAggregates,
        globalBenchmarkJourneyModel.benchmarkJourneyIndex.value,
        computeModelSampleN(globalBenchmarkJourneyModel)
      ),
    [globalBenchName, globalBenchmarkJourneyModel]
  );
  const flowBenchEntity = benchmarkMode === "global" ? globalBenchEntity : selectionBenchEntity;

  const flowCandidates = useMemo<FlowEntity[]>(() => {
    const model = brandsEnabled ? journeyModel : nonBrandJourneyModel;
    const allowed = brandsEnabled && selectedBrands.length ? new Set(selectedBrands) : null;
    const { brandSampleByName } = journeySamples(model);
    return model.brandStageAggregates
      .filter((brand) => !allowed || allowed.has(brand.brandName))
      .map((brand) =>
        toFlowEntity(
          brand.key,
          brand.brandName,
          brand,
          model.journeyIndexByBrand[brand.key]?.value,
          brandSampleByName.get(brand.brandName) ?? null
        )
      )
      .sort(
        (a, b) =>
          (b.index ?? Number.NEGATIVE_INFINITY) - (a.index ?? Number.NEGATIVE_INFINITY) ||
          a.name.localeCompare(b.name)
      );
  }, [brandsEnabled, journeyModel, nonBrandJourneyModel, selectedBrands]);
  const flowTop = useMemo(() => flowCandidates.slice(0, 5), [flowCandidates]);

  // Modo foco: elige qué entidad se lee (y contra qué se compara) SIN cambiar la selección del alcance.
  // Funciona igual en sector, subsector, categoría y marca.
  const [flowFocusKey, setFlowFocusKey] = useState<string | null>(null);
  const [flowCompareKey, setFlowCompareKey] = useState<string | null>(null);
  // Al cambiar de nivel (o entre nivel y marcas) se vuelve al foco y la comparación por defecto.
  useEffect(() => {
    setFlowFocusKey(null);
    setFlowCompareKey(null);
  }, [brandsEnabled, hierarchyLevel, scope.sector, scope.subsector, scope.category]);
  const flowOptions = useMemo(
    () => [selectionBenchEntity, globalBenchEntity, ...flowCandidates],
    [flowCandidates, globalBenchEntity, selectionBenchEntity]
  );
  const flowFocus = useMemo<FlowEntity>(() => {
    const picked = flowFocusKey ? flowOptions.find((entity) => entity.key === flowFocusKey) : null;
    return picked ?? selectionBenchEntity;
  }, [flowFocusKey, flowOptions, selectionBenchEntity]);
  // Por defecto (decisión del usuario): Foco = benchmark de la selección y Comparar con = benchmark
  // global. Si el foco es el propio global, se compara contra el de la selección.
  const defaultReference = flowFocus.key === GLOBAL_BENCH_KEY ? selectionBenchEntity : globalBenchEntity;
  const focusIsBenchmark = flowFocus.key === SELECTION_BENCH_KEY || flowFocus.key === GLOBAL_BENCH_KEY;
  const pickedReference =
    flowCompareKey && flowCompareKey !== flowFocus.key
      ? flowOptions.find((entity) => entity.key === flowCompareKey) ?? null
      : null;
  const flowReference = pickedReference ?? defaultReference;
  const flowReferenceShort =
    flowReference?.key === GLOBAL_BENCH_KEY ? "global" : flowReference?.key === SELECTION_BENCH_KEY ? "bench" : flowReference?.name ?? "";
  const flowReferenceLong =
    flowReference?.key === GLOBAL_BENCH_KEY
      ? t("benchmark global", "global benchmark")
      : flowReference?.key === SELECTION_BENCH_KEY
        ? "benchmark"
        : flowReference?.name ?? "";
  const flowLevelPlural = brandsEnabled ? t("marcas", "brands") : hierarchyPluralByLevel[hierarchyLevel][lang];
  const focusEntityName = flowCandidates.some((entity) => entity.key === flowFocus.key) ? flowFocus.name : null;
  const compareEntityName =
    flowReference && flowCandidates.some((entity) => entity.key === flowReference.key) ? flowReference.name : null;

  const pickerOptions = useMemo(() => {
    const levelPluralLabel = hierarchyPluralByLevel[hierarchyLevel][lang];
    const nameCount = new Map<string, number>();
    for (const entity of flowCandidates) nameCount.set(entity.name, (nameCount.get(entity.name) ?? 0) + 1);
    return [
      { key: SELECTION_BENCH_KEY, name: selectionBenchEntity.name, group: "Benchmarks" },
      { key: GLOBAL_BENCH_KEY, name: globalBenchEntity.name, group: "Benchmarks" },
      ...flowCandidates.map((entity, i) => ({
        key: entity.key,
        name: entity.name,
        rank: i + 1,
        detail: entity.index == null ? "—" : String(Math.round(entity.index)),
        group: brandsEnabled
          ? pick(lang, "Marcas por Journey Index", "Brands by Journey Index")
          : `${levelPluralLabel[0].toUpperCase()}${levelPluralLabel.slice(1)} ${pick(lang, "por Journey Index", "by Journey Index")}`,
        duplicate: (nameCount.get(entity.name) ?? 0) > 1,
      })),
    ];
  }, [brandsEnabled, flowCandidates, globalBenchEntity.name, hierarchyLevel, lang, selectionBenchEntity.name]);

  const scopeYears = useMemo(() => {
    if (scope.years.length) return scope.years;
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
  const scopeDescription = [
    scope.category || scope.subsector || scope.sector || t("Todos los sectores", "All sectors"),
    scope.gender.length
      ? scope.gender.map((value) => genderLabel(value, lang)).join(", ")
      : t("todos los géneros", "all genders"),
    scope.nse.length ? `NSE ${scope.nse.join(", ")}` : t("todos los NSE", "all NSE levels"),
    yearsText,
  ]
    .filter(Boolean)
    .join(", ");
  const sourceBase = t(
    `Fuente: BBS, base consolidada de estudios${yearsText ? ` ${yearsText}` : ""}.`,
    `Source: BBS, consolidated study base${yearsText ? ` ${yearsText}` : ""}.`
  );
  const sourceText = `${sourceBase} ${t(
    "Paso crítico: la conversión con mayor desventaja frente al benchmark.",
    "Critical step: the conversion with the largest gap below the benchmark."
  )}`;
  const heatmapSourceText = `${sourceBase} ${t(
    "La escala de color se calcula por columna.",
    "The color scale is calculated by column."
  )}`;

  const journeyHeatmap = useMemo(() => {
    const t0 = performance.now();
    const heatmapModel = brandsEnabled ? journeyModel : nonBrandJourneyModel;
    const heatmapNames = brandsEnabled ? selectedBrands : nonBrandEntityNamesByJourneyIndex;
    const maxHeatmapRows = brandsEnabled ? Number.MAX_SAFE_INTEGER : Math.max(heatmapNames.length, 1);
    const matrix = buildJourneyHeatmap(
      heatmapModel,
      heatmapNames,
      maxHeatmapRows,
      {
        benchmarkMode,
        selectionBenchmark: {
          aggregate: selectionJourneyModel.benchmarkStageAggregates,
          journeyIndex: selectionJourneyModel.benchmarkJourneyIndex,
        },
        globalBenchmark: {
          aggregate: globalBenchmarkJourneyModel.benchmarkStageAggregates,
          journeyIndex: globalBenchmarkJourneyModel.benchmarkJourneyIndex,
        },
        selectionBenchmarkSampleN: computeModelSampleN(selectionJourneyModel),
        globalBenchmarkSampleN: computeRowsSampleN(globalBenchmarkRows),
        lang,
      }
    );
    if (process.env.NODE_ENV !== "production") {
      const t1 = performance.now();
      console.debug("[JourneyPerf] heatmap_ms", Number((t1 - t0).toFixed(2)));
    }
    return matrix;
  }, [
    benchmarkMode,
    brandsEnabled,
    globalBenchmarkJourneyModel,
    journeyModel,
    lang,
    nonBrandEntityNamesByJourneyIndex,
    nonBrandJourneyModel,
    selectedBrands,
    selectionJourneyModel,
  ]);

  const journeyInsights = insightsState;

  useEffect(() => {
    if (process.env.NODE_ENV === "production") return;
    try {
      runJourneyDataSanityChecks();
    } catch (error) {
      console.error(error);
    }
  }, []);

  useEffect(() => {
    startInsightsTransition(() => {
      if (brandsEnabled && detailLoading) {
        return;
      }
      // Foco en un benchmark (el predeterminado): los hallazgos leen la selección frente al global.
      if (focusIsBenchmark) {
        setInsightsState(buildBenchmarkOnlyInsights(selectionJourneyModel, globalBenchmarkJourneyModel, lang));
        return;
      }
      if (!brandsEnabled) {
        const selectedForInsights =
          focusEntityName ??
          (hierarchyFocusLabel && nonBrandJourneyModel.brandStageAggregates.some((item) => item.brandName === hierarchyFocusLabel)
            ? hierarchyFocusLabel
            : nonBrandInsightEntityNames[0] ?? null);
        const insightEntities = selectedForInsights
          ? [selectedForInsights, ...nonBrandInsightEntityNames.filter((name) => name !== selectedForInsights)]
          : nonBrandInsightEntityNames;
        const hierarchyInsights = generateJourneyInsights(
          nonBrandJourneyModel,
          insightEntities.slice(0, Math.max(3, Math.min(5, insightEntities.length))),
          hierarchyLevel,
          {
            maxItems: 50,
            focusBrandName: selectedForInsights,
            compareBrandName: compareEntityName,
            lang,
          }
        );
        if (hierarchyInsights.length) {
          setInsightsState(hierarchyInsights);
        } else {
          setInsightsState(buildBenchmarkOnlyInsights(selectionJourneyModel, globalBenchmarkJourneyModel, lang));
        }
        return;
      }

      const selectedForInsights =
        focusEntityName ?? selectedBrands[0] ?? journeyModel.brandStageAggregates[0]?.brandName ?? null;
      const insightBrands = selectedForInsights ? [selectedForInsights] : selectedBrands;
      setInsightsState(
        generateJourneyInsights(journeyModel, insightBrands, "category", {
          maxItems: 50,
          focusBrandName: selectedForInsights,
          compareBrandName: compareEntityName,
          lang,
        })
      );
    });
  }, [
    brandsEnabled,
    compareEntityName,
    detailLoading,
    focusEntityName,
    focusIsBenchmark,
    hierarchyFocusLabel,
    hierarchyLevel,
    globalBenchmarkJourneyModel,
    journeyModel,
    lang,
    nonBrandInsightEntityNames,
    nonBrandJourneyModel,
    selectedBrands,
    selectionJourneyModel,
    startInsightsTransition,
  ]);

  useEffect(() => {
    if (process.env.NODE_ENV === "production") return;
    if (!journeyModel.rows.length) return;
    const topBrands = journeyModel.brandStageAggregates
      .slice()
      .sort((a, b) => (b.totalConversion || 0) - (a.totalConversion || 0))
      .slice(0, 3)
      .map((item) => ({
        brand: item.brandName,
        conversion: item.totalConversion,
        csat: item.csat.value,
        csatType: item.csat.meta.metricType,
        nps: item.nps.value,
        npsType: item.nps.meta.metricType,
      }));
    console.debug("[JourneyModel] coverage and derived metrics", {
      rows: journeyModel.rows.length,
      stagesOrdered: journeyModel.stagesOrdered,
      coverageByStage: journeyModel.metadata.coverage.byStage,
      coverageByLink: journeyModel.metadata.coverage.byLink,
      warnings: journeyModel.metadata.warnings,
      topBrands,
    });
  }, [journeyModel]);

  useEffect(() => {
    const seq = coreReqSeqRef.current + 1;
    coreReqSeqRef.current = seq;
    coreFingerprintRef.current = globalFetchInputs.fingerprint;
    coreAbortRef.current?.abort();
    const abortController = new AbortController();
    coreAbortRef.current = abortController;
    const startedAt = performance.now();

    setCoreLoading(true);
    setCoreMessage(null);

    postJourneyTableMultiDetailed(globalFetchInputs.payload, "all", "brand_awareness", "desc", {
      responseMode: "benchmark_global",
      signal: abortController.signal,
    })
      .then((result) => {
        if (
          abortController.signal.aborted ||
          seq !== coreReqSeqRef.current ||
          coreFingerprintRef.current !== globalFetchInputs.fingerprint
        )
          return;
        if (!result.ok) {
          const message: StatusMessage =
            serverMessagePair(
              result.data && typeof result.data === "object" && "detail" in result.data ? result.data.detail : result.error,
              { es: "No se pudo cargar el benchmark global.", en: "Unable to load global benchmark." }
            );
          setCoreMessage(message);
          return;
        }
        const payload = (result.data || {}) as JourneyTableMultiPayload;
        const globalRows = Array.isArray(payload.global_rows)
          ? payload.global_rows
          : Array.isArray(payload.rows)
            ? payload.rows
            : [];
        setCoreRows(globalRows);
        if (process.env.NODE_ENV !== "production") {
          console.debug("[JourneyPerf] fetchGlobalMs", Number((performance.now() - startedAt).toFixed(2)), {
            requestSeq: seq,
            cacheHit: payload.meta?.cache_hit ?? false,
            rows: globalRows.length,
            collectMs: payload.meta?.collect_ms ?? null,
            aggregateMs: payload.meta?.aggregate_ms ?? null,
          });
        }
      })
      .catch((error) => {
        if (
          abortController.signal.aborted ||
          seq !== coreReqSeqRef.current ||
          coreFingerprintRef.current !== globalFetchInputs.fingerprint
        )
          return;
        setCoreMessage(serverMessagePair(error instanceof Error ? error.message : null, { es: "No se pudo cargar el benchmark global.", en: "Unable to load global benchmark." }));
      })
      .finally(() => {
        if (
          abortController.signal.aborted ||
          seq !== coreReqSeqRef.current ||
          coreFingerprintRef.current !== globalFetchInputs.fingerprint
        )
          return;
        setCoreLoading(false);
      });

    return () => {
      abortController.abort();
    };
  }, [globalFetchInputs]);

  useEffect(() => {
    if (brandsEnabled) {
      setSelectionLoading(false);
      setSelectionMessage(null);
      return;
    }
    const seq = selectionReqSeqRef.current + 1;
    selectionReqSeqRef.current = seq;
    selectionFingerprintRef.current = fetchInputs.fingerprint;
    selectionAbortRef.current?.abort();
    const abortController = new AbortController();
    selectionAbortRef.current = abortController;
    const startedAt = performance.now();

    setSelectionLoading(true);
    setSelectionMessage(null);

    postJourneyTableMultiDetailed(fetchInputs.payload, "all", "brand_awareness", "desc", {
      responseMode: "benchmark_selection",
      signal: abortController.signal,
    })
      .then((result) => {
        if (
          abortController.signal.aborted ||
          seq !== selectionReqSeqRef.current ||
          selectionFingerprintRef.current !== fetchInputs.fingerprint
        )
          return;
        if (!result.ok) {
          const message: StatusMessage =
            serverMessagePair(
              result.data && typeof result.data === "object" && "detail" in result.data ? result.data.detail : result.error,
              { es: "No se pudo cargar el benchmark de la selección.", en: "Unable to load selection benchmark." }
            );
          setSelectionMessage(message);
          return;
        }
        const payload = (result.data || {}) as JourneyTableMultiPayload;
        const rows = Array.isArray(payload.rows) ? payload.rows : [];
        setSelectionRows(rows);
        if (process.env.NODE_ENV !== "production") {
          console.debug("[JourneyPerf] fetchSelectionMs", Number((performance.now() - startedAt).toFixed(2)), {
            requestSeq: seq,
            cacheHit: payload.meta?.cache_hit ?? false,
            rows: rows.length,
            collectMs: payload.meta?.collect_ms ?? null,
            aggregateMs: payload.meta?.aggregate_ms ?? null,
          });
        }
      })
      .catch((error) => {
        if (
          abortController.signal.aborted ||
          seq !== selectionReqSeqRef.current ||
          selectionFingerprintRef.current !== fetchInputs.fingerprint
        )
          return;
        setSelectionMessage(serverMessagePair(error instanceof Error ? error.message : null, { es: "No se pudo cargar el benchmark de la selección.", en: "Unable to load selection benchmark." }));
      })
      .finally(() => {
        if (
          abortController.signal.aborted ||
          seq !== selectionReqSeqRef.current ||
          selectionFingerprintRef.current !== fetchInputs.fingerprint
        )
          return;
        setSelectionLoading(false);
      });

    return () => {
      abortController.abort();
    };
  }, [brandsEnabled, fetchInputs]);

  useEffect(() => {
    if (!brandsEnabled) {
      setDetailRows(null);
      setDetailLoading(false);
      setDetailMessage(null);
      return;
    }
    const seq = detailReqSeqRef.current + 1;
    detailReqSeqRef.current = seq;
    detailFingerprintRef.current = fetchInputs.fingerprint;
    detailAbortRef.current?.abort();
    const abortController = new AbortController();
    detailAbortRef.current = abortController;
    const startedAt = performance.now();

    setDetailLoading(true);
    setDetailMessage(null);

    postJourneyTableMultiDetailed(fetchInputs.payload, "all", "brand_awareness", "desc", {
      responseMode: "full",
      signal: abortController.signal,
    })
      .then((result) => {
        if (
          abortController.signal.aborted ||
          seq !== detailReqSeqRef.current ||
          detailFingerprintRef.current !== fetchInputs.fingerprint
        )
          return;
        if (!result.ok) {
          const message: StatusMessage =
            serverMessagePair(
              result.data && typeof result.data === "object" && "detail" in result.data ? result.data.detail : result.error,
              { es: "No se pudo cargar el detalle por marca.", en: "Unable to load brand detail." }
            );
          setDetailMessage(message);
          return;
        }
        const payload = (result.data || {}) as JourneyTableMultiPayload;
        const rows = Array.isArray(payload.rows) ? payload.rows : [];
        setDetailRows(rows);
        setSelectionRows(rows);
        if (process.env.NODE_ENV !== "production") {
          console.debug("[JourneyPerf] fetchDetailMs", Number((performance.now() - startedAt).toFixed(2)), {
            requestSeq: seq,
            cacheHit: payload.meta?.cache_hit ?? false,
            rows: rows.length,
            collectMs: payload.meta?.collect_ms ?? null,
            aggregateMs: payload.meta?.aggregate_ms ?? null,
          });
        }
      })
      .catch((error) => {
        if (
          abortController.signal.aborted ||
          seq !== detailReqSeqRef.current ||
          detailFingerprintRef.current !== fetchInputs.fingerprint
        )
          return;
        setDetailMessage(serverMessagePair(error instanceof Error ? error.message : null, { es: "No se pudo cargar el detalle por marca.", en: "Unable to load brand detail." }));
      })
      .finally(() => {
        if (
          abortController.signal.aborted ||
          seq !== detailReqSeqRef.current ||
          detailFingerprintRef.current !== fetchInputs.fingerprint
        )
          return;
        setDetailLoading(false);
      });

    return () => {
      abortController.abort();
    };
  }, [brandsEnabled, fetchInputs]);

  const segmentClass = (active: boolean) =>
    `min-h-[36px] px-3 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
      active ? "bg-marca text-white" : "bg-white text-tinta hover:bg-niebla"
    }`;

  const advancedControlsContent =
    advancedOpen && advancedSlot ? (
      <div className="max-h-[68vh] overflow-auto">
        <div>
          <div className="grid gap-3 border border-filete bg-white p-3 sm:grid-cols-3">
            <div className="flex flex-col gap-2">
              <span className="etiqueta">{t("Etapas del embudo", "Funnel stages")}</span>
              <div role="group" aria-label="Ad Awareness" className="flex w-fit divide-x divide-filete border border-borde">
                {([false, true] as const).map((value) => (
                  <button
                    key={value ? "on" : "off"}
                    type="button"
                    aria-pressed={includeAdAwareness === value}
                    className={segmentClass(includeAdAwareness === value)}
                    onClick={() => setIncludeAdAwarenessAndQuery(value)}
                  >
                    {value ? t("Con Ad Awareness", "With Ad Awareness") : t("Sin Ad Awareness", "Without Ad Awareness")}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex flex-col gap-2">
              <span className="etiqueta">Benchmark</span>
              <div role="group" aria-label="Benchmark" className="flex w-fit divide-x divide-filete border border-borde">
                {(["selection", "global"] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={benchmarkMode === mode}
                    onClick={() => setBenchmarkMode(mode)}
                    className={segmentClass(benchmarkMode === mode)}
                  >
                    {mode === "selection" ? t("De la selección", "Selection") : "Global"}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex flex-col gap-2">
              <span className="etiqueta">{t("Marcas", "Brands")}</span>
              <div role="group" aria-label={t("Marcas", "Brands")} className="flex w-fit divide-x divide-filete border border-borde">
                {([false, true] as const).map((mode) => (
                  <button
                    key={mode ? "enabled" : "disabled"}
                    type="button"
                    aria-pressed={brandsEnabled === mode}
                    onClick={() => setJourneyBrandsEnabledAndQuery(mode)}
                    disabled={mode && !canToggleBrands}
                    className={segmentClass(brandsEnabled === mode)}
                  >
                    {mode ? t("Por marca", "By brand") : t("Por nivel", "By level")}
                  </button>
                ))}
              </div>
              {!canToggleBrands && <p className="font-serif text-xs text-gris">{t("Sin permiso para ver marcas.", "No permission to view brands.")}</p>}
            </div>
          </div>
        </div>
      </div>
    ) : null;

  const isCoreUpdating = coreLoading;
  const isSelectionUpdating = selectionLoading;
  const isBrandUpdating = brandsEnabled && detailLoading;
  const isBenchmarkUpdating = isCoreUpdating || isSelectionUpdating;
  const isFlowUpdating = brandsEnabled ? isBrandUpdating || isBenchmarkUpdating : isBenchmarkUpdating;
  const isHeatmapUpdating = brandsEnabled ? isBrandUpdating : isBenchmarkUpdating;
  const statusMessageRaw =
    coreMessage ||
    selectionMessage ||
    (brandsEnabled ? detailMessage : null) ||
    null;
  const statusMessage =
    statusMessageRaw == null ? null : typeof statusMessageRaw === "string" ? statusMessageRaw : statusMessageRaw[lang];
  return (
    <main className="flex flex-col gap-12">
      {advancedControlsContent && advancedSlot ? createPortal(advancedControlsContent, advancedSlot) : null}

      <div className="flex flex-wrap items-end justify-between gap-6">
        <div className="flex min-w-0 flex-[1_1_640px] flex-col gap-3.5">
          <h1 className="m-0 text-[40px] font-semibold leading-[1.1] tracking-[-0.02em]">Journey</h1>
          <p className="m-0 max-w-[760px] font-serif text-[17px] leading-relaxed text-prosa">
            {t(
              "Embudo de marca del foco frente a la comparación elegida.",
              "Brand funnel for the focus vs. the chosen comparison."
            )}{" "}
            {scopeDescription}.
          </p>
        </div>
        <div className="flex flex-wrap items-stretch gap-2">
          <FocusPicker
            label={t("Foco", "Focus")}
            value={flowFocus.key}
            options={pickerOptions}
            onChange={(key) => {
              setFlowFocusKey(key);
              if (key === flowCompareKey) setFlowCompareKey(null);
            }}
            onReset={flowFocusKey ? () => setFlowFocusKey(null) : undefined}
            emphasis
          />
          <FocusPicker
            label={t("Comparar con", "Compare with")}
            value={flowReference?.key ?? null}
            emptyLabel={t("Sin referencia", "No reference")}
            options={pickerOptions.filter((option) => option.key !== flowFocus.key)}
            onChange={setFlowCompareKey}
            onReset={flowCompareKey ? () => setFlowCompareKey(null) : undefined}
          />
        </div>
      </div>

      {statusMessage && (
        <section className="border border-terracota/40 bg-white p-5">
          <p className="font-serif text-sm text-terracota">
            {statusMessage}{" "}
            {t(
              "Revisa Datos > Validación > Journey para ver las tablas de origen.",
              "Check Data > Validation > Journey to see the source tables."
            )}
          </p>
        </section>
      )}

      <FocusKpis focus={flowFocus} reference={flowReference} referenceLabel={flowReferenceShort} />

      <section className="relative">
        <JourneyFlow
          focus={flowFocus}
          reference={flowReference}
          referenceLabel={flowReferenceLong}
          benchmark={flowBenchEntity}
          topReference={flowReference ?? selectionBenchEntity}
          top={flowTop}
          levelLabelPlural={flowLevelPlural}
          levelLabelSingular={brandsEnabled ? t("marca", "brand") : hierarchySingularByLevel[hierarchyLevel][lang]}
          onSelect={setFlowFocusKey}
          insightsHref="#hallazgos"
          insightsCount={journeyInsights.length}
          source={sourceText}
        />
        {isFlowUpdating && (
          <UpdatingOverlay
            label={
              isCoreUpdating
                ? t("Actualizando benchmark global…", "Updating global benchmark…")
                : isBrandUpdating
                  ? t("Actualizando marcas…", "Updating brands…")
                  : t("Actualizando selección…", "Updating selection…")
            }
          />
        )}
      </section>

      <div id="hallazgos" className="scroll-mt-48">
        <JourneyInsights
          insights={journeyInsights}
          focusLabel={
            focusIsBenchmark
              ? t(`${selectionBenchEntity.name} frente al global`, `${selectionBenchEntity.name} vs. global`)
              : flowFocus.name
          }
        />
        {isInsightsPending && <p className="mt-2 font-serif text-xs text-gris">{t("Actualizando hallazgos…", "Updating findings…")}</p>}
      </div>

      <section className="relative">
        <JourneyHeatmapTable
          matrix={journeyHeatmap}
          benchmarkLabel={benchmarkLabel}
          entityLabel={brandsEnabled ? t("marca", "brand") : hierarchySingularByLevel[hierarchyLevel][lang]}
          focusedBrandName={flowFocus.name}
          source={heatmapSourceText}
        />
        {isHeatmapUpdating && (
          <UpdatingOverlay
            label={isBrandUpdating ? t("Actualizando marcas…", "Updating brands…") : t("Actualizando benchmarks…", "Updating benchmarks…")}
          />
        )}
      </section>
    </main>
  );
}
