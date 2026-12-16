"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useSearchParams } from "next/navigation";

import { postTrackingSeriesDetailed } from "../../lib/api";
import { useScope } from "../../components/layout/ScopeProvider";
import TrendsView from "../../features/tracking/components/TrendsView";
import { exportTrackingXlsx } from "../../features/tracking/export/exportTrackingXlsx";
import {
  buildTrackingSeriesModel,
  filterTrackingSeriesByBrands,
} from "../../features/tracking/data/buildTrackingSeriesModel";
import type { TrackingSeriesModel } from "../../features/tracking/types";
import { useLang } from "../../lib/i18n";
import { localizeServerMessage, localizeServerNotice } from "../../lib/server-messages";

type LoadState = "idle" | "loading" | "error";

export default function TrackingPage() {
  const searchParams = useSearchParams();
  const { scope, setTrackingBrandOptions } = useScope();
  const { t, lang } = useLang();

  const advancedOpen = searchParams.get("scope_advanced") === "1";
  const [advancedSlot, setAdvancedSlot] = useState<HTMLElement | null>(null);
  const [state, setState] = useState<LoadState>("idle");
  const [error, setError] = useState<string | null>(null);
  const [baseModel, setBaseModel] = useState<TrackingSeriesModel | null>(null);
  const [model, setModel] = useState<TrackingSeriesModel | null>(null);
  const [debouncedPayloadKey, setDebouncedPayloadKey] = useState("");
  const requestSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (typeof document === "undefined") return;
    if (!advancedOpen) {
      setAdvancedSlot(null);
      return;
    }
    const syncSlot = () => setAdvancedSlot(document.getElementById("tracking-advanced-controls-slot"));
    syncSlot();
    const frame = window.requestAnimationFrame(syncSlot);
    return () => window.cancelAnimationFrame(frame);
  }, [advancedOpen]);

  const trackingPayload = useMemo(
    () => ({
      study_ids: scope.studyIds.length ? scope.studyIds : null,
      brands: null,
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
      scope.taxonomyView,
      scope.timeGranularity,
    ]
  );

  const payloadKey = useMemo(() => JSON.stringify(trackingPayload), [trackingPayload]);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedPayloadKey(payloadKey), 250);
    return () => window.clearTimeout(timer);
  }, [payloadKey]);

  useEffect(() => {
    if (!debouncedPayloadKey) return;
    const seq = requestSeqRef.current + 1;
    requestSeqRef.current = seq;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const load = async () => {
      setState("loading");
      setError(null);
      const payload = JSON.parse(debouncedPayloadKey);
      const result = await postTrackingSeriesDetailed(payload, { signal: controller.signal });
      if (controller.signal.aborted || seq !== requestSeqRef.current) return;
      if (!result.ok || !result.data) {
        setState("error");
        setError(result.error || null);
        setTrackingBrandOptions(null);
        return;
      }

      const nextModel = buildTrackingSeriesModel(result.data);
      setBaseModel(nextModel);
      const scopedModel = filterTrackingSeriesByBrands(nextModel, scope.brands);
      setModel(scopedModel);
      if (process.env.NODE_ENV !== "production") {
        console.debug("[TrendsPerf] series", {
          granularity: scopedModel.resolved_granularity,
          breakdown: scopedModel.resolved_breakdown,
          periods: scopedModel.periods.length,
          primaryRows: scopedModel.entity_rows.length,
          secondaryRows: scopedModel.secondary_rows.length,
          meta: scopedModel.meta,
        });
      }
      setTrackingBrandOptions(
        nextModel.resolved_breakdown === "brand"
          ? nextModel.entity_rows.map((row) => row.entity)
          : null
      );
      setState("idle");
    };

    load().catch((err) => {
      if (controller.signal.aborted || seq !== requestSeqRef.current) return;
      setState("error");
      setError(err instanceof Error ? err.message : null);
      setTrackingBrandOptions(null);
    });

    return () => controller.abort();
  }, [debouncedPayloadKey, setTrackingBrandOptions]);

  useEffect(() => () => setTrackingBrandOptions(null), [setTrackingBrandOptions]);

  useEffect(() => {
    if (!baseModel) {
      setModel(null);
      return;
    }
    setModel(filterTrackingSeriesByBrands(baseModel, scope.brands));
  }, [baseModel, scope.brands]);

  const advancedControlsContent =
    advancedOpen && advancedSlot ? (
      <section className="border border-filete bg-white p-4">
        <span className="etiqueta text-[11px]">{t("Controles de Tendencias", "Trends controls")}</span>
        <p className="m-0 mt-1.5 font-serif text-sm text-prosa">
          {t("Comparación automática por", "Automatic comparison by")}{" "}
          <span className="font-medium text-tinta">
            {model?.resolved_granularity === "quarter" ? t("trimestre", "quarter") : t("año", "year")}
          </span>
          .{" "}
          {t(
            "Elige sector, subsector o categoría en la barra de alcance.",
            "Choose a sector, subsector or category in the scope bar."
          )}
        </p>
        {model?.meta?.warnings?.length ? (
          <p className="m-0 mt-2 font-serif text-sm text-terracota">{localizeServerNotice(lang, model.meta.warnings[0])}</p>
        ) : null}
      </section>
    ) : null;

  const sourceText = useMemo(() => {
    const years = (model?.periods ?? []).map((p) => p.key.slice(0, 4)).filter((y) => /^\d{4}$/.test(y));
    const first = years[0];
    const last = years[years.length - 1];
    const range = first ? (first === last ? ` ${first}` : ` ${first}–${last}`) : "";
    return lang === "en"
      ? `Source: BBS, consolidated study base${range}.`
      : `Fuente: BBS, base consolidada de estudios${range}.`;
  }, [model, lang]);

  return (
    <main className="flex flex-col gap-8">
      {advancedControlsContent && advancedSlot ? createPortal(advancedControlsContent, advancedSlot) : null}

      {state === "loading" && !model ? (
        <div className="flex flex-col gap-3.5">
          <h1 className="m-0 text-[40px] font-semibold leading-[1.1] tracking-[-0.02em]">{t("Tendencias", "Trends")}</h1>
          <div className="h-[640px] animate-pulse border border-filete bg-humo" aria-label={t("Cargando tendencias", "Loading trends")} />
        </div>
      ) : null}

      {state === "error" && (
        <div className="border border-terracota/40 bg-white p-6">
          <p className="m-0 font-serif text-sm text-terracota">{localizeServerMessage(lang, error, { es: "No se pudieron cargar las tendencias.", en: "Could not load trends." })}</p>
        </div>
      )}

      {model && state !== "error" ? (
        <div className={state === "loading" ? "pointer-events-none opacity-60 transition-opacity" : "transition-opacity"} aria-busy={state === "loading"}>
          {model.meta?.warnings?.length ? (
            <div className="mb-4 border border-borde bg-white px-4 py-3 font-serif text-sm text-prosa">{localizeServerNotice(lang, model.meta.warnings[0])}</div>
          ) : null}
          <TrendsView
            model={model}
            sourceText={sourceText}
            headerActions={
              <button
                type="button"
                className="h-11 bg-marca px-[18px] text-sm font-medium text-white hover:bg-tinta"
                onClick={() => void exportTrackingXlsx(model, lang)}
              >
                {t("Exportar Excel", "Export to Excel")}
              </button>
            }
          />
        </div>
      ) : null}
    </main>
  );
}

