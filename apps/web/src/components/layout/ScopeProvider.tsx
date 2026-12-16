"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  getFilterDateOptionsDetailed,
  getFilterDemographicsOptionsDetailed,
  getFilterStudyOptionsDetailed,
  getFilterTaxonomyOptionsByViewDetailed,
  postFilterBrandOptionsDetailed,
} from "../../lib/api";
import {
  createManagedQuery,
  DEFAULT_SCOPE,
  MANAGED_KEYS,
  parseScopeFromQuery,
  type ScopeState,
} from "../../lib/scope-query";

export type StudyOption = {
  study_id: string;
  study_name?: string | null;
  sector?: string | null;
  subsector?: string | null;
  category?: string | null;
  market_sector?: string | null;
  market_subsector?: string | null;
  market_category?: string | null;
  market_source?: "rule" | "manual" | null;
  has_demographics?: boolean;
  has_date?: boolean;
};

export type TaxonomyItem = {
  sector: string;
  subsector: string;
  category: string;
};

export type DemographicOptions = {
  gender: string[];
  nse: string[];
  state: string[];
  age: { min: number | null; max: number | null };
};

export type DateOptions = {
  quarters: string[];
  min?: string | null;
  max?: string | null;
};

export type { ScopeState };

type ScopeContextValue = {
  scope: ScopeState;
  setScope: (partial: Partial<ScopeState>) => void;
  resetScope: () => void;
  studies: StudyOption[];
  taxonomyItems: TaxonomyItem[];
  demographics: DemographicOptions;
  dateOptions: DateOptions;
  optionsLoading: boolean;
  brands: string[];
  setTrackingBrandOptions: (brands: string[] | null) => void;
};

const ScopeContext = createContext<ScopeContextValue | null>(null);

export function ScopeProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const initializedRef = useRef(false);

  const [scope, setScopeState] = useState<ScopeState>(DEFAULT_SCOPE);
  const [studies, setStudies] = useState<StudyOption[]>([]);
  const [taxonomyItems, setTaxonomyItems] = useState<TaxonomyItem[]>([]);
  const [demographics, setDemographics] = useState<DemographicOptions>({
    gender: [],
    nse: [],
    state: [],
    age: { min: null, max: null },
  });
  const [dateOptions, setDateOptions] = useState<DateOptions>({ quarters: [] });
  const [optionsLoading, setOptionsLoading] = useState(false);
  const [brands, setBrands] = useState<string[]>([]);
  const [trackingBrandOptions, setTrackingBrandOptionsState] = useState<string[] | null>(null);
  const brandsCacheRef = useRef<Map<string, string[]>>(new Map());
  const brandsReqSeqRef = useRef(0);

  const selectedStudyIdsOrNull = useMemo<string[] | null>(() => {
    return scope.studyIds.length > 0 ? scope.studyIds : null;
  }, [scope.studyIds]);

  useEffect(() => {
    if (initializedRef.current) return;
    const parsed = parseScopeFromQuery(searchParams);
    setScopeState((prev) => ({ ...prev, ...parsed }));
    initializedRef.current = true;
  }, [searchParams]);

  useEffect(() => {
    const loadStaticOptions = async () => {
      setOptionsLoading(true);
      const [studyResult, taxonomyResult] = await Promise.all([
        getFilterStudyOptionsDetailed(),
        getFilterTaxonomyOptionsByViewDetailed(scope.taxonomyView),
      ]);
      if (studyResult.ok && studyResult.data) {
        const payload = studyResult.data as { items?: StudyOption[] };
        setStudies(Array.isArray(payload.items) ? payload.items : []);
      }
      if (taxonomyResult.ok && taxonomyResult.data) {
        const payload = taxonomyResult.data as { items?: TaxonomyItem[] };
        setTaxonomyItems(Array.isArray(payload.items) ? payload.items : []);
      }
      setOptionsLoading(false);
    };
    loadStaticOptions();
  }, [scope.taxonomyView]);

  useEffect(() => {
    const controller = new AbortController();
    const loadBrandOptions = async () => {
      if (pathname === "/tracking" && !scope.category) {
        setBrands([]);
        return;
      }
      const payload = {
        study_ids: selectedStudyIdsOrNull,
        sector: scope.sector,
        subsector: scope.subsector,
        category: scope.category,
        taxonomy_view: scope.taxonomyView,
        years: scope.years.length ? scope.years : null,
        gender: scope.gender.length ? scope.gender : null,
        nse: scope.nse.length ? scope.nse : null,
        state: scope.state.length ? scope.state : null,
        age_min: scope.ageMin,
        age_max: scope.ageMax,
        date_grain: scope.timeGranularity,
      };
      const cacheKey = JSON.stringify(payload);
      const cached = brandsCacheRef.current.get(cacheKey);
      if (cached) {
        setBrands(cached);
        return;
      }
      const seq = brandsReqSeqRef.current + 1;
      brandsReqSeqRef.current = seq;
      // Dedicated brand-options endpoint. It unions journey + touchpoint brands server
      // side, so the old "full touchpoints scan, then full journey scan as fallback"
      // pair (5.01 MB + 2.74 MB measured, everything discarded except row.brand) is gone.
      const result = await postFilterBrandOptionsDetailed(payload, {
        signal: controller.signal,
      });
      if (seq !== brandsReqSeqRef.current || controller.signal.aborted) {
        return;
      }

      if (!result.ok || !result.data || typeof result.data !== "object") {
        setBrands([]);
        return;
      }

      const responsePayload = result.data as { brands?: unknown };
      const nextBrands = Array.isArray(responsePayload.brands)
        ? Array.from(
            new Set(
              responsePayload.brands
                .map((brand) => (typeof brand === "string" ? brand.trim() : ""))
                .filter(Boolean)
            )
          ).sort((a, b) => a.localeCompare(b))
        : [];

      brandsCacheRef.current.set(cacheKey, nextBrands);
      setBrands(nextBrands);
    };
    const timer = window.setTimeout(() => {
      void loadBrandOptions();
    }, 220);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [
    pathname,
    selectedStudyIdsOrNull,
    scope.sector,
    scope.subsector,
    scope.category,
    scope.taxonomyView,
    scope.years,
    scope.gender,
    scope.nse,
    scope.state,
    scope.ageMin,
    scope.ageMax,
    scope.timeGranularity,
  ]);

  useEffect(() => {
    const loadVariableOptions = async () => {
      const [demoResult, dateResult] = await Promise.all([
        getFilterDemographicsOptionsDetailed(selectedStudyIdsOrNull),
        getFilterDateOptionsDetailed(selectedStudyIdsOrNull),
      ]);
      if (demoResult.ok && demoResult.data) {
        const payload = demoResult.data as DemographicOptions;
        setDemographics({
          gender: Array.isArray(payload.gender) ? payload.gender : [],
          nse: Array.isArray(payload.nse) ? payload.nse : [],
          state: Array.isArray(payload.state) ? payload.state : [],
          age: payload.age || { min: null, max: null },
        });
      }
      if (dateResult.ok && dateResult.data) {
        const payload = dateResult.data as DateOptions;
        setDateOptions({
          quarters: Array.isArray(payload.quarters) ? payload.quarters : [],
          min: payload.min ?? null,
          max: payload.max ?? null,
        });
      }
    };
    loadVariableOptions();
  }, [selectedStudyIdsOrNull]);

  useEffect(() => {
    if (!initializedRef.current) return;

    const existing = new URLSearchParams(searchParams.toString());
    MANAGED_KEYS.forEach((key) => existing.delete(key));
    const managed = createManagedQuery(scope);
    managed.forEach((value, key) => existing.set(key, value));

    const next = existing.toString();
    const current = searchParams.toString();
    if (next !== current) {
      router.replace(next ? `${pathname}?${next}` : pathname, { scroll: false });
    }
  }, [scope, router, pathname, searchParams]);

  const setScope = useCallback((partial: Partial<ScopeState>) => {
    setScopeState((prev) => {
      const merged: ScopeState = { ...prev, ...partial, taxonomyView: "market" };

      const hasSector = Object.prototype.hasOwnProperty.call(partial, "sector");
      const hasSubsector = Object.prototype.hasOwnProperty.call(partial, "subsector");
      const hasCategory = Object.prototype.hasOwnProperty.call(partial, "category");

      if (hasSector && partial.sector !== prev.sector) {
        if (!hasSubsector) merged.subsector = null;
        if (!hasCategory) merged.category = null;
      }
      if (hasSubsector && partial.subsector !== prev.subsector) {
        if (!hasCategory) merged.category = null;
      }
      const changed =
        merged.studyIds.join("|") !== prev.studyIds.join("|") ||
        merged.brands.join("|") !== prev.brands.join("|") ||
        merged.sector !== prev.sector ||
        merged.subsector !== prev.subsector ||
        merged.category !== prev.category ||
        merged.years.join("|") !== prev.years.join("|") ||
        merged.gender.join("|") !== prev.gender.join("|") ||
        merged.nse.join("|") !== prev.nse.join("|") ||
        merged.state.join("|") !== prev.state.join("|") ||
        merged.ageMin !== prev.ageMin ||
        merged.ageMax !== prev.ageMax ||
        merged.timeGranularity !== prev.timeGranularity;

      return changed ? merged : prev;
    });
  }, []);

  const resetScope = useCallback(() => setScopeState(DEFAULT_SCOPE), []);

  const effectiveBrands = trackingBrandOptions ?? brands;

  const setTrackingBrandOptions = useCallback((nextBrands: string[] | null) => {
    setTrackingBrandOptionsState(nextBrands);
  }, []);

  const value = useMemo<ScopeContextValue>(
    () => ({
      scope,
      setScope,
      resetScope,
      studies,
      taxonomyItems,
      demographics,
      dateOptions,
      optionsLoading,
      brands: effectiveBrands,
      setTrackingBrandOptions,
    }),
    [
      scope,
      setScope,
      resetScope,
      studies,
      taxonomyItems,
      demographics,
      dateOptions,
      optionsLoading,
      effectiveBrands,
      setTrackingBrandOptions,
    ]
  );

  return <ScopeContext.Provider value={value}>{children}</ScopeContext.Provider>;
}

export function useScope() {
  const value = useContext(ScopeContext);
  if (!value) {
    throw new Error("useScope must be used inside ScopeProvider");
  }
  return value;
}
