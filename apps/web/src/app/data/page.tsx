"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";

import {
  ApiResult,
  applyQuestionMapSuggestionsDetailed,
  bulkUpdateQuestionMapDetailed,
  coverageRulesDetailed,
  getDemographicsConfigDetailed,
  getDemographicsGenderMapPreviewDetailed,
  getDemographicsDatePreview,
  getDemographicsPreviewDetailed,
  getDemographicsValueLabelsDetailed,
  getApiBaseUrl,
  getQuestionMapDetailed,
  getQuestionMapValuePreviewDetailed,
  getQuestionsDetailed,
  getJourneyStatusDetailed,
  getRulesDetailed,
  getStudyBasePreviewDetailed,
  getStudyConfigDetailed,
  getStudyRuleScopeDetailed,
  getStudyVariablesDetailed,
  getDataStudiesDetailed,
  getStudyClassificationDetailed,
  getTaxonomyDetailed,
  getMarketTaxonomyDetailed,
  pingHealthDetailed,
  rebuildBaseDetailed,
  runRulesDetailed,
  ensureJourneyDetailed,
  saveDemographicsConfigDetailed,
  saveStudyConfigDetailed,
  saveStudyRuleScopeDetailed,
  saveStudyClassificationDetailed,
  saveRulesDetailed,
} from "../../lib/api";
import {
  DemographicsConfig,
  DemographicsGenderMapItem,
  DemographicsValueLabel,
  QuestionItem,
  QuestionMapRow,
  RuleCoverage,
  Study,
  StudyBasePreview,
  StudyClassification,
  StudyConfig,
  StudyRuleScope,
  StudyVariable,
  MarketTaxonomyItem,
  TaxonomyItem,
} from "../../lib/types";
import JourneyDataValidationTables from "../../features/journey/components/JourneyDataValidationTables";
import DataOpsPanel from "./components/DataOpsPanel";
import { pick, useLang, type Lang } from "../../lib/i18n";

type ActionState = "idle" | "loading" | "success" | "error";

type RulesPayload = {
  version: number;
  stage_rules: Array<Record<string, unknown>>;
  brand_extractors: Array<Record<string, unknown>>;
  ignore_rules: Array<Record<string, unknown>>;
  touchpoint_rules?: Array<Record<string, unknown>>;
  defaults?: Record<string, unknown>;
};

type StageRuleForm = {
  id: string;
  stage: string;
  question_text_regex: string;
  var_code_regex: string;
  priority: number;
};

type BrandExtractorForm = {
  id: string;
  applies_if_question_text_regex: string;
  mode: "end" | "start" | "between" | "regex";
  extract_regex: string;
  extract_group: number;
  between_left: string;
  between_right: string;
  normalize: boolean;
};

type IgnoreRuleForm = {
  id: string;
  question_text_regex: string;
  var_code_regex: string;
};

type TouchpointRuleForm = {
  id: string;
  touchpoint: string;
  question_regex: string;
  var_code_regex: string;
  priority: number;
};

type AuthzMe = {
  role: "owner" | "admin" | "analyst" | "viewer";
  permissions: string[];
  can_mutate: boolean;
};

type ConsiderationImputationStatus = {
  version?: string;
  total_rows?: number;
  imputed_rows?: number;
  imputed_pct?: number;
  levels?: Partial<Record<"category" | "subsector" | "sector" | "global" | "none", number>>;
  post_purchase_gt_consideration_pct?: number | null;
  warnings?: Array<Record<string, unknown>>;
};

const STAGES: Array<{ value: string; label: { es: string; en: string } }> = [
  { value: "awareness", label: { es: "Awareness", en: "Brand Awareness" } },
  { value: "ad_awareness", label: { es: "Ad Awareness", en: "Ad Awareness" } },
  { value: "consideration", label: { es: "Consideración", en: "Brand Consideration" } },
  { value: "purchase", label: { es: "Compra", en: "Brand Purchase" } },
  { value: "satisfaction", label: { es: "Satisfacción", en: "Brand Satisfaction" } },
  { value: "recommendation", label: { es: "Recomendación", en: "Brand Recommendation" } },
  { value: "touchpoints", label: { es: "Touchpoints", en: "Touchpoints" } },
  { value: "none", label: { es: "Ninguna", en: "None" } },
];

const STAGE_LABELS = Object.fromEntries(STAGES.map((stage) => [stage.value, stage.label]));

function stageLabel(value: string | null | undefined, lang: Lang) {
  if (!value) return "--";
  return STAGE_LABELS[value]?.[lang] || value;
}

function actionStateLabel(state: string, lang: Lang) {
  if (state === "idle") return pick(lang, "en espera", "idle");
  if (state === "loading") return pick(lang, "cargando", "loading");
  if (state === "success") return pick(lang, "listo", "success");
  if (state === "error") return pick(lang, "error", "error");
  return state;
}

function formatJson(result: ApiResult | null, lang: Lang) {
  if (!result) return pick(lang, "Aún no hay respuesta.", "No response yet.");
  return JSON.stringify(
    {
      ok: result.ok,
      status: result.status,
      url: result.url,
      data: result.data,
      error: result.error,
    },
    null,
    2
  );
}

function escapeRegex(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildBetweenRegex(left: string, right: string) {
  return `${left}(.+?)(?:${right})`;
}

function createRuleId(prefix: string, existing: Array<Record<string, unknown>>) {
  const next = existing.length + 1;
  return `${prefix}_${String(next).padStart(3, "0")}`;
}

function safeRegexMatch(pattern: string | null | undefined, text: string) {
  if (!pattern) return false;
  try {
    const regex = new RegExp(pattern, "iu");
    return regex.test(text);
  } catch {
    return false;
  }
}

function computeQuestionStatus(questions: QuestionItem[], rules: RulesPayload) {
  const ignoreRules = rules.ignore_rules || [];
  const stageRules = rules.stage_rules || [];

  return questions.map((item) => {
    const questionText = item.question_text || "";
    const combined = `${item.var_code} ${questionText}`.trim();

    const ignored = ignoreRules.some((rule) =>
      safeRegexMatch(rule.question_text_regex as string, questionText) ||
      safeRegexMatch(rule.var_code_regex as string, item.var_code)
    );

    if (ignored) {
      return {
        ...item,
        stage_mapped: false,
        brand_mapped: false,
        touchpoint_mapped: false,
        status: "ignored" as const,
      };
    }

    const matched = stageRules.some((rule) =>
      safeRegexMatch(rule.question_text_regex as string, questionText) ||
      safeRegexMatch(rule.var_code_regex as string, item.var_code) ||
      safeRegexMatch(rule.question_text_regex as string, combined)
    );

    return {
      ...item,
      stage_mapped: matched,
      brand_mapped: false,
      touchpoint_mapped: false,
      status: matched ? "mapped" : "unmapped",
    } as const;
  });
}

export default function RulesStudioPage() {
  const router = useRouter();
  const { t, lang } = useLang();
  const apiBaseUrl = getApiBaseUrl();
  const authEnabled = (process.env.NEXT_PUBLIC_BBS_AUTH_MODE || "off").toLowerCase() === "supabase";

  const [apiStatus, setApiStatus] = useState<"ok" | "error" | "idle">("idle");
  const [apiResult, setApiResult] = useState<ApiResult | null>(null);

  const [studies, setStudies] = useState<Study[]>([]);
  const [selectedStudyId, setSelectedStudyId] = useState<string>("");

  const [questions, setQuestions] = useState<QuestionItem[]>([]);
  const [questionsState, setQuestionsState] = useState<ActionState>("idle");

  const [questionMapRows, setQuestionMapRows] = useState<QuestionMapRow[]>([]);
  const [questionMapState, setQuestionMapState] = useState<ActionState>("idle");
  const [questionMapSearch, setQuestionMapSearch] = useState("");
  const [questionMapUnmappedOnly, setQuestionMapUnmappedOnly] = useState(false);
  const [questionMapSelection, setQuestionMapSelection] = useState<Set<string>>(new Set());
  const [questionMapBusy, setQuestionMapBusy] = useState(false);
  const [bulkStage, setBulkStage] = useState("");
  const [bulkBrand, setBulkBrand] = useState("");
  const [bulkTouchpoint, setBulkTouchpoint] = useState("");
  const [previewRow, setPreviewRow] = useState<QuestionMapRow | null>(null);
  const [previewItems, setPreviewItems] = useState<string>("");

  const [rulesState, setRulesState] = useState<ActionState>("idle");
  const [rulesPayload, setRulesPayload] = useState<RulesPayload | null>(null);
  const [rulesJson, setRulesJson] = useState<string>("");
  const [rulesError, setRulesError] = useState<string | null>(null);

  const [coverageState, setCoverageState] = useState<ActionState>("idle");
  const [publishState, setPublishState] = useState<ActionState>("idle");
  const [publishDetails, setPublishDetails] = useState<ApiResult | null>(null);
  const [publishStatus, setPublishStatus] = useState<{
    raw_ready: boolean;
    mapping_ready: boolean;
    curated_ready: boolean;
    consideration_imputation?: ConsiderationImputationStatus | null;
  } | null>(null);
  const [showPublishDetails, setShowPublishDetails] = useState(false);
  const [authz, setAuthz] = useState<AuthzMe | null>(null);

  const [coverageData, setCoverageData] = useState<RuleCoverage | null>(null);
  const [scopeState, setScopeState] = useState<ActionState>("idle");
  const [ruleScope, setRuleScope] = useState<StudyRuleScope | null>(null);
  const [scopeError, setScopeError] = useState<string | null>(null);

  const [taxonomyItems, setTaxonomyItems] = useState<TaxonomyItem[]>([]);
  const [marketTaxonomyItems, setMarketTaxonomyItems] = useState<MarketTaxonomyItem[]>([]);
  const [taxonomyState, setTaxonomyState] = useState<ActionState>("idle");
  const [classificationState, setClassificationState] = useState<ActionState>("idle");
  const [classification, setClassification] = useState<StudyClassification | null>(null);
  const [sector, setSector] = useState<string>("");
  const [subsector, setSubsector] = useState<string>("");
  const [category, setCategory] = useState<string>("");
  const [marketSector, setMarketSector] = useState<string>("");
  const [marketSubsector, setMarketSubsector] = useState<string>("");
  const [marketCategory, setMarketCategory] = useState<string>("");
  const [marketSource, setMarketSource] = useState<"rule" | "manual">("rule");
  const [classificationError, setClassificationError] = useState<string | null>(null);

  const [studyConfigState, setStudyConfigState] = useState<ActionState>("idle");
  const [studyConfig, setStudyConfig] = useState<StudyConfig | null>(null);
  const [studyVariablesState, setStudyVariablesState] = useState<ActionState>("idle");
  const [studyVariables, setStudyVariables] = useState<StudyVariable[]>([]);
  const [basePreviewState, setBasePreviewState] = useState<ActionState>("idle");
  const [basePreviewRows, setBasePreviewRows] = useState<StudyBasePreview[]>([]);
  const [baseError, setBaseError] = useState<string | null>(null);
  const [selectedRespondentVar, setSelectedRespondentVar] = useState<string>("__index__");
  const [selectedWeightVar, setSelectedWeightVar] = useState<string>("__default__");

  const [demographicsState, setDemographicsState] = useState<ActionState>("idle");
  const [demographicsConfig, setDemographicsConfig] = useState<DemographicsConfig | null>(null);
  const [demographicsError, setDemographicsError] = useState<string | null>(null);
  const [demographicsLabels, setDemographicsLabels] = useState<
    Record<string, DemographicsValueLabel[]>
  >({});
  const [genderMapPreviewItems, setGenderMapPreviewItems] = useState<DemographicsGenderMapItem[]>([]);
  const [genderMapPreviewState, setGenderMapPreviewState] = useState<ActionState>("idle");
  const [demographicsPreview, setDemographicsPreview] = useState<
    Record<
      string,
      {
        rows: string[];
        min?: number | null;
        max?: number | null;
        parsed?: Array<string | null>;
        rate?: number;
      }
    >
  >({});

  useEffect(() => {
    if (!authEnabled) {
      setAuthz({
        role: "owner",
        permissions: ["*"],
        can_mutate: true,
      });
      return;
    }
    let active = true;
    fetch("/api/auth/me", { cache: "no-store" })
      .then((response) => response.json())
      .then((data: AuthzMe) => {
        if (!active) return;
        setAuthz(data);
        if (data.role === "viewer") {
          router.replace("/journey");
        }
      })
      .catch(() => {
        if (!active) return;
        setAuthz({
          role: "viewer",
          permissions: [],
          can_mutate: false,
        });
        router.replace("/journey");
      });
    return () => {
      active = false;
    };
  }, [authEnabled, router]);

  const canMutate = authz?.can_mutate ?? !authEnabled;
  const [dateMode, setDateMode] = useState<"none" | "var" | "constant">("none");
  const [dateVar, setDateVar] = useState<string>("");
  const [dateConstant, setDateConstant] = useState<string>("");

  const [runState, setRunState] = useState<ActionState>("idle");
  const [runResult, setRunResult] = useState<ApiResult | null>(null);

  const [lastResponse, setLastResponse] = useState<ApiResult | null>(null);
  const [showDetails, setShowDetails] = useState(false);

  const [activeTab, setActiveTab] = useState<"questions" | "builder" | "mapper" | "advanced">("questions");

  const [searchText, setSearchText] = useState("");
  const [filterConoce, setFilterConoce] = useState(false);
  const [filterCompra, setFilterCompra] = useState(false);
  const [filterUnmapped, setFilterUnmapped] = useState(false);

  const [stageForm, setStageForm] = useState<StageRuleForm>({
    id: "",
    stage: "awareness",
    question_text_regex: "",
    var_code_regex: "",
    priority: 100,
  });

  const [brandForm, setBrandForm] = useState<BrandExtractorForm>({
    id: "",
    applies_if_question_text_regex: "",
    mode: "end",
    extract_regex: "\\?\\s*(.+)$",
    extract_group: 1,
    between_left: "\\-\\s*",
    between_right: "\\s+Anuncios\\s+en\\s+|\\s+Anuncios\\s+de\\s+|\\s+Ads\\s+on\\s+",
    normalize: true,
  });

  const [ignoreForm, setIgnoreForm] = useState<IgnoreRuleForm>({
    id: "",
    question_text_regex: "",
    var_code_regex: "",
  });
  const [touchpointForm, setTouchpointForm] = useState<TouchpointRuleForm>({
    id: "",
    touchpoint: "",
    question_regex: "",
    var_code_regex: "",
    priority: 100,
  });
  const [editingRule, setEditingRule] = useState<{ type: "stage" | "brand" | "ignore" | "touchpoint"; id: string } | null>(null);

  const questionStatuses = useMemo(() => {
    if (questions.some((item) => item.stage_mapped !== undefined || item.brand_mapped !== undefined)) {
      return questions.map((item) => ({
        ...item,
        status: item.stage_mapped ? "mapped" : "unmapped",
      })) as Array<QuestionItem & { status: "mapped" | "unmapped" | "ignored" }>;
    }
    if (!rulesPayload) return questions.map((item) => ({ ...item, status: "unmapped" as const }));
    return computeQuestionStatus(questions, rulesPayload);
  }, [questions, rulesPayload]);

  const filteredQuestions = useMemo(() => {
    return questionStatuses.filter((item) => {
      const questionText = item.question_text || "";
      const matchesSearch =
        !searchText ||
        item.var_code.toLowerCase().includes(searchText.toLowerCase()) ||
        questionText.toLowerCase().includes(searchText.toLowerCase());

      const matchesConoce = !filterConoce || questionText.toLowerCase().includes("conoce");
      const matchesCompra = !filterCompra || questionText.toLowerCase().includes("compra");
      const matchesUnmapped = !filterUnmapped || !item.stage_mapped;

      return matchesSearch && matchesConoce && matchesCompra && matchesUnmapped;
    });
  }, [questionStatuses, searchText, filterConoce, filterCompra, filterUnmapped]);

  const sectors = useMemo(() => {
    return Array.from(new Set(taxonomyItems.map((item) => item.sector))).sort();
  }, [taxonomyItems]);

  const subsectors = useMemo(() => {
    if (!sector) return [];
    return Array.from(
      new Set(taxonomyItems.filter((item) => item.sector === sector).map((item) => item.subsector))
    ).sort();
  }, [taxonomyItems, sector]);

  const categories = useMemo(() => {
    if (!sector || !subsector) return [];
    return Array.from(
      new Set(
        taxonomyItems
          .filter((item) => item.sector === sector && item.subsector === subsector)
          .map((item) => item.category)
      )
    ).sort();
  }, [taxonomyItems, sector, subsector]);

  const marketSectors = useMemo(() => {
    return Array.from(new Set(marketTaxonomyItems.map((item) => item.market_sector))).sort();
  }, [marketTaxonomyItems]);

  const marketSubsectors = useMemo(() => {
    if (!marketSector) return [];
    return Array.from(
      new Set(
        marketTaxonomyItems
          .filter((item) => item.market_sector === marketSector)
          .map((item) => item.market_subsector)
      )
    ).sort();
  }, [marketTaxonomyItems, marketSector]);

  const marketCategories = useMemo(() => {
    if (!marketSector || !marketSubsector) return [];
    return Array.from(
      new Set(
        marketTaxonomyItems
          .filter(
            (item) =>
              item.market_sector === marketSector &&
              item.market_subsector === marketSubsector
          )
          .map((item) => item.market_category)
      )
    ).sort();
  }, [marketTaxonomyItems, marketSector, marketSubsector]);

  useEffect(() => {
    const ping = async () => {
      const result = await pingHealthDetailed();
      setApiResult(result);
      setApiStatus(result.ok ? "ok" : "error");
    };

    ping();
  }, []);

  useEffect(() => {
    const loadStudies = async () => {
      const result = await getDataStudiesDetailed();
      if (result.ok && result.data) {
        const payload = result.data as { studies?: Study[] } | Study[];
        const items = Array.isArray(payload) ? payload : payload.studies || [];
        setStudies(items);
        setSelectedStudyId((prev) => {
          if (prev && items.some((item) => item.id === prev)) return prev;
          return items[0]?.id || "";
        });
      }
    };

    const handleRefreshStudies = () => {
      loadStudies();
    };

    loadStudies();
    window.addEventListener("bbs:data-studies-changed", handleRefreshStudies);
    return () => {
      window.removeEventListener("bbs:data-studies-changed", handleRefreshStudies);
    };
  }, []);

  useEffect(() => {
    const loadRules = async () => {
      setRulesState("loading");
      const result = await getRulesDetailed();
      setLastResponse(result);
      if (result.ok && result.data) {
        const payload = result.data as RulesPayload;
        payload.touchpoint_rules = payload.touchpoint_rules || [];
        setRulesPayload(payload);
        setRulesJson(JSON.stringify(payload, null, 2));
        setRulesState("success");
        setRulesError(null);
      } else {
        setRulesState("error");
      }
    };

    loadRules();
  }, []);

  useEffect(() => {
    const loadTaxonomy = async () => {
      setTaxonomyState("loading");
      const [standardResult, marketResult] = await Promise.all([
        getTaxonomyDetailed(),
        getMarketTaxonomyDetailed(),
      ]);
      setLastResponse(marketResult.ok ? marketResult : standardResult);
      if (
        standardResult.ok &&
        standardResult.data &&
        typeof standardResult.data === "object" &&
        marketResult.ok &&
        marketResult.data &&
        typeof marketResult.data === "object"
      ) {
        const standardData = standardResult.data as { items?: TaxonomyItem[] };
        const marketData = marketResult.data as { items?: MarketTaxonomyItem[] };
        setTaxonomyItems(Array.isArray(standardData.items) ? standardData.items : []);
        setMarketTaxonomyItems(Array.isArray(marketData.items) ? marketData.items : []);
        setTaxonomyState("success");
      } else {
        setTaxonomyState("error");
      }
    };

    loadTaxonomy();
  }, []);

  useEffect(() => {
    if (!selectedStudyId) return;

    const loadQuestions = async () => {
      setQuestionsState("loading");
      const result = await getQuestionsDetailed(selectedStudyId, true, 1000);
      setLastResponse(result);
      if (result.ok && result.data && typeof result.data === "object") {
        const data = result.data as { items?: QuestionItem[] };
        setQuestions(Array.isArray(data.items) ? data.items : []);
        setQuestionsState("success");
      } else {
        setQuestions([]);
        setQuestionsState("error");
      }
    };

    const loadCoverage = async () => {
      setCoverageState("loading");
      const result = await coverageRulesDetailed(selectedStudyId);
      setLastResponse(result);
      if (result.ok && result.data) {
        setCoverageData(result.data as RuleCoverage);
        setCoverageState("success");
      } else {
        setCoverageData(null);
        setCoverageState("error");
      }
    };

    loadQuestions();
    loadCoverage();
  }, [selectedStudyId]);

  useEffect(() => {
    if (!selectedStudyId) return;
    const loadQuestionMap = async () => {
      setQuestionMapState("loading");
      const result = await getQuestionMapDetailed(
        selectedStudyId,
        questionMapSearch || null,
        questionMapUnmappedOnly,
        500,
        0
      );
      setLastResponse(result);
      if (result.ok && result.data && typeof result.data === "object") {
        const data = result.data as { rows?: QuestionMapRow[] };
        setQuestionMapRows(Array.isArray(data.rows) ? data.rows : []);
        setQuestionMapState("success");
      } else {
        setQuestionMapRows([]);
        setQuestionMapState("error");
      }
    };

    loadQuestionMap();
  }, [selectedStudyId, questionMapSearch, questionMapUnmappedOnly]);

  useEffect(() => {
    if (!selectedStudyId) return;
    const loadClassification = async () => {
      setClassificationState("loading");
      const result = await getStudyClassificationDetailed(selectedStudyId);
      setLastResponse(result);
      if (result.ok && result.data) {
        const data = result.data as StudyClassification;
        setClassification(data);
        setSector(data.sector || "");
        setSubsector(data.subsector || "");
        setCategory(data.category || "");
        setMarketSector(data.market_sector || "");
        setMarketSubsector(data.market_subsector || "");
        setMarketCategory(data.market_category || "");
        setMarketSource(data.market_source === "manual" ? "manual" : "rule");
        setClassificationState("success");
        setClassificationError(null);
      } else {
        setClassificationState("error");
      }
    };

    loadClassification();
  }, [selectedStudyId]);

  useEffect(() => {
    if (!selectedStudyId) return;
    const loadBaseConfig = async () => {
      setStudyConfigState("loading");
      const result = await getStudyConfigDetailed(selectedStudyId);
      setLastResponse(result);
      if (result.ok && result.data) {
        const data = result.data as StudyConfig;
        setStudyConfig(data);
        setSelectedRespondentVar(
          data.respondent_id?.var_code ? String(data.respondent_id.var_code) : "__index__"
        );
        setSelectedWeightVar(
          data.weight?.var_code ? String(data.weight.var_code) : "__default__"
        );
        setStudyConfigState("success");
        setBaseError(null);
      } else {
        setStudyConfigState("error");
        setBaseError(result.error || t("No se pudo cargar la configuración del estudio.", "Unable to load study config."));
      }
    };

    const loadVariables = async () => {
      setStudyVariablesState("loading");
      const result = await getStudyVariablesDetailed(selectedStudyId);
      setLastResponse(result);
      if (result.ok && result.data && typeof result.data === "object") {
        const data = result.data as { variables?: StudyVariable[] };
        setStudyVariables(Array.isArray(data.variables) ? data.variables : []);
        setStudyVariablesState("success");
      } else {
        setStudyVariables([]);
        setStudyVariablesState("error");
      }
    };

    const loadBasePreview = async () => {
      setBasePreviewState("loading");
      const result = await getStudyBasePreviewDetailed(selectedStudyId, 5);
      setLastResponse(result);
      if (result.ok && result.data && typeof result.data === "object") {
        const data = result.data as { rows?: StudyBasePreview[] };
        setBasePreviewRows(Array.isArray(data.rows) ? data.rows : []);
        setBasePreviewState("success");
      } else {
        setBasePreviewRows([]);
        setBasePreviewState("error");
      }
    };

    loadBaseConfig();
    loadVariables();
    loadBasePreview();
  }, [selectedStudyId]);

  const loadGenderMapPreview = useCallback(async (varCode: string | null | undefined) => {
    if (!selectedStudyId || !varCode) {
      setGenderMapPreviewItems([]);
      setGenderMapPreviewState("idle");
      return;
    }
    setGenderMapPreviewState("loading");
    const preview = await getDemographicsGenderMapPreviewDetailed(selectedStudyId, varCode, 50);
    if (preview.ok && preview.data && typeof preview.data === "object") {
      const data = preview.data as { items?: DemographicsGenderMapItem[] };
      setGenderMapPreviewItems(Array.isArray(data.items) ? data.items : []);
      setGenderMapPreviewState("success");
    } else {
      setGenderMapPreviewItems([]);
      setGenderMapPreviewState("error");
    }
  }, [selectedStudyId]);

  useEffect(() => {
    if (!selectedStudyId) return;
    setDemographicsLabels({});
    setGenderMapPreviewItems([]);
    setGenderMapPreviewState("idle");
    setDemographicsPreview({});
    const loadDemographicsConfig = async () => {
      setDemographicsState("loading");
      const result = await getDemographicsConfigDetailed(selectedStudyId);
      setLastResponse(result);
      if (result.ok && result.data) {
        const config = result.data as DemographicsConfig;
        setDemographicsConfig(config);
        setDateMode(config.date?.mode || "none");
        setDateVar(config.date?.var_code || "");
        setDateConstant(config.date?.constant || "");
        setDemographicsState("success");
        setDemographicsError(null);
        await loadGenderMapPreview(config.gender_var);
      } else {
        setDemographicsConfig(null);
        setDemographicsState("error");
        setDemographicsError(result.error || t("No se pudo cargar la configuración demográfica.", "Failed to load demographics config."));
        setGenderMapPreviewItems([]);
        setGenderMapPreviewState("idle");
      }
    };

    loadDemographicsConfig();
  }, [selectedStudyId, loadGenderMapPreview]);

  useEffect(() => {
    if (!selectedStudyId || !rulesPayload) return;
    loadScope(selectedStudyId);
  }, [selectedStudyId, rulesPayload]);

  const handleUseAsPattern = (question: QuestionItem) => {
    const questionText = question.question_text || "";
    const escaped = escapeRegex(questionText).replace(/\s+/g, "\\s+");
    setStageForm((prev) => ({
      ...prev,
      question_text_regex: escaped,
    }));
    setActiveTab("builder");
  };

  const refreshQuestionMap = async () => {
    if (!selectedStudyId) return;
    const result = await getQuestionMapDetailed(
      selectedStudyId,
      questionMapSearch || null,
      questionMapUnmappedOnly,
      500,
      0
    );
    setLastResponse(result);
    if (result.ok && result.data && typeof result.data === "object") {
      const data = result.data as { rows?: QuestionMapRow[] };
      setQuestionMapRows(Array.isArray(data.rows) ? data.rows : []);
      setQuestionMapState("success");
    } else {
      setQuestionMapRows([]);
      setQuestionMapState("error");
    }
  };

  const handleSelectAllQuestionMap = (checked: boolean) => {
    if (!checked) {
      setQuestionMapSelection(new Set());
      return;
    }
    const next = new Set(questionMapRows.map((row) => row.var_code));
    setQuestionMapSelection(next);
  };

  const handleToggleQuestionMapRow = (varCode: string, checked: boolean) => {
    setQuestionMapSelection((prev) => {
      const next = new Set(prev);
      if (checked) {
        next.add(varCode);
      } else {
        next.delete(varCode);
      }
      return next;
    });
  };

  const handleBulkUpdate = async (mode: { stage?: string; brand?: string; touchpoint?: string }, patch: Record<string, unknown>) => {
    if (!selectedStudyId || questionMapSelection.size === 0 || questionMapBusy) return;
    setQuestionMapBusy(true);
    try {
      const payload = {
        var_codes: Array.from(questionMapSelection),
        patch,
        mode,
        updated_by: "admin-ui",
      };
      const result = await bulkUpdateQuestionMapDetailed(selectedStudyId, payload);
      setLastResponse(result);
      if (result.ok) {
        await refreshQuestionMap();
        setQuestionMapSelection(new Set());
      }
    } finally {
      setQuestionMapBusy(false);
    }
  };

  const handleApplySuggestions = async () => {
    if (!selectedStudyId || questionMapBusy) return;
    setQuestionMapBusy(true);
    try {
      const result = await applyQuestionMapSuggestionsDetailed(selectedStudyId, {
        targets: ["stage", "brand", "touchpoint"],
        only_empty: true,
      });
      setLastResponse(result);
      if (result.ok) {
        await refreshQuestionMap();
      }
    } finally {
      setQuestionMapBusy(false);
    }
  };

  const handlePreview = async (row: QuestionMapRow) => {
    setPreviewRow(row);
    if (!selectedStudyId) return;
    const result = await getQuestionMapValuePreviewDetailed(selectedStudyId, row.var_code, "labels", 12);
    if (result.ok && result.data && typeof result.data === "object") {
      const data = result.data as { kind?: string; items?: Array<Record<string, unknown> | string> };
      if (data.kind === "labels") {
        const lines = (data.items || []).map((item) => {
          if (typeof item === "string") return item;
          const entry = item as { code?: string; label?: string };
          return `${entry.code}: ${entry.label}`;
        });
        setPreviewItems(lines.join(", "));
      } else {
        setPreviewItems((data.items || []).map((item) => String(item)).join(", "));
      }
    } else {
      setPreviewItems("");
    }
  };

  const handleAddStageRule = () => {
    if (!rulesPayload) return;
    const next = { ...stageForm };
    if (!next.id) {
      next.id = createRuleId("stage", rulesPayload.stage_rules);
    }
    const stageRules = [...rulesPayload.stage_rules.filter((rule) => rule.id !== next.id), next];
    const updated = { ...rulesPayload, stage_rules: stageRules };
    setRulesPayload(updated);
    setRulesJson(JSON.stringify(updated, null, 2));
    setEditingRule(null);
  };

  const handleAddBrandExtractor = () => {
    if (!rulesPayload) return;
    const next = { ...brandForm } as Record<string, unknown>;
    if (!next.id) {
      next.id = createRuleId("brand_extractor", rulesPayload.brand_extractors);
    }
    if (brandForm.mode === "between") {
      next.between = {
        left: brandForm.between_left,
        right: brandForm.between_right,
        group: brandForm.extract_group,
      };
    } else {
      delete next["between"];
    }
    const extractors = [
      ...rulesPayload.brand_extractors.filter((rule) => rule.id !== next.id),
      next,
    ];
    const updated = { ...rulesPayload, brand_extractors: extractors };
    setRulesPayload(updated);
    setRulesJson(JSON.stringify(updated, null, 2));
    setEditingRule(null);
  };

  const handleAddIgnoreRule = () => {
    if (!rulesPayload) return;
    const next = { ...ignoreForm };
    if (!next.id) {
      next.id = createRuleId("ignore", rulesPayload.ignore_rules);
    }
    const ignores = [...rulesPayload.ignore_rules.filter((rule) => rule.id !== next.id), next];
    const updated = { ...rulesPayload, ignore_rules: ignores };
    setRulesPayload(updated);
    setRulesJson(JSON.stringify(updated, null, 2));
    setEditingRule(null);
  };

  const handleAddTouchpointRule = () => {
    if (!rulesPayload) return;
    const next = { ...touchpointForm };
    if (!next.id) {
      next.id = createRuleId("touchpoint", rulesPayload.touchpoint_rules || []);
    }
    const touchpointRules = [
      ...(rulesPayload.touchpoint_rules || []).filter((rule) => rule.id !== next.id),
      next,
    ];
    const updated = { ...rulesPayload, touchpoint_rules: touchpointRules };
    setRulesPayload(updated);
    setRulesJson(JSON.stringify(updated, null, 2));
    setEditingRule(null);
  };

  const handleEditRule = (
    type: "stage" | "brand" | "ignore" | "touchpoint",
    rule: Record<string, unknown>
  ) => {
    const id = String(rule.id || "");
    setEditingRule({ type, id });
    if (type === "stage") {
      setStageForm({
        id,
        stage: String(rule.stage || "awareness"),
        question_text_regex: String(rule.question_text_regex || ""),
        var_code_regex: String(rule.var_code_regex || ""),
        priority: Number(rule.priority || 100),
      });
      setActiveTab("builder");
      return;
    }
    if (type === "brand") {
      const mode = String(rule.mode || "regex") as BrandExtractorForm["mode"];
      const extractRegex =
        mode === "start"
          ? String(rule.extract_regex || "^\\s*(.+?)\\s*[-:]")
          : mode === "end"
          ? String(rule.extract_regex || "\\?\\s*(.+)$")
          : String(rule.extract_regex || "");
      const between = (rule.between as { left?: string; right?: string; group?: number }) || {};
      setBrandForm({
        id,
        applies_if_question_text_regex: String(
          rule.applies_if_question_regex || rule.applies_if_question_text_regex || ""
        ),
        mode,
        extract_regex: extractRegex,
        extract_group: Number(rule.extract_group || 1),
        between_left: String(between.left || "\\-\\s*"),
        between_right: String(
          between.right || "\\s+Anuncios\\s+en\\s+|\\s+Anuncios\\s+de\\s+|\\s+Ads\\s+on\\s+"
        ),
        normalize: Boolean(rule.normalize !== false),
      });
      setActiveTab("builder");
      return;
    }
    if (type === "touchpoint") {
      setTouchpointForm({
        id,
        touchpoint: String(rule.touchpoint || ""),
        question_regex: String(rule.question_regex || rule.question_text_regex || ""),
        var_code_regex: String(rule.var_code_regex || ""),
        priority: Number(rule.priority || 100),
      });
      setActiveTab("builder");
      return;
    }
    setIgnoreForm({
      id,
      question_text_regex: String(rule.question_text_regex || ""),
      var_code_regex: String(rule.var_code_regex || ""),
    });
    setActiveTab("builder");
  };

  const handleCancelEdit = () => {
    setEditingRule(null);
  };

  const handleDeleteRule = (type: "stage" | "brand" | "ignore" | "touchpoint", id: string) => {
    if (!rulesPayload) return;
    if (type === "stage") {
      const updated = {
        ...rulesPayload,
        stage_rules: rulesPayload.stage_rules.filter((rule) => rule.id !== id),
      };
      setRulesPayload(updated);
      setRulesJson(JSON.stringify(updated, null, 2));
      return;
    }
    if (type === "brand") {
      const updated = {
        ...rulesPayload,
        brand_extractors: rulesPayload.brand_extractors.filter((rule) => rule.id !== id),
      };
      setRulesPayload(updated);
      setRulesJson(JSON.stringify(updated, null, 2));
      return;
    }
    if (type === "touchpoint") {
      const updated = {
        ...rulesPayload,
        touchpoint_rules: (rulesPayload.touchpoint_rules || []).filter((rule) => rule.id !== id),
      };
      setRulesPayload(updated);
      setRulesJson(JSON.stringify(updated, null, 2));
      return;
    }
    const updated = {
      ...rulesPayload,
      ignore_rules: rulesPayload.ignore_rules.filter((rule) => rule.id !== id),
    };
    setRulesPayload(updated);
    setRulesJson(JSON.stringify(updated, null, 2));
  };

  const handleSaveRules = async () => {
    setRulesState("loading");
    try {
      const parsed = JSON.parse(rulesJson) as RulesPayload;
      const result = await saveRulesDetailed(parsed);
      setRulesPayload(parsed);
      setLastResponse(result);
      setRulesState(result.ok ? "success" : "error");
      setRulesError(null);
    } catch (error) {
      setRulesError(error instanceof Error ? error.message : t("JSON inválido", "Invalid JSON"));
      setRulesState("error");
    }
  };

  const handleReloadRules = async () => {
    setRulesState("loading");
    const result = await getRulesDetailed();
    setLastResponse(result);
    if (result.ok && result.data) {
      const payload = result.data as RulesPayload;
      payload.touchpoint_rules = payload.touchpoint_rules || [];
      setRulesPayload(payload);
      setRulesJson(JSON.stringify(payload, null, 2));
      setRulesState("success");
      setRulesError(null);
    } else {
      setRulesState("error");
    }
  };

  const handleRecomputeCoverage = async () => {
    if (!selectedStudyId) return;
    setCoverageState("loading");
    const result = await coverageRulesDetailed(selectedStudyId);
    setLastResponse(result);
    if (result.ok && result.data) {
      setCoverageData(result.data as RuleCoverage);
      setCoverageState("success");
    } else {
      setCoverageData(null);
      setCoverageState("error");
    }
  };

  const buildDefaultScope = (payload: RulesPayload, studyId: string): StudyRuleScope => {
    return {
      study_id: studyId,
      enabled_stage_rules: payload.stage_rules.map((rule) => String(rule.id)),
      enabled_brand_extractors: payload.brand_extractors.map((rule) => String(rule.id)),
      enabled_ignore_rules: payload.ignore_rules.map((rule) => String(rule.id)),
    };
  };

  const loadScope = async (studyId: string) => {
    if (!studyId) return;
    setScopeState("loading");
    const result = await getStudyRuleScopeDetailed(studyId);
    setLastResponse(result);
    if (result.ok && result.data) {
      setRuleScope(result.data as StudyRuleScope);
      setScopeState("success");
      setScopeError(null);
    } else if (rulesPayload) {
      setRuleScope(buildDefaultScope(rulesPayload, studyId));
      setScopeState("error");
      setScopeError(t("No se pudo cargar el alcance; se usan los valores predeterminados.", "Failed to load scope, using defaults."));
    } else {
      setScopeState("error");
    }
  };

  const handleToggleScope = (type: "stage" | "brand" | "ignore", id: string) => {
    if (!ruleScope) return;
    const key =
      type === "stage"
        ? "enabled_stage_rules"
        : type === "brand"
        ? "enabled_brand_extractors"
        : "enabled_ignore_rules";
    const current = new Set(ruleScope[key]);
    if (current.has(id)) {
      current.delete(id);
    } else {
      current.add(id);
    }
    setRuleScope({ ...ruleScope, [key]: Array.from(current) } as StudyRuleScope);
  };

  const handleEnableAllScope = () => {
    if (!rulesPayload || !selectedStudyId) return;
    setRuleScope(buildDefaultScope(rulesPayload, selectedStudyId));
  };

  const handleDisableAllScope = () => {
    if (!selectedStudyId) return;
    setRuleScope({
      study_id: selectedStudyId,
      enabled_stage_rules: [],
      enabled_brand_extractors: [],
      enabled_ignore_rules: [],
    });
  };

  const handleSaveScope = async () => {
    if (!selectedStudyId || !ruleScope) return;
    setScopeState("loading");
    const result = await saveStudyRuleScopeDetailed(selectedStudyId, ruleScope);
    setLastResponse(result);
    if (result.ok) {
      setScopeState("success");
      setScopeError(null);
      handleRecomputeCoverage();
      const questionsResult = await getQuestionsDetailed(selectedStudyId, true, 1000);
      if (questionsResult.ok && questionsResult.data && typeof questionsResult.data === "object") {
        const data = questionsResult.data as { items?: QuestionItem[] };
        setQuestions(Array.isArray(data.items) ? data.items : []);
      }
    } else {
      setScopeState("error");
      setScopeError(result.error || t("No se pudo guardar el alcance.", "Failed to save scope."));
    }
  };

  const handleSaveClassification = async () => {
    if (!selectedStudyId) return;
    setClassificationState("loading");
    const hasManualMarket = Boolean(marketSector || marketSubsector || marketCategory);
    const payload = {
      sector: sector || null,
      subsector: subsector || null,
      category: category || null,
      market_sector: marketSector || null,
      market_subsector: marketSubsector || null,
      market_category: marketCategory || null,
      market_source: hasManualMarket ? "manual" : "rule",
    };
    const result = await saveStudyClassificationDetailed(selectedStudyId, payload);
    setLastResponse(result);
    if (result.ok && result.data) {
      const data = result.data as StudyClassification;
      setClassification(data);
      setClassificationState("success");
      setClassificationError(null);
      setStudies((prev) =>
        prev.map((study) =>
          study.id === selectedStudyId
            ? {
                ...study,
                sector: data.sector,
                subsector: data.subsector,
                category: data.category,
                market_sector: data.market_sector,
                market_subsector: data.market_subsector,
                market_category: data.market_category,
                market_source: data.market_source,
              }
            : study
        )
      );
      setMarketSector(data.market_sector || "");
      setMarketSubsector(data.market_subsector || "");
      setMarketCategory(data.market_category || "");
      setMarketSource(data.market_source === "manual" ? "manual" : "rule");
    } else {
      setClassificationState("error");
      setClassificationError(result.error || t("No se pudo guardar la clasificación.", "Failed to save classification."));
    }
  };

  const handleClearClassification = async () => {
    setSector("");
    setSubsector("");
    setCategory("");
    setMarketSector("");
    setMarketSubsector("");
    setMarketCategory("");
    setMarketSource("rule");
    await handleSaveClassification();
  };

  const handleSaveStudyConfig = async () => {
    if (!selectedStudyId) return;
    setStudyConfigState("loading");
    const payload = {
      respondent_id_var: selectedRespondentVar,
      weight_var: selectedWeightVar,
      source: "manual",
    };
    const result = await saveStudyConfigDetailed(selectedStudyId, payload);
    setLastResponse(result);
    if (result.ok && result.data) {
      setStudyConfig(result.data as StudyConfig);
      setStudyConfigState("success");
      setBaseError(null);
    } else {
      setStudyConfigState("error");
      setBaseError(result.error || t("No se pudo guardar la configuración del estudio.", "Failed to save study config."));
    }
  };

  const handleRebuildBase = async () => {
    if (!selectedStudyId) return;
    setBasePreviewState("loading");
    const result = await rebuildBaseDetailed(selectedStudyId, true);
    setLastResponse(result);
    if (result.ok) {
      setBasePreviewState("success");
      refreshPublishStatus();
      const preview = await getStudyBasePreviewDetailed(selectedStudyId, 5);
      if (preview.ok && preview.data && typeof preview.data === "object") {
        const data = preview.data as { rows?: StudyBasePreview[] };
        setBasePreviewRows(Array.isArray(data.rows) ? data.rows : []);
      }
    } else {
      setBasePreviewState("error");
    }
  };

  const handleSaveDemographics = async () => {
    if (!selectedStudyId || !demographicsConfig) return;
    setDemographicsState("loading");
    if (dateMode === "constant" && dateConstant && !/^\d{4}-\d{2}-\d{2}$/.test(dateConstant)) {
      setDemographicsState("error");
      setDemographicsError(t("La fecha constante debe tener formato AAAA-MM-DD.", "Date constant must be YYYY-MM-DD."));
      return;
    }
    const result = await saveDemographicsConfigDetailed(selectedStudyId, {
      date: {
        mode: dateMode,
        var_code: dateMode === "var" ? dateVar || null : null,
        constant: dateMode === "constant" ? dateConstant || null : null,
      },
      gender_var: demographicsConfig.gender_var,
      age_var: demographicsConfig.age_var,
      nse_var: demographicsConfig.nse_var,
      state_var: demographicsConfig.state_var,
    });
    setLastResponse(result);
    if (result.ok && result.data) {
      const saved = result.data as DemographicsConfig;
      setDemographicsConfig(saved);
      setDemographicsState("success");
      setDemographicsError(null);
      await loadGenderMapPreview(saved.gender_var);
    } else {
      setDemographicsState("error");
      setDemographicsError(result.error || t("No se pudieron guardar los demográficos.", "Failed to save demographics."));
    }
  };

  const handleClearDemographics = async () => {
    if (!selectedStudyId) return;
    const cleared: DemographicsConfig = {
      study_id: selectedStudyId,
      date: { mode: "none", var_code: null, constant: null },
      gender_var: null,
      age_var: null,
      nse_var: null,
      state_var: null,
    };
    setDemographicsConfig(cleared);
    setDateMode("none");
    setDateVar("");
    setDateConstant("");
    setDemographicsState("loading");
    const result = await saveDemographicsConfigDetailed(selectedStudyId, {
      date: { mode: "none", var_code: null, constant: null },
      gender_var: null,
      age_var: null,
      nse_var: null,
      state_var: null,
    });
    setLastResponse(result);
    if (result.ok) {
      setDemographicsState("success");
      setDemographicsError(null);
      setGenderMapPreviewItems([]);
      setGenderMapPreviewState("idle");
    } else {
      setDemographicsState("error");
      setDemographicsError(result.error || t("No se pudieron limpiar los demográficos.", "Failed to clear demographics."));
    }
  };

  const handleSelectDemographicsVar = async (key: keyof DemographicsConfig, value: string) => {
    if (!demographicsConfig) return;
    const next = { ...demographicsConfig, [key]: value || null };
    setDemographicsConfig(next);

    if (key === "gender_var") {
      await loadGenderMapPreview(value || null);
    }

    if (key === "age_var" && value) {
      const preview = await getDemographicsPreviewDetailed(selectedStudyId, value, 10);
      if (preview.ok && preview.data && typeof preview.data === "object") {
        const data = preview.data as { rows?: string[]; min?: number | null; max?: number | null };
        setDemographicsPreview((prev) => ({
          ...prev,
          age_var: { rows: data.rows || [], min: data.min, max: data.max },
        }));
      }
    }

    if ((key === "gender_var" || key === "nse_var" || key === "state_var") && value) {
      const labels = await getDemographicsValueLabelsDetailed(selectedStudyId, value);
      if (labels.ok && labels.data && typeof labels.data === "object") {
        const data = labels.data as { items?: DemographicsValueLabel[] };
        setDemographicsLabels((prev) => ({
          ...prev,
          [key]: Array.isArray(data.items) ? data.items : [],
        }));
      }
    }
  };

  const handleDateModeChange = async (mode: "none" | "var" | "constant") => {
    setDateMode(mode);
    if (mode !== "var") {
      setDateVar("");
    }
    if (mode !== "constant") {
      setDateConstant("");
    }
    if (mode === "var" && dateVar) {
      const preview = await getDemographicsDatePreview(selectedStudyId, mode, dateVar, null, 10);
      if (preview.ok && preview.data && typeof preview.data === "object") {
        const data = preview.data as {
          raw_samples?: string[];
          parsed_samples?: string[];
          parse_success_rate?: number;
        };
        setDemographicsPreview((prev) => ({
          ...prev,
          date: {
            rows: data.raw_samples || [],
            parsed: data.parsed_samples || [],
            rate: data.parse_success_rate ?? 0,
          },
        }));
      }
    }
  };

  const handlePublish = async (force: boolean) => {
    if (!selectedStudyId) return;
    const missingStandard = !sector || !subsector || !category;
    const missingMarket = !marketSector || !marketSubsector || !marketCategory;
    if (missingStandard || missingMarket) {
      setPublishState("error");
      setClassificationError(t("Clasificación incompleta: completa la Taxonomía Estándar y Market Lens antes de publicar.", "Classification incomplete: complete the Standard Taxonomy and Market Lens before publishing."));
      return;
    }
    setPublishState("loading");
    const result = await ensureJourneyDetailed(selectedStudyId, force);
    setPublishDetails(result);
    setPublishState(result.ok ? "success" : "error");
    if (result.ok) {
      handleRecomputeCoverage();
      refreshPublishStatus();
    }
  };

  const refreshPublishStatus = async () => {
    if (!selectedStudyId) return;
    const result = await getJourneyStatusDetailed(selectedStudyId);
    if (result.ok && result.data && typeof result.data === "object") {
      const data = result.data as {
        raw_ready?: boolean;
        mapping_ready?: boolean;
        curated_ready?: boolean;
        consideration_imputation?: ConsiderationImputationStatus | null;
      };
      setPublishStatus({
        raw_ready: Boolean(data.raw_ready),
        mapping_ready: Boolean(data.mapping_ready),
        curated_ready: Boolean(data.curated_ready),
        consideration_imputation:
          data.consideration_imputation && typeof data.consideration_imputation === "object"
            ? data.consideration_imputation
            : null,
      });
    }
  };
  const handleRunRules = async () => {
    if (!selectedStudyId) return;
    setRunState("loading");
    const result = await runRulesDetailed(selectedStudyId);
    setRunResult(result);
    setLastResponse(result);
    setRunState(result.ok ? "success" : "error");
    if (result.ok) {
      handleRecomputeCoverage();
    }
  };

  return (
    <main className="space-y-8">
      <section>
        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div className="flex flex-col gap-3.5">
            <h1 className="m-0 text-[40px] font-semibold leading-[1.1] tracking-[-0.02em]">{t("Datos", "Data")}</h1>
            <p className="m-0 max-w-[760px] font-serif text-[17px] leading-relaxed text-prosa">
              {t(
                "Construye reglas de mapeo a partir de las preguntas (etapa + extracción de marcas).",
                "Build mapping rules from questions (stage + brand extraction)."
              )}
            </p>
            {authz ? (
              <p className="m-0 text-xs text-gris">
                {t("Rol", "Role")}: <span className="font-semibold text-tinta">{authz.role}</span> · {t("Acciones de edición", "Mutating actions")}:{" "}
                <span className={canMutate ? "text-marca" : "text-terracota"}>
                  {canMutate ? t("habilitadas", "enabled") : t("deshabilitadas", "disabled")}
                </span>{" "}
                · {t("Permisos", "Permissions")}:{" "}
                <span className="font-medium text-tinta">
                  {authz.permissions.length ? authz.permissions.join(", ") : t("ninguno", "none")}
                </span>
              </p>
            ) : null}
          </div>
          <div className="flex min-h-[44px] items-center gap-2 border border-filete bg-white px-4 text-xs">
            <span
              className={`h-2 w-2 ${
                apiStatus === "ok"
                  ? "bg-marca"
                  : apiStatus === "error"
                  ? "bg-terracota"
                  : "bg-borde"
              }`}
            />
            <span className="text-gris">{apiBaseUrl}</span>
          </div>
        </div>
      </section>

          <DataOpsPanel
            canMutate={canMutate}
            role={authz?.role || "viewer"}
            selectedStudyId={selectedStudyId}
          />

      {/* minmax(0, …): sin él, la columna derecha crece hasta el ancho de su tabla más ancha y desborda la página. */}
      <section className="grid gap-6 lg:grid-cols-[minmax(0,0.35fr)_minmax(0,0.65fr)]">
        <aside className="min-w-0 space-y-6">
          <div className="main-surface p-6 space-y-4">
            <div>
              <p className="text-sm font-medium text-gris">{t("Estudio", "Study")}</p>
              <select
                className="mt-2 w-full h-11 border border-borde bg-white px-3 text-sm outline-none focus-visible:border-marca"
                value={selectedStudyId}
                onChange={(event) => setSelectedStudyId(event.target.value)}
              >
                {studies.map((study) => (
                  <option key={study.id} value={study.id}>
                    {study.id}
                  </option>
                ))}
              </select>
              <p className="mt-2 text-xs text-gris">
                {classification?.sector
                  ? `${t("Taxonomía Estándar", "Standard Taxonomy")}: ${classification.sector} → ${classification.subsector || "—"} → ${
                      classification.category || "—"
                    }`
                  : t("Sin asignar", "Unassigned")}
              </p>
              <p className="mt-1 text-xs text-gris">
                {classification?.market_sector
                  ? `Market Lens (${classification.market_source === "manual" ? t("manual", "manual") : t("regla", "rule")}): ${classification.market_sector} → ${
                      classification.market_subsector || "—"
                    } → ${classification.market_category || "—"}`
                  : `Market Lens: ${t("Sin asignar", "Unassigned")}`}
              </p>
            </div>

            <div>
              <p className="text-sm font-medium text-gris">{t("Buscar preguntas", "Search questions")}</p>
              <input
                className="mt-2 w-full h-11 border border-borde bg-white px-3 text-sm outline-none focus-visible:border-marca"
                value={searchText}
                onChange={(event) => setSearchText(event.target.value)}
                placeholder={t("Filtra por palabra clave o var_code", "Filter by keyword or var_code")}
              />
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                aria-pressed={filterConoce}
                className={`min-h-[44px] border px-4 text-sm font-medium text-tinta ${
                  filterConoce
                    ? "border-marca bg-niebla"
                    : "border-borde bg-white hover:border-marca"
                }`}
                onClick={() => setFilterConoce((prev) => !prev)}
                type="button"
              >
                {t("Contiene", "Contains")}: conoce
              </button>
              <button
                aria-pressed={filterCompra}
                className={`min-h-[44px] border px-4 text-sm font-medium text-tinta ${
                  filterCompra
                    ? "border-marca bg-niebla"
                    : "border-borde bg-white hover:border-marca"
                }`}
                onClick={() => setFilterCompra((prev) => !prev)}
                type="button"
              >
                {t("Contiene", "Contains")}: compra
              </button>
              <button
                aria-pressed={filterUnmapped}
                className={`min-h-[44px] border px-4 text-sm font-medium text-tinta ${
                  filterUnmapped
                    ? "border-marca bg-niebla"
                    : "border-borde bg-white hover:border-marca"
                }`}
                onClick={() => setFilterUnmapped((prev) => !prev)}
                type="button"
              >
                {t("Solo sin mapear", "Unmapped only")}
              </button>
            </div>
          </div>

          <div className="main-surface p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="m-0 text-xl font-medium leading-snug">{t("Campos base del estudio", "Study Base Fields")}</h3>
              <span className="text-xs text-gris">{actionStateLabel(studyConfigState, lang)}</span>
            </div>
            <p className="m-0 font-serif text-sm text-gris">
              {t("Elige el ID de encuestado y la ponderación para este estudio.", "Choose respondent id and weight for this study.")}
            </p>
            {baseError && <p className="text-xs text-terracota">{baseError}</p>}
            <div>
              <p className="text-xs text-gris">{t("ID de encuestado", "Respondent ID")}</p>
              <select
                className="mt-2 w-full h-11 border border-borde bg-white px-3 text-sm outline-none focus-visible:border-marca"
                value={selectedRespondentVar}
                onChange={(event) => setSelectedRespondentVar(event.target.value)}
              >
                <option value="__index__">{t("__index__ (índice de fila como respaldo)", "__index__ (Row index fallback)")}</option>
                {studyVariables.map((item) => (
                  <option key={`rid-${item.var_code}`} value={item.var_code}>
                    {item.var_code}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-[10px] text-gris">
                {t("Fuente", "Source")}: {studyConfig?.respondent_id?.source || "auto"}
              </p>
            </div>
            <div>
              <p className="text-xs text-gris">{t("Ponderación", "Weight")}</p>
              <select
                className="mt-2 w-full h-11 border border-borde bg-white px-3 text-sm outline-none focus-visible:border-marca"
                value={selectedWeightVar}
                onChange={(event) => setSelectedWeightVar(event.target.value)}
              >
                <option value="__default__">__default__ (1.0)</option>
                {studyVariables.map((item) => (
                  <option key={`w-${item.var_code}`} value={item.var_code}>
                    {item.var_code}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-[10px] text-gris">
                {t("Fuente", "Source")}: {studyConfig?.weight?.source || "auto"}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                className="h-11 bg-marca px-[18px] text-sm font-medium text-white hover:bg-tinta disabled:opacity-60"
                onClick={handleSaveStudyConfig}
                type="button"
                disabled={!canMutate || studyVariablesState === "loading"}
              >
                {t("Guardar", "Save")}
              </button>
              <button
                className="h-11 border border-borde bg-white px-4 text-sm font-medium text-marca hover:border-marca disabled:opacity-60"
                onClick={handleRebuildBase}
                type="button"
                disabled={!canMutate}
              >
                {t("Reconstruir base (aplicar cambios)", "Rebuild base (apply changes)")}
              </button>
            </div>
            <div className="border border-filete bg-white p-3">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-gris">{t("Vista previa", "Preview")}</p>
                <span className="text-[10px] text-gris">{actionStateLabel(basePreviewState, lang)}</span>
              </div>
              {basePreviewRows.length === 0 ? (
                <p className="mt-2 text-xs text-gris">{t("No hay filas para previsualizar.", "No preview rows available.")}</p>
              ) : (
                <div className="mt-2 space-y-1 text-xs text-gris">
                  {basePreviewRows.map((row, idx) => (
                    <div key={`base-${idx}`} className="flex items-center justify-between">
                      <span>{row.respondent_id ?? "--"}</span>
                      <span>{row.weight ?? "--"}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="main-surface p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="m-0 text-xl font-medium leading-snug">{t("Mapeo demográfico", "Demographics Mapping")}</h3>
              <span className="text-xs text-gris">{actionStateLabel(demographicsState, lang)}</span>
            </div>
            <p className="m-0 font-serif text-sm text-gris">
              {t(
                "Mapea fecha, género, edad, NSE y estado usando las etiquetas de valores del SAV.",
                "Map date, gender, age, NSE, and state using SAV value labels."
              )}
            </p>
            {demographicsError && <p className="text-xs text-terracota">{demographicsError}</p>}
            <div className="space-y-3 text-xs">
              <div>
                <p className="text-xs text-gris">{t("Fecha", "Date")}</p>
                <div className="mt-2 flex flex-wrap gap-2 text-[10px]">
                  <span className="border border-filete px-2 py-1 text-gris">
                    {t("Fecha", "Date")}: {dateMode === "var" ? t("variable", "variable") : dateMode === "constant" ? t("constante", "constant") : t("ninguna", "none")}
                  </span>
                </div>
                <select
                  className="mt-2 w-full h-11 border border-borde bg-white px-3 text-sm outline-none focus-visible:border-marca"
                  value={dateMode}
                  onChange={(event) =>
                    handleDateModeChange(event.target.value as "none" | "var" | "constant")
                  }
                >
                  <option value="none">{t("Ninguna", "None")}</option>
                  <option value="var">{t("Desde una variable", "From variable")}</option>
                  <option value="constant">{t("Fecha constante", "Constant date")}</option>
                </select>
                {dateMode === "var" && (
                  <>
                    <select
                      className="mt-2 w-full h-11 border border-borde bg-white px-3 text-sm outline-none focus-visible:border-marca"
                      value={dateVar}
                      onChange={async (event) => {
                        const value = event.target.value;
                        setDateVar(value);
                        const preview = await getDemographicsDatePreview(
                          selectedStudyId,
                          "var",
                          value,
                          null,
                          10
                        );
                        if (preview.ok && preview.data && typeof preview.data === "object") {
                          const data = preview.data as {
                            raw_samples?: string[];
                            parsed_samples?: Array<string | null>;
                            parse_success_rate?: number;
                          };
                          setDemographicsPreview((prev) => ({
                            ...prev,
                            date: {
                              rows: data.raw_samples || [],
                              parsed: data.parsed_samples || [],
                              rate: data.parse_success_rate ?? 0,
                            },
                          }));
                        }
                      }}
                    >
                      <option value="">{t("Sin asignar", "Unassigned")}</option>
                      {studyVariables.map((item) => (
                        <option key={`date-${item.var_code}`} value={item.var_code}>
                          {item.var_code}
                        </option>
                      ))}
                    </select>
                    {demographicsPreview.date && demographicsPreview.date.rows.length > 0 && (
                      <div className="mt-2 border border-filete bg-white p-2 text-[10px] text-gris">
                        <div>{t("Original", "Raw")}: {demographicsPreview.date.rows.join(", ")}</div>
                        <div>
                          {t("Interpretado", "Parsed")}:{" "}
                          {(demographicsPreview.date.parsed || [])
                            .map((value) => value ?? "--")
                            .join(", ")}
                        </div>
                        <div>
                          {t("Tasa de éxito", "Success rate")}: {Math.round((demographicsPreview.date.rate || 0) * 100)}%
                        </div>
                      </div>
                    )}
                  </>
                )}
                {dateMode === "constant" && (
                  <input
                    className="mt-2 w-full h-11 border border-borde bg-white px-3 text-sm outline-none focus-visible:border-marca"
                    value={dateConstant}
                    onChange={(event) => setDateConstant(event.target.value)}
                    placeholder={t("AAAA-MM-DD", "YYYY-MM-DD")}
                  />
                )}
              </div>
              <div>
                <p className="text-xs text-gris">{t("Género", "Gender")}</p>
                <select
                  className="mt-2 w-full h-11 border border-borde bg-white px-3 text-sm outline-none focus-visible:border-marca"
                  value={demographicsConfig?.gender_var || ""}
                  onChange={(event) => handleSelectDemographicsVar("gender_var", event.target.value)}
                >
                  <option value="">{t("Sin asignar", "Unassigned")}</option>
                  {studyVariables.map((item) => (
                    <option key={`gender-${item.var_code}`} value={item.var_code}>
                      {item.var_code}
                    </option>
                  ))}
                </select>
                {demographicsLabels.gender_var && demographicsLabels.gender_var.length > 0 && (
                  <div className="mt-2 max-h-24 overflow-auto border border-filete bg-white p-2 text-[10px] text-gris">
                    {demographicsLabels.gender_var.slice(0, 12).map((label) => (
                      <div key={`gender-${label.value_code}`}>
                        {label.value_code}: {label.value_label}
                      </div>
                    ))}
                  </div>
                )}
                {demographicsConfig?.gender_var ? (
                  <div className="mt-2 border border-filete bg-white p-2 text-[10px] text-gris">
                    <div className="mb-1 flex items-center justify-between">
                      <p className="font-medium text-tinta">{t("Vista previa de la normalización de género", "Gender normalization preview")}</p>
                      <span>{actionStateLabel(genderMapPreviewState, lang)}</span>
                    </div>
                    {genderMapPreviewItems.length === 0 ? (
                      <p>{t("No hay filas para previsualizar.", "No rows to preview.")}</p>
                    ) : (
                      <div className="max-h-40 overflow-auto">
                        <div className="grid grid-cols-[1.6fr_1fr_72px] gap-2 border-b border-filete pb-1 font-medium text-tinta">
                          <span>{t("Etiqueta original", "Raw label")}</span>
                          <span>{t("Estándar", "Standard")}</span>
                          <span className="text-right">{t("Conteo", "Count")}</span>
                        </div>
                        {genderMapPreviewItems.map((item, idx) => (
                          <div
                            key={`gender-map-${idx}-${item.raw_value}`}
                            className="grid grid-cols-[1.6fr_1fr_72px] gap-2 py-1"
                          >
                            <span className="truncate">{item.raw_label}</span>
                            <span>{item.standard_value}</span>
                            <span className="text-right">{item.count}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ) : null}
              </div>
              <div>
                <p className="text-xs text-gris">{t("Edad (numérica)", "Age (numeric)")}</p>
                <select
                  className="mt-2 w-full h-11 border border-borde bg-white px-3 text-sm outline-none focus-visible:border-marca"
                  value={demographicsConfig?.age_var || ""}
                  onChange={(event) => handleSelectDemographicsVar("age_var", event.target.value)}
                >
                  <option value="">{t("Sin asignar", "Unassigned")}</option>
                  {studyVariables.map((item) => (
                    <option key={`age-${item.var_code}`} value={item.var_code}>
                      {item.var_code}
                    </option>
                  ))}
                </select>
                {demographicsPreview.age_var && demographicsPreview.age_var.rows.length > 0 && (
                  <div className="mt-2 border border-filete bg-white p-2 text-[10px] text-gris">
                    <div>{t("Muestra", "Sample")}: {demographicsPreview.age_var.rows.join(", ")}</div>
                    <div>
                      {t("Rango", "Range")}: {demographicsPreview.age_var.min ?? "--"} - {demographicsPreview.age_var.max ?? "--"}
                    </div>
                  </div>
                )}
              </div>
              <div>
                <p className="text-xs text-gris">NSE</p>
                <select
                  className="mt-2 w-full h-11 border border-borde bg-white px-3 text-sm outline-none focus-visible:border-marca"
                  value={demographicsConfig?.nse_var || ""}
                  onChange={(event) => handleSelectDemographicsVar("nse_var", event.target.value)}
                >
                  <option value="">{t("Sin asignar", "Unassigned")}</option>
                  {studyVariables.map((item) => (
                    <option key={`nse-${item.var_code}`} value={item.var_code}>
                      {item.var_code}
                    </option>
                  ))}
                </select>
                {demographicsLabels.nse_var && demographicsLabels.nse_var.length > 0 && (
                  <div className="mt-2 max-h-24 overflow-auto border border-filete bg-white p-2 text-[10px] text-gris">
                    {demographicsLabels.nse_var.slice(0, 12).map((label) => (
                      <div key={`nse-${label.value_code}`}>
                        {label.value_code}: {label.value_label}
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div>
                <p className="text-xs text-gris">{t("Estado", "State")}</p>
                <select
                  className="mt-2 w-full h-11 border border-borde bg-white px-3 text-sm outline-none focus-visible:border-marca"
                  value={demographicsConfig?.state_var || ""}
                  onChange={(event) => handleSelectDemographicsVar("state_var", event.target.value)}
                >
                  <option value="">{t("Sin asignar", "Unassigned")}</option>
                  {studyVariables.map((item) => (
                    <option key={`state-${item.var_code}`} value={item.var_code}>
                      {item.var_code}
                    </option>
                  ))}
                </select>
                {demographicsLabels.state_var && demographicsLabels.state_var.length > 0 && (
                  <div className="mt-2 max-h-24 overflow-auto border border-filete bg-white p-2 text-[10px] text-gris">
                    {demographicsLabels.state_var.slice(0, 12).map((label) => (
                      <div key={`state-${label.value_code}`}>
                        {label.value_code}: {label.value_label}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                className="h-11 bg-marca px-[18px] text-sm font-medium text-white hover:bg-tinta disabled:opacity-60"
                onClick={handleSaveDemographics}
                type="button"
                disabled={!canMutate}
              >
                {t("Guardar demográficos", "Save demographics")}
              </button>
              <button
                className="h-11 border border-borde bg-white px-4 text-sm font-medium text-marca hover:border-marca disabled:opacity-60"
                onClick={handleClearDemographics}
                type="button"
              >
                {t("Limpiar", "Clear")}
              </button>
            </div>
          </div>

          <div className="main-surface p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="m-0 text-xl font-medium leading-snug">{t("Cobertura", "Coverage")}</h3>
              <span className="text-xs text-gris">{actionStateLabel(coverageState, lang)}</span>
            </div>
            <div className="grid gap-3 text-sm">
              <div className="border border-filete bg-white p-3">
                <p className="text-xs text-gris">{t("Mapeadas", "Mapped")}</p>
                <p className="text-xl font-semibold text-tinta">
                  {coverageData?.mapped_rows ?? "-"}
                </p>
              </div>
              <div className="border border-filete bg-white p-3">
                <p className="text-xs text-gris">{t("Sin mapear", "Unmapped")}</p>
                <p className="text-xl font-semibold text-tinta">
                  {coverageData?.unmapped_rows ?? "-"}
                </p>
              </div>
              <div className="border border-filete bg-white p-3">
                <p className="text-xs text-gris">{t("Excluidas", "Ignored")}</p>
                <p className="text-xl font-semibold text-tinta">
                  {coverageData?.ignored_rows ?? "-"}
                </p>
              </div>
            </div>
            <button
              className="h-11 border border-borde bg-white px-4 text-sm font-medium text-marca hover:border-marca disabled:opacity-60"
              onClick={handleRecomputeCoverage}
              type="button"
            >
              {t("Recalcular cobertura", "Recompute coverage")}
            </button>
          </div>

          <div className="main-surface p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="m-0 text-xl font-medium leading-snug">{t("Clasificación del estudio", "Study Classification")}</h3>
              <span className="text-xs text-gris">{actionStateLabel(classificationState, lang)}</span>
            </div>
            {classificationError && <p className="text-xs text-terracota">{classificationError}</p>}
            <div className="border border-filete bg-white p-3 space-y-3">
              <p className="etiqueta m-0">{t("Taxonomía Estándar", "Standard Taxonomy")}</p>
              <div>
                <p className="text-xs text-gris">Sector</p>
                <select
                  className="mt-2 w-full h-11 border border-borde bg-white px-3 text-sm outline-none focus-visible:border-marca"
                  value={sector}
                  onChange={(event) => {
                    setSector(event.target.value);
                    setSubsector("");
                    setCategory("");
                  }}
                >
                  <option value="">{t("Sin asignar", "Unassigned")}</option>
                  {sectors.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <p className="text-xs text-gris">Subsector</p>
                <select
                  className="mt-2 w-full h-11 border border-borde bg-white px-3 text-sm outline-none focus-visible:border-marca"
                  value={subsector}
                  onChange={(event) => {
                    setSubsector(event.target.value);
                    setCategory("");
                  }}
                  disabled={!sector}
                >
                  <option value="">{t("Sin asignar", "Unassigned")}</option>
                  {subsectors.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <p className="text-xs text-gris">{t("Categoría", "Category")}</p>
                <select
                  className="mt-2 w-full h-11 border border-borde bg-white px-3 text-sm outline-none focus-visible:border-marca"
                  value={category}
                  onChange={(event) => setCategory(event.target.value)}
                  disabled={!sector || !subsector}
                >
                  <option value="">{t("Sin asignar", "Unassigned")}</option>
                  {categories.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="border border-filete bg-white p-3 space-y-3">
              <div className="flex items-center justify-between">
                <p className="etiqueta m-0">Market Lens</p>
                <span className="etiqueta border border-filete px-2 py-0.5">
                  {marketSource === "manual" ? t("manual", "manual") : t("regla", "rule")}
                </span>
              </div>
              <div>
                <p className="text-xs text-gris">Macrosector</p>
                <select
                  className="mt-2 w-full h-11 border border-borde bg-white px-3 text-sm outline-none focus-visible:border-marca"
                  value={marketSector}
                  onChange={(event) => {
                    setMarketSector(event.target.value);
                    setMarketSubsector("");
                    setMarketCategory("");
                    setMarketSource("manual");
                  }}
                >
                  <option value="">{t("Automático (regla)", "Auto (rule)")}</option>
                  {marketSectors.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <p className="text-xs text-gris">{t("Segmento", "Segment")}</p>
                <select
                  className="mt-2 w-full h-11 border border-borde bg-white px-3 text-sm outline-none focus-visible:border-marca"
                  value={marketSubsector}
                  onChange={(event) => {
                    setMarketSubsector(event.target.value);
                    setMarketCategory("");
                    setMarketSource("manual");
                  }}
                  disabled={!marketSector}
                >
                  <option value="">{t("Automático (regla)", "Auto (rule)")}</option>
                  {marketSubsectors.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <p className="text-xs text-gris">{t("Categoría comercial", "Commercial category")}</p>
                <select
                  className="mt-2 w-full h-11 border border-borde bg-white px-3 text-sm outline-none focus-visible:border-marca"
                  value={marketCategory}
                  onChange={(event) => {
                    setMarketCategory(event.target.value);
                    setMarketSource("manual");
                  }}
                  disabled={!marketSector || !marketSubsector}
                >
                  <option value="">{t("Automático (regla)", "Auto (rule)")}</option>
                  {marketCategories.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                className="h-11 bg-marca px-[18px] text-sm font-medium text-white hover:bg-tinta disabled:opacity-60"
                onClick={handleSaveClassification}
                type="button"
                disabled={!canMutate || taxonomyState === "loading"}
              >
                {t("Guardar clasificación", "Save classification")}
              </button>
              <button
                className="h-11 border border-borde bg-white px-4 text-sm font-medium text-marca hover:border-marca disabled:opacity-60"
                onClick={handleClearClassification}
                type="button"
              >
                {t("Limpiar", "Clear")}
              </button>
            </div>
          </div>

          <div className="main-surface p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="m-0 text-xl font-medium leading-snug">{t("Alcance de reglas para este estudio", "Rule Scope for this Study")}</h3>
              <span className="text-xs text-gris">{actionStateLabel(scopeState, lang)}</span>
            </div>
            {scopeError && <p className="text-xs text-terracota">{scopeError}</p>}
            <div className="space-y-3 text-xs">
              <div>
                <p className="text-xs font-semibold text-gris">{t("Reglas de etapa", "Stage Rules")}</p>
                <div className="mt-2 space-y-2">
                  {rulesPayload?.stage_rules?.map((rule) => {
                    const id = String(rule.id);
                    const checked = ruleScope
                      ? ruleScope.enabled_stage_rules.includes(id)
                      : true;
                    return (
                      <label key={id} className="flex items-start gap-2 border border-filete bg-white px-3 py-2">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => handleToggleScope("stage", id)}
                        />
                        <span>
                          <span className="block text-tinta">{id}</span>
                          <span className="block text-[10px] text-gris">
                            {stageLabel(String(rule.stage), lang)} · {String(rule.question_text_regex || "-")}
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
              <div>
                <p className="text-xs font-semibold text-gris">{t("Extractores de marca", "Brand Extractors")}</p>
                <div className="mt-2 space-y-2">
                  {rulesPayload?.brand_extractors?.map((rule) => {
                    const id = String(rule.id);
                    const checked = ruleScope
                      ? ruleScope.enabled_brand_extractors.includes(id)
                      : true;
                    return (
                      <label key={id} className="flex items-start gap-2 border border-filete bg-white px-3 py-2">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => handleToggleScope("brand", id)}
                        />
                        <span>
                          <span className="block text-tinta">{id}</span>
                          <span className="block text-[10px] text-gris">
                            {String(rule.applies_if_question_text_regex || "-")}
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
              <div>
                <p className="text-xs font-semibold text-gris">{t("Reglas de exclusión", "Ignore Rules")}</p>
                <div className="mt-2 space-y-2">
                  {rulesPayload?.ignore_rules?.map((rule) => {
                    const id = String(rule.id);
                    const checked = ruleScope
                      ? ruleScope.enabled_ignore_rules.includes(id)
                      : true;
                    return (
                      <label key={id} className="flex items-start gap-2 border border-filete bg-white px-3 py-2">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => handleToggleScope("ignore", id)}
                        />
                        <span>
                          <span className="block text-tinta">{id}</span>
                          <span className="block text-[10px] text-gris">
                            {String(rule.question_text_regex || "-")}
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                className="h-11 border border-borde bg-white px-4 text-sm font-medium text-marca hover:border-marca disabled:opacity-60"
                onClick={handleEnableAllScope}
                type="button"
              >
                {t("Habilitar todas", "Enable all")}
              </button>
              <button
                className="h-11 border border-borde bg-white px-4 text-sm font-medium text-marca hover:border-marca disabled:opacity-60"
                onClick={handleDisableAllScope}
                type="button"
              >
                {t("Deshabilitar todas", "Disable all")}
              </button>
              <button
                className="h-11 bg-marca px-[18px] text-sm font-medium text-white hover:bg-tinta disabled:opacity-60"
                onClick={handleSaveScope}
                type="button"
                disabled={!canMutate}
              >
                {t("Guardar alcance", "Save scope")}
              </button>
            </div>
          </div>

          <div className="main-surface p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="m-0 text-xl font-medium leading-snug">{t("Publicar resultados de Journey", "Publish Journey Results")}</h3>
              <span className="text-xs text-gris">{actionStateLabel(publishState, lang)}</span>
            </div>
            <p className="m-0 font-serif text-sm text-gris">
              {t(
                "Construye el mapeo y el mart curado para que Journey muestre resultados reales.",
                "Build mapping and curated mart so Journey can display real results."
              )}
            </p>
            <div className="flex flex-wrap gap-2">
              <span className="border border-filete px-3 py-1 text-[10px]">
                RAW: {publishStatus?.raw_ready ? t("listo", "ready") : t("faltante", "missing")}
              </span>
              <span className="border border-filete px-3 py-1 text-[10px]">
                {t("Mapeo", "Mapping")}: {publishStatus?.mapping_ready ? t("listo", "ready") : t("faltante", "missing")}
              </span>
              <span className="border border-filete px-3 py-1 text-[10px]">
                {t("Curado", "Curated")}: {publishStatus?.curated_ready ? t("listo", "ready") : t("faltante", "missing")}
              </span>
            </div>
            {publishStatus?.consideration_imputation && (
              <div className="border border-filete bg-white p-3 text-[11px] text-gris space-y-2">
                <p className="font-medium text-tinta">{t("Calidad de datos / imputación", "Data Quality / Imputation")}</p>
                <p>
                  {t("Consideración de marca imputada", "Brand Consideration imputed")}:{" "}
                  <span className="font-semibold text-tinta">
                    {publishStatus.consideration_imputation.imputed_rows ?? 0}/
                    {publishStatus.consideration_imputation.total_rows ?? 0}
                  </span>{" "}
                  ({publishStatus.consideration_imputation.imputed_pct ?? 0}%)
                </p>
                <div className="flex flex-wrap gap-2">
                  <span className="border border-filete px-2 py-0.5">
                    {t("categoría", "category")}: {publishStatus.consideration_imputation.levels?.category ?? 0}
                  </span>
                  <span className="border border-filete px-2 py-0.5">
                    subsector: {publishStatus.consideration_imputation.levels?.subsector ?? 0}
                  </span>
                  <span className="border border-filete px-2 py-0.5">
                    sector: {publishStatus.consideration_imputation.levels?.sector ?? 0}
                  </span>
                  <span className="border border-filete px-2 py-0.5">
                    {t("global", "global")}: {publishStatus.consideration_imputation.levels?.global ?? 0}
                  </span>
                </div>
                <p>
                  {t("compra > consideración (post)", "purchase > consideration (post)")}:{" "}
                  <span className="font-semibold text-tinta">
                    {publishStatus.consideration_imputation.post_purchase_gt_consideration_pct ?? "n/a"}%
                  </span>
                </p>
                {(publishStatus.consideration_imputation.warnings || []).length > 0 && (
                  <p className="text-terracota">
                    {t(
                      "Atención: se detectaron anomalías de categoría/estudio en compra vs consideración.",
                      "Warning: detected category/study anomalies in purchase vs consideration."
                    )}
                  </p>
                )}
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <button
                className="h-11 bg-marca px-[18px] text-sm font-medium text-white hover:bg-tinta disabled:opacity-60"
                onClick={() => handlePublish(false)}
                type="button"
                disabled={!canMutate}
              >
                {t("Construir / publicar", "Build / Publish")}
              </button>
              <button
                className="h-11 border border-borde bg-white px-4 text-sm font-medium text-marca hover:border-marca disabled:opacity-60"
                onClick={() => handlePublish(true)}
                type="button"
                disabled={!canMutate}
              >
                {t("Reconstruir (forzar)", "Rebuild (force)")}
              </button>
            </div>
            <button
              className="h-11 self-start text-sm font-medium text-marca underline decoration-liquen underline-offset-4"
              onClick={() => setShowPublishDetails((prev) => !prev)}
              type="button"
            >
              {showPublishDetails ? t("Ocultar", "Hide") : t("Detalles de la última construcción", "Last build details")}
            </button>
            {showPublishDetails && publishDetails && (
              <pre className="max-h-48 overflow-auto bg-grafito p-3 text-[10px] text-white">
                {formatJson(publishDetails, lang)}
              </pre>
            )}
          </div>
        </aside>

        <section className="space-y-6">
          <div className="main-surface p-6">
            <div className="flex w-fit max-w-full flex-wrap divide-x divide-filete border border-borde" role="tablist">
              <button
                role="tab"
                aria-selected={activeTab === "questions"}
                className={`min-h-[44px] px-4 text-sm font-medium ${
                  activeTab === "questions"
                    ? "bg-marca text-white"
                    : "bg-white text-tinta hover:bg-niebla"
                }`}
                onClick={() => setActiveTab("questions")}
                type="button"
              >
                {t("Preguntas", "Questions")}
              </button>
              <button
                role="tab"
                aria-selected={activeTab === "builder"}
                className={`min-h-[44px] px-4 text-sm font-medium ${
                  activeTab === "builder"
                    ? "bg-marca text-white"
                    : "bg-white text-tinta hover:bg-niebla"
                }`}
                onClick={() => setActiveTab("builder")}
                type="button"
              >
                {t("Constructor de reglas", "Rule Builder")}
              </button>
              <button
                role="tab"
                aria-selected={activeTab === "mapper"}
                className={`min-h-[44px] px-4 text-sm font-medium ${
                  activeTab === "mapper"
                    ? "bg-marca text-white"
                    : "bg-white text-tinta hover:bg-niebla"
                }`}
                onClick={() => setActiveTab("mapper")}
                type="button"
              >
                {t("Mapeo de preguntas", "Question Mapper")}
              </button>
              <button
                role="tab"
                aria-selected={activeTab === "advanced"}
                className={`min-h-[44px] px-4 text-sm font-medium ${
                  activeTab === "advanced"
                    ? "bg-marca text-white"
                    : "bg-white text-tinta hover:bg-niebla"
                }`}
                onClick={() => setActiveTab("advanced")}
                type="button"
              >
                {t("JSON avanzado", "Advanced JSON")}
              </button>
            </div>
          </div>

          {activeTab === "questions" && (
            <div className="main-surface p-6">
              <div className="flex items-center justify-between">
                <h3 className="m-0 text-2xl font-medium leading-tight tracking-[-0.01em]">{t("Preguntas", "Questions")}</h3>
                <span className="text-xs text-gris">{actionStateLabel(questionsState, lang)}</span>
              </div>
              <div className="mt-4 space-y-3 text-sm">
                {filteredQuestions.length === 0 ? (
                  <p className="m-0 font-serif text-sm text-gris">{t("Ninguna pregunta coincide con los filtros actuales.", "No questions match the current filters.")}</p>
                ) : (
                  filteredQuestions.map((item) => (
                    <div
                      key={item.var_code}
                      className="flex flex-col gap-2 border border-filete bg-white p-4"
                    >
                      <div className="flex items-center justify-between">
                        <p className="text-xs text-gris">{item.var_code}</p>
                        <div className="flex items-center gap-2 text-[10px]">
                          <span
                            className={`px-2 py-0.5 ${
                              item.stage_mapped
                                ? "bg-niebla text-marca"
                                : "bg-humo text-gris"
                            }`}
                          >
                            {t("Etapa", "Stage")}: {stageLabel(item.mapped_stage, lang)}
                          </span>
                          <span
                            className={`px-2 py-0.5 ${
                              item.brand_mapped
                                ? "bg-niebla text-marca"
                                : "bg-humo text-gris"
                            }`}
                          >
                            {t("Marca", "Brand")}: {item.brand_mapped ? item.mapped_brand_example || "ok" : "--"}
                          </span>
                          <span
                            className={`px-2 py-0.5 ${
                              item.touchpoint_mapped
                                ? "bg-niebla text-marca"
                                : "bg-humo text-gris"
                            }`}
                          >
                            Touchpoint: {item.mapped_touchpoint || "--"}
                          </span>
                        </div>
                      </div>
                      <p className="text-sm text-tinta">
                        {item.question_text || t("(sin texto de pregunta)", "(no question text)")}
                      </p>
                      <p className="text-xs text-gris">
                        {item.value_preview
                          ? `${t("Valores", "Values")}: ${
                              item.value_preview.top_values.length
                                ? item.value_preview.top_values
                                    .map((value) => `${value.value} (${value.count})`)
                                    .join(", ")
                                : "n/a"
                            } | distinct=${item.value_preview.distinct}`
                          : `${t("Valores", "Values")}: n/a`}
                      </p>
                      <button
                        className="self-start min-h-[44px] text-sm font-medium text-marca underline decoration-liquen underline-offset-4"
                        onClick={() => handleUseAsPattern(item)}
                        type="button"
                      >
                        {t("Usar como patrón", "Use as pattern")}
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {activeTab === "mapper" && (
            <div className="grid gap-6 lg:grid-cols-[2.2fr_1fr]">
              <div className="main-surface p-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="m-0 text-2xl font-medium leading-tight tracking-[-0.01em]">{t("Mapeo de preguntas", "Question Mapper")}</h3>
                    <p className="m-0 mt-1 font-serif text-sm text-gris">
                      {t(
                        "Los mapeos manuales se conservan; las sugerencias de reglas solo llenan vacíos.",
                        "Manual mappings are preserved; rule suggestions fill blanks only."
                      )}
                    </p>
                  </div>
                  <button
                    className="h-11 bg-marca px-[18px] text-sm font-medium text-white hover:bg-tinta disabled:opacity-60"
                    onClick={handleApplySuggestions}
                    type="button"
                    disabled={!canMutate || questionMapBusy}
                  >
                    {questionMapBusy ? t("Guardando…", "Saving...") : t("Aplicar sugerencias (llenar vacíos)", "Apply suggestions (fill blanks)")}
                  </button>
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-3 text-xs">
                  <input
                    className="w-56 h-11 border border-borde bg-white px-3 text-sm outline-none focus-visible:border-marca"
                    placeholder={t("Buscar preguntas…", "Search questions...")}
                    value={questionMapSearch}
                    onChange={(event) => setQuestionMapSearch(event.target.value)}
                  />
                  <label className="flex items-center gap-2 text-xs text-gris">
                    <input
                      checked={questionMapUnmappedOnly}
                      onChange={(event) => setQuestionMapUnmappedOnly(event.target.checked)}
                      type="checkbox"
                    />
                    {t("Solo sin mapear", "Unmapped only")}
                  </label>
                  <span className="text-xs text-gris">{t("Estado", "Status")}: {actionStateLabel(questionMapState, lang)}</span>
                  {questionMapBusy && <span className="text-xs font-medium text-gris">{t("Guardando…", "Saving…")}</span>}
                </div>

                <div className="mt-4 flex flex-wrap gap-3 border border-filete bg-white p-3 text-xs">
                  <div className="flex items-center gap-2">
                    <select
                      className="h-11 border border-borde bg-white px-3 text-sm outline-none focus-visible:border-marca"
                      value={bulkStage}
                      onChange={(event) => setBulkStage(event.target.value)}
                    >
                      <option value="">{t("Etapa…", "Stage...")}</option>
                      {STAGES.filter((stage) => stage.value !== "none").map((stage) => (
                        <option key={stage.value} value={stage.value}>
                          {stage.label[lang]}
                        </option>
                      ))}
                    </select>
                    <button
                      className="h-11 border border-borde bg-white px-4 text-sm font-medium text-marca hover:border-marca disabled:opacity-60"
                      onClick={() =>
                        handleBulkUpdate(
                          { stage: "manual" },
                          { stage: bulkStage || null }
                        )
                      }
                      type="button"
                      disabled={!canMutate || questionMapBusy}
                    >
                      {t("Aplicar etapa", "Apply Stage")}
                    </button>
                    <button
                      className="h-11 border border-borde bg-white px-4 text-sm font-medium text-marca hover:border-marca disabled:opacity-60"
                      onClick={() => handleBulkUpdate({ stage: "clear" }, { stage: null })}
                      type="button"
                      disabled={!canMutate || questionMapBusy}
                    >
                      {t("Quitar etapa", "Clear Stage")}
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      className="h-11 border border-borde bg-white px-3 text-sm outline-none focus-visible:border-marca"
                      placeholder={t("Marca", "Brand")}
                      value={bulkBrand}
                      onChange={(event) => setBulkBrand(event.target.value)}
                    />
                    <button
                      className="h-11 border border-borde bg-white px-4 text-sm font-medium text-marca hover:border-marca disabled:opacity-60"
                      onClick={() =>
                        handleBulkUpdate(
                          { brand: "manual" },
                          { brand_value: bulkBrand || null }
                        )
                      }
                      type="button"
                      disabled={!canMutate || questionMapBusy}
                    >
                      {t("Aplicar marca", "Apply Brand")}
                    </button>
                    <button
                      className="h-11 border border-borde bg-white px-4 text-sm font-medium text-marca hover:border-marca disabled:opacity-60"
                      onClick={() => handleBulkUpdate({ brand: "clear" }, { brand_value: null })}
                      type="button"
                      disabled={!canMutate || questionMapBusy}
                    >
                      {t("Quitar marca", "Clear Brand")}
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      className="h-11 border border-borde bg-white px-3 text-sm outline-none focus-visible:border-marca"
                      placeholder="Touchpoint"
                      value={bulkTouchpoint}
                      onChange={(event) => setBulkTouchpoint(event.target.value)}
                    />
                    <button
                      className="h-11 border border-borde bg-white px-4 text-sm font-medium text-marca hover:border-marca disabled:opacity-60"
                      onClick={() =>
                        handleBulkUpdate(
                          { touchpoint: "manual" },
                          { touchpoint_value: bulkTouchpoint || null }
                        )
                      }
                      type="button"
                      disabled={!canMutate || questionMapBusy}
                    >
                      {t("Aplicar touchpoint", "Apply Touchpoint")}
                    </button>
                    <button
                      className="h-11 border border-borde bg-white px-4 text-sm font-medium text-marca hover:border-marca disabled:opacity-60"
                      onClick={() =>
                        handleBulkUpdate({ touchpoint: "clear" }, { touchpoint_value: null })
                      }
                      type="button"
                      disabled={!canMutate || questionMapBusy}
                    >
                      {t("Quitar touchpoint", "Clear Touchpoint")}
                    </button>
                  </div>
                </div>

                <div className="mt-4 max-h-[520px] overflow-auto border border-filete">
                  <table className="w-full border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-filete bg-white text-left">
                        <th className="px-3 py-2">
                          <input
                            type="checkbox"
                            checked={
                              questionMapRows.length > 0 &&
                              questionMapSelection.size === questionMapRows.length
                            }
                            onChange={(event) => handleSelectAllQuestionMap(event.target.checked)}
                          />
                        </th>
                        <th className="px-3 py-2">Var</th>
                        <th className="px-3 py-2">{t("Pregunta", "Question")}</th>
                        <th className="px-3 py-2">{t("Etapa", "Stage")}</th>
                        <th className="px-3 py-2">{t("Marca", "Brand")}</th>
                        <th className="px-3 py-2">Touchpoint</th>
                      </tr>
                    </thead>
                    <tbody>
                      {questionMapRows.map((row) => (
                        <tr
                          key={row.var_code}
                          className="border-b border-filete hover:bg-humo"
                          onClick={() => handlePreview(row)}
                        >
                          <td className="px-3 py-2">
                            <input
                              type="checkbox"
                              checked={questionMapSelection.has(row.var_code)}
                              onChange={(event) =>
                                handleToggleQuestionMapRow(row.var_code, event.target.checked)
                              }
                            />
                          </td>
                          <td className="px-3 py-2 text-gris">{row.var_code}</td>
                          <td className="px-3 py-2">{row.question_text || "--"}</td>
                          <td className="px-3 py-2">
                            <span className="bg-niebla px-2 py-0.5 text-[10px] text-marca">
                              {stageLabel(String(row.stage || ""), lang)}
                            </span>
                            <span className="ml-2 text-[10px] text-gris">
                              {row.source_stage || t("vacío", "empty")}
                            </span>
                          </td>
                          <td className="px-3 py-2">
                            <span className="bg-niebla px-2 py-0.5 text-[10px] text-marca">
                              {row.brand_value || "--"}
                            </span>
                            <span className="ml-2 text-[10px] text-gris">
                              {row.source_brand || t("vacío", "empty")}
                            </span>
                          </td>
                          <td className="px-3 py-2">
                            <span className="bg-niebla px-2 py-0.5 text-[10px] text-marca">
                              {row.touchpoint_value || "--"}
                            </span>
                            <span className="ml-2 text-[10px] text-gris">
                              {row.source_touchpoint || t("vacío", "empty")}
                            </span>
                          </td>
                        </tr>
                      ))}
                      {questionMapRows.length === 0 && (
                        <tr>
                          <td className="px-3 py-4 text-center text-gris" colSpan={6}>
                            {t("Aún no hay filas en el mapeo de preguntas.", "No question map rows yet.")}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="main-surface p-6 space-y-3">
                <h4 className="m-0 text-xl font-medium">{t("Vista previa de valores", "Value Preview")}</h4>
                {previewRow ? (
                  <>
                    <p className="text-xs text-gris">{previewRow.var_code}</p>
                    <p className="text-sm">{previewRow.question_text || "--"}</p>
                    <div className="border border-filete bg-white p-3 text-xs text-gris">
                      {previewItems || t("No hay valores disponibles.", "No values available.")}
                    </div>
                  </>
                ) : (
                  <p className="text-xs text-gris">{t("Selecciona una fila para ver sus valores.", "Select a row to preview values.")}</p>
                )}
              </div>
            </div>
          )}

          {activeTab === "builder" && (
            <div className="space-y-6">
              <div className="main-surface p-6 space-y-4">
                <h3 className="m-0 text-2xl font-medium leading-tight tracking-[-0.01em]">{t("Regla de etapa", "Stage Rule")}</h3>
                <div>
                  <p className="text-xs text-gris">{t("Nombre de la regla (id)", "Rule name (id)")}</p>
                  <input
                    className="mt-2 w-full h-11 border border-borde bg-white px-3 text-sm outline-none focus-visible:border-marca"
                    value={stageForm.id}
                    onChange={(event) =>
                      setStageForm((prev) => ({ ...prev, id: event.target.value }))
                    }
                    placeholder="stage_awareness_001"
                  />
                </div>
                <div className="grid gap-3 md:grid-cols-2">
                  <div>
                    <p className="text-xs text-gris">{t("Etapa", "Stage")}</p>
                    <select
                      className="mt-2 w-full h-11 border border-borde bg-white px-3 text-sm outline-none focus-visible:border-marca"
                      value={stageForm.stage}
                      onChange={(event) =>
                        setStageForm((prev) => ({ ...prev, stage: event.target.value }))
                      }
                    >
                      {STAGES.map((stage) => (
                        <option key={stage.value} value={stage.value}>
                          {stage.label[lang]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <p className="text-xs text-gris">{t("Prioridad", "Priority")}</p>
                    <input
                      className="mt-2 w-full h-11 border border-borde bg-white px-3 text-sm outline-none focus-visible:border-marca"
                      type="number"
                      value={stageForm.priority}
                      onChange={(event) =>
                        setStageForm((prev) => ({
                          ...prev,
                          priority: Number(event.target.value),
                        }))
                      }
                    />
                  </div>
                </div>
                <div>
                  <p className="text-xs text-gris">{t("Regex del texto de la pregunta", "Question text regex")}</p>
                  <input
                    className="mt-2 w-full h-11 border border-borde bg-white px-3 text-sm outline-none focus-visible:border-marca"
                    value={stageForm.question_text_regex}
                    onChange={(event) =>
                      setStageForm((prev) => ({
                        ...prev,
                        question_text_regex: event.target.value,
                      }))
                    }
                  />
                </div>
                <div>
                  <p className="text-xs text-gris">{t("Regex del var_code (opcional)", "Var code regex (optional)")}</p>
                  <input
                    className="mt-2 w-full h-11 border border-borde bg-white px-3 text-sm outline-none focus-visible:border-marca"
                    value={stageForm.var_code_regex}
                    onChange={(event) =>
                      setStageForm((prev) => ({ ...prev, var_code_regex: event.target.value }))
                    }
                  />
                </div>
                <button
                  className="h-11 bg-marca px-[18px] text-sm font-medium text-white hover:bg-tinta disabled:opacity-60"
                  onClick={handleAddStageRule}
                  type="button"
                >
                  {editingRule?.type === "stage" ? t("Actualizar regla de etapa", "Update Stage Rule") : t("Agregar/actualizar regla de etapa", "Add/Update Stage Rule")}
                </button>
                {editingRule?.type === "stage" && (
                  <button
                    className="h-11 border border-borde bg-white px-4 text-sm font-medium text-marca hover:border-marca disabled:opacity-60"
                    onClick={handleCancelEdit}
                    type="button"
                  >
                    {t("Cancelar edición", "Cancel edit")}
                  </button>
                )}
              </div>

              <div className="main-surface p-6 space-y-4">
                <h3 className="m-0 text-2xl font-medium leading-tight tracking-[-0.01em]">{t("Extracción de marcas", "Brand Extraction")}</h3>
                <div>
                  <p className="text-xs text-gris">{t("Nombre de la regla (id)", "Rule name (id)")}</p>
                  <input
                    className="mt-2 w-full h-11 border border-borde bg-white px-3 text-sm outline-none focus-visible:border-marca"
                    value={brandForm.id}
                    onChange={(event) =>
                      setBrandForm((prev) => ({ ...prev, id: event.target.value }))
                    }
                    placeholder="brand_extractor_001"
                  />
                </div>
                <div>
                  <p className="text-xs text-gris">{t("Aplica si la pregunta coincide con el regex", "Applies if question regex")}</p>
                  <input
                    className="mt-2 w-full h-11 border border-borde bg-white px-3 text-sm outline-none focus-visible:border-marca"
                    value={brandForm.applies_if_question_text_regex}
                    onChange={(event) =>
                      setBrandForm((prev) => ({
                        ...prev,
                        applies_if_question_text_regex: event.target.value,
                      }))
                    }
                  />
                </div>
                <div>
                  <p className="text-xs text-gris">{t("Modo", "Mode")}</p>
                  <select
                    className="mt-2 w-full h-11 border border-borde bg-white px-3 text-sm outline-none focus-visible:border-marca"
                    value={brandForm.mode}
                    onChange={(event) => {
                      const mode = event.target.value as BrandExtractorForm["mode"];
                      setBrandForm((prev) => {
                        if (mode === "start") {
                          return { ...prev, mode, extract_regex: "^\\s*(.+?)\\s*[-:]" };
                        }
                        if (mode === "end") {
                          return { ...prev, mode, extract_regex: "\\?\\s*(.+)$" };
                        }
                        if (mode === "between") {
                          return { ...prev, mode };
                        }
                        return { ...prev, mode };
                      });
                    }}
                  >
                    <option value="end">{t("Final de la pregunta", "End of question")}</option>
                    <option value="start">{t("Inicio de la pregunta", "Start of question")}</option>
                    <option value="between">{t("Entre delimitadores", "Between delimiters")}</option>
                    <option value="regex">{t("Regex personalizado", "Custom regex")}</option>
                  </select>
                </div>
                {brandForm.mode === "between" && (
                  <div className="space-y-3">
                    <div>
                      <p className="text-xs text-gris">{t("Regex del delimitador izquierdo", "Left delimiter regex")}</p>
                      <input
                        className="mt-2 w-full h-11 border border-borde bg-white px-3 text-sm outline-none focus-visible:border-marca"
                        value={brandForm.between_left}
                        onChange={(event) =>
                          setBrandForm((prev) => ({
                            ...prev,
                            between_left: event.target.value,
                          }))
                        }
                      />
                    </div>
                    <div>
                      <p className="text-xs text-gris">{t("Regex del delimitador derecho", "Right delimiter regex")}</p>
                      <input
                        className="mt-2 w-full h-11 border border-borde bg-white px-3 text-sm outline-none focus-visible:border-marca"
                        value={brandForm.between_right}
                        onChange={(event) =>
                          setBrandForm((prev) => ({
                            ...prev,
                            between_right: event.target.value,
                          }))
                        }
                      />
                    </div>
                    <p className="text-[11px] text-gris">
                      {t("Vista previa", "Preview")}: {buildBetweenRegex(brandForm.between_left, brandForm.between_right)}
                    </p>
                  </div>
                )}
                <div className="grid gap-3 md:grid-cols-[2fr_1fr]">
                  <div>
                    <p className="text-xs text-gris">{t("Regex de extracción", "Extract regex")}</p>
                    <input
                      className="mt-2 w-full h-11 border border-borde bg-white px-3 text-sm outline-none focus-visible:border-marca"
                      value={brandForm.extract_regex}
                      onChange={(event) =>
                        setBrandForm((prev) => ({ ...prev, extract_regex: event.target.value }))
                      }
                    />
                  </div>
                  <div>
                    <p className="text-xs text-gris">{t("Grupo", "Group")}</p>
                    <input
                      className="mt-2 w-full h-11 border border-borde bg-white px-3 text-sm outline-none focus-visible:border-marca"
                      type="number"
                      value={brandForm.extract_group}
                      onChange={(event) =>
                        setBrandForm((prev) => ({
                          ...prev,
                          extract_group: Number(event.target.value),
                        }))
                      }
                    />
                  </div>
                </div>
                <label className="flex items-center gap-2 text-xs text-gris">
                  <input
                    checked={brandForm.normalize}
                    onChange={(event) =>
                      setBrandForm((prev) => ({ ...prev, normalize: event.target.checked }))
                    }
                    type="checkbox"
                  />
                  {t("Normalizar nombres de marca", "Normalize brand labels")}
                </label>
                <button
                  className="h-11 bg-marca px-[18px] text-sm font-medium text-white hover:bg-tinta disabled:opacity-60"
                  onClick={handleAddBrandExtractor}
                  type="button"
                >
                  {editingRule?.type === "brand" ? t("Actualizar extractor de marca", "Update Brand Extractor") : t("Agregar/actualizar extractor de marca", "Add/Update Brand Extractor")}
                </button>
                {editingRule?.type === "brand" && (
                  <button
                    className="h-11 border border-borde bg-white px-4 text-sm font-medium text-marca hover:border-marca disabled:opacity-60"
                    onClick={handleCancelEdit}
                    type="button"
                  >
                    {t("Cancelar edición", "Cancel edit")}
                  </button>
                )}
              </div>

              <div className="main-surface p-6 space-y-4">
                <h3 className="m-0 text-2xl font-medium leading-tight tracking-[-0.01em]">{t("Reglas de touchpoints", "Touchpoint Rules")}</h3>
                <div>
                  <p className="text-xs text-gris">{t("Nombre de la regla (id)", "Rule name (id)")}</p>
                  <input
                    className="mt-2 w-full h-11 border border-borde bg-white px-3 text-sm outline-none focus-visible:border-marca"
                    value={touchpointForm.id}
                    onChange={(event) =>
                      setTouchpointForm((prev) => ({ ...prev, id: event.target.value }))
                    }
                    placeholder="tp_facebook"
                  />
                </div>
                <div>
                  <p className="text-xs text-gris">{t("Nombre del touchpoint", "Touchpoint label")}</p>
                  <input
                    className="mt-2 w-full h-11 border border-borde bg-white px-3 text-sm outline-none focus-visible:border-marca"
                    value={touchpointForm.touchpoint}
                    onChange={(event) =>
                      setTouchpointForm((prev) => ({ ...prev, touchpoint: event.target.value }))
                    }
                    placeholder="Facebook"
                  />
                </div>
                <div>
                  <p className="text-xs text-gris">{t("Regex del texto de la pregunta", "Question text regex")}</p>
                  <input
                    className="mt-2 w-full h-11 border border-borde bg-white px-3 text-sm outline-none focus-visible:border-marca"
                    value={touchpointForm.question_regex}
                    onChange={(event) =>
                      setTouchpointForm((prev) => ({
                        ...prev,
                        question_regex: event.target.value,
                      }))
                    }
                  />
                </div>
                <div>
                  <p className="text-xs text-gris">{t("Regex del var_code (opcional)", "Var code regex (optional)")}</p>
                  <input
                    className="mt-2 w-full h-11 border border-borde bg-white px-3 text-sm outline-none focus-visible:border-marca"
                    value={touchpointForm.var_code_regex}
                    onChange={(event) =>
                      setTouchpointForm((prev) => ({
                        ...prev,
                        var_code_regex: event.target.value,
                      }))
                    }
                  />
                </div>
                <div>
                  <p className="text-xs text-gris">{t("Prioridad", "Priority")}</p>
                  <input
                    className="mt-2 w-full h-11 border border-borde bg-white px-3 text-sm outline-none focus-visible:border-marca"
                    type="number"
                    value={touchpointForm.priority}
                    onChange={(event) =>
                      setTouchpointForm((prev) => ({
                        ...prev,
                        priority: Number(event.target.value),
                      }))
                    }
                  />
                </div>
                <button
                  className="h-11 bg-marca px-[18px] text-sm font-medium text-white hover:bg-tinta disabled:opacity-60"
                  onClick={handleAddTouchpointRule}
                  type="button"
                >
                  {editingRule?.type === "touchpoint"
                    ? t("Actualizar regla de touchpoint", "Update Touchpoint Rule")
                    : t("Agregar/actualizar regla de touchpoint", "Add/Update Touchpoint Rule")}
                </button>
                {editingRule?.type === "touchpoint" && (
                  <button
                    className="h-11 border border-borde bg-white px-4 text-sm font-medium text-marca hover:border-marca disabled:opacity-60"
                    onClick={handleCancelEdit}
                    type="button"
                  >
                    {t("Cancelar edición", "Cancel edit")}
                  </button>
                )}
              </div>

              <div className="main-surface p-6 space-y-4">
                <h3 className="m-0 text-2xl font-medium leading-tight tracking-[-0.01em]">{t("Regla de exclusión", "Ignore Rule")}</h3>
                <div>
                  <p className="text-xs text-gris">{t("Regex del texto de la pregunta", "Question text regex")}</p>
                  <input
                    className="mt-2 w-full h-11 border border-borde bg-white px-3 text-sm outline-none focus-visible:border-marca"
                    value={ignoreForm.question_text_regex}
                    onChange={(event) =>
                      setIgnoreForm((prev) => ({
                        ...prev,
                        question_text_regex: event.target.value,
                      }))
                    }
                  />
                </div>
                <div>
                  <p className="text-xs text-gris">{t("Regex del var_code", "Var code regex")}</p>
                  <input
                    className="mt-2 w-full h-11 border border-borde bg-white px-3 text-sm outline-none focus-visible:border-marca"
                    value={ignoreForm.var_code_regex}
                    onChange={(event) =>
                      setIgnoreForm((prev) => ({
                        ...prev,
                        var_code_regex: event.target.value,
                      }))
                    }
                  />
                </div>
                <button
                  className="h-11 bg-marca px-[18px] text-sm font-medium text-white hover:bg-tinta disabled:opacity-60"
                  onClick={handleAddIgnoreRule}
                  type="button"
                >
                  {editingRule?.type === "ignore" ? t("Actualizar regla de exclusión", "Update Ignore Rule") : t("Agregar regla de exclusión", "Add Ignore Rule")}
                </button>
                {editingRule?.type === "ignore" && (
                  <button
                    className="h-11 border border-borde bg-white px-4 text-sm font-medium text-marca hover:border-marca disabled:opacity-60"
                    onClick={handleCancelEdit}
                    type="button"
                  >
                    {t("Cancelar edición", "Cancel edit")}
                  </button>
                )}
              </div>

              <div className="main-surface p-6 space-y-4">
                <h3 className="m-0 text-2xl font-medium leading-tight tracking-[-0.01em]">{t("Vista previa de reglas", "Rules Preview")}</h3>
                <div className="space-y-3 text-xs">
                  <div>
                    <p className="text-xs font-semibold text-gris">{t("Reglas de etapa", "Stage Rules")}</p>
                    <div className="mt-2 space-y-2">
                      {rulesPayload?.stage_rules?.map((rule) => (
                        <div
                          key={String(rule.id)}
                          className="flex items-center justify-between border border-filete bg-white px-3 py-2"
                        >
                          <div>
                            <p className="text-tinta">{String(rule.id)}</p>
                            <p className="text-gris">
                              {stageLabel(String(rule.stage), lang)} - {String(rule.question_text_regex || "-")}
                            </p>
                          </div>
                          <div className="flex items-center gap-3">
                            <button
                              className="min-h-[44px] px-3 text-sm font-medium text-marca underline decoration-liquen underline-offset-4"
                              onClick={() => handleEditRule("stage", rule)}
                              type="button"
                            >
                              {t("Editar", "Edit")}
                            </button>
                            <button
                              className="min-h-[44px] px-3 text-sm font-medium text-terracota underline decoration-terracota/40 underline-offset-4"
                              onClick={() => handleDeleteRule("stage", String(rule.id))}
                              type="button"
                            >
                              {t("Eliminar", "Delete")}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-gris">{t("Extractores de marca", "Brand Extractors")}</p>
                    <div className="mt-2 space-y-2">
                      {rulesPayload?.brand_extractors?.map((rule) => (
                        <div
                          key={String(rule.id)}
                          className="flex items-center justify-between border border-filete bg-white px-3 py-2"
                        >
                          <div>
                            <p className="text-tinta">{String(rule.id)}</p>
                            <p className="text-gris">
                              {String(
                                rule.applies_if_question_regex || rule.applies_if_question_text_regex || "-"
                              )}
                            </p>
                            <p className="text-[10px] text-gris">
                              {t("Modo", "Mode")}: {String(rule.mode || "regex")}
                            </p>
                          </div>
                          <div className="flex items-center gap-3">
                            <button
                              className="min-h-[44px] px-3 text-sm font-medium text-marca underline decoration-liquen underline-offset-4"
                              onClick={() => handleEditRule("brand", rule)}
                              type="button"
                            >
                              {t("Editar", "Edit")}
                            </button>
                            <button
                              className="min-h-[44px] px-3 text-sm font-medium text-terracota underline decoration-terracota/40 underline-offset-4"
                              onClick={() => handleDeleteRule("brand", String(rule.id))}
                              type="button"
                            >
                              {t("Eliminar", "Delete")}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-gris">{t("Reglas de touchpoints", "Touchpoint Rules")}</p>
                    <div className="mt-2 space-y-2">
                      {(rulesPayload?.touchpoint_rules || []).map((rule) => (
                        <div
                          key={String(rule.id)}
                          className="flex items-center justify-between border border-filete bg-white px-3 py-2"
                        >
                          <div>
                            <p className="text-tinta">{String(rule.id)}</p>
                            <p className="text-gris">
                              {String(rule.touchpoint || "-")} ·{" "}
                              {String(rule.question_regex || rule.question_text_regex || "-")}
                            </p>
                          </div>
                          <div className="flex items-center gap-3">
                            <button
                              className="min-h-[44px] px-3 text-sm font-medium text-marca underline decoration-liquen underline-offset-4"
                              onClick={() => handleEditRule("touchpoint", rule)}
                              type="button"
                            >
                              {t("Editar", "Edit")}
                            </button>
                            <button
                              className="min-h-[44px] px-3 text-sm font-medium text-terracota underline decoration-terracota/40 underline-offset-4"
                              onClick={() => handleDeleteRule("touchpoint", String(rule.id))}
                              type="button"
                            >
                              {t("Eliminar", "Delete")}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-gris">{t("Reglas de exclusión", "Ignore Rules")}</p>
                    <div className="mt-2 space-y-2">
                      {rulesPayload?.ignore_rules?.map((rule) => (
                        <div
                          key={String(rule.id)}
                          className="flex items-center justify-between border border-filete bg-white px-3 py-2"
                        >
                          <div>
                            <p className="text-tinta">{String(rule.id)}</p>
                            <p className="text-gris">
                              {String(rule.question_text_regex || "-")}
                            </p>
                          </div>
                          <div className="flex items-center gap-3">
                            <button
                              className="min-h-[44px] px-3 text-sm font-medium text-marca underline decoration-liquen underline-offset-4"
                              onClick={() => handleEditRule("ignore", rule)}
                              type="button"
                            >
                              {t("Editar", "Edit")}
                            </button>
                            <button
                              className="min-h-[44px] px-3 text-sm font-medium text-terracota underline decoration-terracota/40 underline-offset-4"
                              onClick={() => handleDeleteRule("ignore", String(rule.id))}
                              type="button"
                            >
                              {t("Eliminar", "Delete")}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              <div className="main-surface p-6 space-y-4">
                <div className="flex flex-wrap gap-3">
                  <button
                    className="h-11 border border-borde bg-white px-4 text-sm font-medium text-marca hover:border-marca disabled:opacity-60"
                    onClick={handleSaveRules}
                    type="button"
                    disabled={!canMutate}
                  >
                    {t("Guardar reglas", "Save Rules")}
                  </button>
                  <button
                    className="h-11 bg-marca px-[18px] text-sm font-medium text-white hover:bg-tinta disabled:opacity-60"
                    onClick={handleRunRules}
                    type="button"
                    disabled={!canMutate || !selectedStudyId}
                  >
                    {t("Ejecutar reglas → generar mapeo", "Run Rules → Generate Mapping")}
                  </button>
                </div>
                {runState === "success" && (
                  <p className="text-xs text-marca">{t("Reglas aplicadas correctamente.", "Rules applied successfully.")}</p>
                )}
                {runState === "error" && (
                  <p className="text-xs text-terracota">{t("Falló la ejecución de reglas. Revisa los detalles.", "Rules run failed. Check details.")}</p>
                )}
              </div>
            </div>
          )}

          {activeTab === "advanced" && (
            <div className="main-surface p-6 space-y-4">
              <h3 className="m-0 text-2xl font-medium leading-tight tracking-[-0.01em]">{t("JSON de reglas (avanzado)", "Rules JSON (Advanced)")}</h3>
              <textarea
                className="min-h-[260px] w-full border border-borde bg-white p-3 font-mono text-xs outline-none focus-visible:border-marca"
                value={rulesJson}
                onChange={(event) => setRulesJson(event.target.value)}
              />
              {rulesError && <p className="text-xs text-terracota">{rulesError}</p>}
              <div className="flex flex-wrap gap-3">
                <button
                  className="h-11 border border-borde bg-white px-4 text-sm font-medium text-marca hover:border-marca disabled:opacity-60"
                  onClick={handleReloadRules}
                  type="button"
                >
                  {t("Recargar reglas", "Reload rules")}
                </button>
                <button
                  className="h-11 bg-marca px-[18px] text-sm font-medium text-white hover:bg-tinta disabled:opacity-60"
                  onClick={handleSaveRules}
                  type="button"
                  disabled={!canMutate}
                >
                  {t("Guardar reglas", "Save rules")}
                </button>
              </div>
            </div>
          )}

          <JourneyDataValidationTables />

          <div className="main-surface p-6 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="m-0 text-2xl font-medium leading-tight tracking-[-0.01em]">{t("Última respuesta", "Last Response")}</h3>
              <button
                className="h-11 self-start text-sm font-medium text-marca underline decoration-liquen underline-offset-4"
                onClick={() => setShowDetails((prev) => !prev)}
                type="button"
              >
                {showDetails ? t("Ocultar", "Hide") : t("Detalles", "Details")}
              </button>
            </div>
            {showDetails && (
              <pre className="max-h-64 overflow-auto bg-grafito p-4 text-xs text-white">
                {formatJson(lastResponse || apiResult || runResult, lang)}
              </pre>
            )}
          </div>
        </section>
      </section>
    </main>
  );
}
