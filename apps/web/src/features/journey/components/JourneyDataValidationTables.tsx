"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { useScope } from "../../../components/layout/ScopeProvider";
import { useLang } from "../../../lib/i18n";
import { serverMessagePair } from "../../../lib/server-messages";
import { stageName } from "../data/stageNames";
import { postJourneyTableMultiDetailed, postTouchpointsTableMultiDetailed } from "../../../lib/api";

type JourneyTableRow = {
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
};

type TouchpointRow = {
  study_id: string;
  sector: string | null;
  subsector: string | null;
  category: string | null;
  brand: string;
  touchpoint: string;
  recall: number | null;
};

type LimitMode = "top10" | "top25" | "all";
type LocalizedText = { es: string; en: string };
type StatusMessage = string | LocalizedText | null;

export default function JourneyDataValidationTables() {
  const { scope } = useScope();
  const { t, lang } = useLang();
  const messageText = (message: StatusMessage) =>
    message == null ? null : typeof message === "string" ? message : message[lang];
  const [limitMode, setLimitMode] = useState<LimitMode>("top25");
  const [touchpointLimit, setTouchpointLimit] = useState<LimitMode>("top25");
  const [tableRows, setTableRows] = useState<JourneyTableRow[]>([]);
  const [tableState, setTableState] = useState<"idle" | "loading" | "error">("idle");
  const [tableMessage, setTableMessage] = useState<StatusMessage>(null);
  const [touchpointRows, setTouchpointRows] = useState<TouchpointRow[]>([]);
  const [touchpointState, setTouchpointState] = useState<"idle" | "loading" | "error">("idle");
  const [touchpointMessage, setTouchpointMessage] = useState<StatusMessage>(null);

  useEffect(() => {
    setTableState("loading");
    setTableMessage(null);
    postJourneyTableMultiDetailed(
      {
        study_ids: scope.studyIds,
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
      },
      limitMode
    )
      .then((result) => {
        if (!result.ok) {
          setTableState("error");
          const message: StatusMessage =
            serverMessagePair(
              result.data && typeof result.data === "object" && "detail" in result.data ? result.data.detail : result.error,
              { es: "No se pudo cargar la tabla.", en: "Unable to load table." }
            );
          setTableMessage(message);
          setTableRows([]);
          return;
        }
        const data = result.data as { rows?: JourneyTableRow[] };
        setTableRows(Array.isArray(data.rows) ? data.rows : []);
        setTableState("idle");
      })
      .catch((error) => {
        setTableState("error");
        setTableMessage(
          serverMessagePair(error instanceof Error ? error.message : null, { es: "No se pudo cargar la tabla.", en: "Unable to load table." })
        );
        setTableRows([]);
      });
  }, [limitMode, scope]);

  useEffect(() => {
    setTouchpointState("loading");
    setTouchpointMessage(null);
    postTouchpointsTableMultiDetailed(
      {
        study_ids: scope.studyIds,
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
      },
      touchpointLimit
    )
      .then((result) => {
        if (!result.ok) {
          setTouchpointState("error");
          const message: StatusMessage =
            serverMessagePair(
              result.data && typeof result.data === "object" && "detail" in result.data ? result.data.detail : result.error,
              { es: "No se pudieron cargar los touchpoints.", en: "Unable to load touchpoints." }
            );
          setTouchpointMessage(message);
          setTouchpointRows([]);
          return;
        }
        const data = result.data as { rows?: TouchpointRow[] };
        setTouchpointRows(Array.isArray(data.rows) ? data.rows : []);
        setTouchpointState("idle");
      })
      .catch((error) => {
        setTouchpointState("error");
        setTouchpointMessage(
          serverMessagePair(error instanceof Error ? error.message : null, { es: "No se pudieron cargar los touchpoints.", en: "Unable to load touchpoints." })
        );
        setTouchpointRows([]);
      });
  }, [scope, touchpointLimit]);

  return (
    <section className="space-y-6">
      <div className="main-surface p-6">
        <h3 className="m-0 text-2xl font-medium leading-tight tracking-[-0.01em]">{t("Validación de datos · Datos de Journey", "Data Validation · Journey Data")}</h3>
        <p className="m-0 mt-2 font-serif text-sm text-gris">
          {t(
            "Tablas de validación en crudo, movidas desde la pestaña Journey. Siguen los filtros globales del alcance.",
            "Raw validation tables moved from Journey tab. They follow the current global scope filters."
          )}
        </p>
      </div>

      <section className="main-surface p-6">
        <div className="flex items-center justify-between">
          <h4 className="m-0 text-xl font-medium">{t("Resultados de Journey", "Journey Results")}</h4>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <span className="etiqueta">{t("Vista:", "View:")}</span>
          <div className="flex divide-x divide-filete border border-borde">
            {(["top10", "top25", "all"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setLimitMode(mode)}
                aria-pressed={limitMode === mode}
                className={`min-h-[44px] px-4 text-sm font-medium ${
                  limitMode === mode
                    ? "bg-marca text-white"
                    : "bg-white text-tinta hover:bg-niebla"
                }`}
              >
                {mode === "top10" ? "Top 10" : mode === "top25" ? "Top 25" : t("Todos", "All")}
              </button>
            ))}
          </div>
        </div>
        {tableState === "loading" && <p className="mt-4 text-sm text-gris">{t("Cargando resultados curados…", "Loading curated results...")}</p>}
        {tableState === "error" && (
          <p className="mt-4 text-sm text-terracota">
            {messageText(tableMessage) ||
              t(
                "Todavía no hay resultados publicados para este estudio. Ve a Publicar resultados de Journey.",
                "Results not published for this study yet. Go to Publish Journey Results."
              )}{" "}
            <Link className="underline" href="/data">
              {t("Abrir Datos", "Open Data")}
            </Link>
          </p>
        )}
        {tableState !== "error" && tableRows.length > 0 && (
          <div className="mt-4 max-h-[520px] overflow-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b border-filete text-left">
                  <th className="etiqueta py-2 pr-3">{t("Estudio", "Study")}</th>
                  <th className="etiqueta py-2 pr-3">Sector</th>
                  <th className="etiqueta py-2 pr-3">Subsector</th>
                  <th className="etiqueta py-2 pr-3">{t("Categoría", "Category")}</th>
                  <th className="etiqueta py-2 pr-3">{t("Marca", "Brand")}</th>
                  <th className="etiqueta py-2 pl-3 text-right">{stageName("Brand Awareness", lang)}</th>
                  <th className="etiqueta py-2 pl-3 text-right">{stageName("Ad Awareness", lang)}</th>
                  <th className="etiqueta py-2 pl-3 text-right">{stageName("Brand Consideration", lang)}</th>
                  <th className="etiqueta py-2 pl-3 text-right">{stageName("Brand Purchase", lang)}</th>
                  <th className="etiqueta py-2 pl-3 text-right">{stageName("Brand Satisfaction", lang)}</th>
                  <th className="etiqueta py-2 pl-3 text-right">{stageName("Brand Recommendation", lang)}</th>
                </tr>
              </thead>
              <tbody>
                {tableRows.map((row, index) => (
                  <tr key={`${row.study_id}-${row.brand}-${index}`} className="border-b border-filete">
                    <td className="py-2">{row.study_id}</td>
                    <td className="py-2">{row.sector || "--"}</td>
                    <td className="py-2">{row.subsector || "--"}</td>
                    <td className="py-2">{row.category || "--"}</td>
                    <td className="py-2">{row.brand}</td>
                    <td className="py-2 text-right">{row.brand_awareness == null ? "--" : `${row.brand_awareness}%`}</td>
                    <td className="py-2 text-right">{row.ad_awareness == null ? "--" : `${row.ad_awareness}%`}</td>
                    <td className="py-2 text-right">
                      {row.brand_consideration == null ? "--" : `${row.brand_consideration}%`}
                    </td>
                    <td className="py-2 text-right">{row.brand_purchase == null ? "--" : `${row.brand_purchase}%`}</td>
                    <td className="py-2 text-right">
                      {row.brand_satisfaction == null ? "--" : `${row.brand_satisfaction}%`}
                    </td>
                    <td className="py-2 text-right">
                      {row.brand_recommendation == null ? "--" : `${row.brand_recommendation}%`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="main-surface p-6">
        <h4 className="m-0 text-xl font-medium">{t("Touchpoints (recall)", "Touchpoints (recall)")}</h4>
        <p className="m-0 mt-1 font-serif text-sm text-gris">
          {t("Recall: % de la base que marca el touchpoint (valor = 1) en el módulo de touchpoints.", "Recall: % of the base that marks the touchpoint (value = 1) in the touchpoints module.")}
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <span className="etiqueta">{t("Vista:", "View:")}</span>
          <div className="flex divide-x divide-filete border border-borde">
            {(["top10", "top25", "all"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setTouchpointLimit(mode)}
                aria-pressed={touchpointLimit === mode}
                className={`min-h-[44px] px-4 text-sm font-medium ${
                  touchpointLimit === mode
                    ? "bg-marca text-white"
                    : "bg-white text-tinta hover:bg-niebla"
                }`}
              >
                {mode === "top10" ? "Top 10" : mode === "top25" ? "Top 25" : t("Todos", "All")}
              </button>
            ))}
          </div>
        </div>
        {touchpointState === "loading" && <p className="mt-4 text-sm text-gris">{t("Cargando touchpoints…", "Loading touchpoints…")}</p>}
        {touchpointState === "error" && <p className="mt-4 text-sm text-terracota">{messageText(touchpointMessage)}</p>}
        {touchpointState !== "error" && touchpointRows.length > 0 && (
          <div className="mt-4 max-h-[520px] overflow-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b border-filete text-left">
                  <th className="etiqueta py-2 pr-3">{t("Estudio", "Study")}</th>
                  <th className="etiqueta py-2 pr-3">Sector</th>
                  <th className="etiqueta py-2 pr-3">Subsector</th>
                  <th className="etiqueta py-2 pr-3">{t("Categoría", "Category")}</th>
                  <th className="etiqueta py-2 pr-3">{t("Marca", "Brand")}</th>
                  <th className="etiqueta py-2 pr-3">Touchpoint</th>
                  <th className="etiqueta py-2 pl-3 text-right">Recall %</th>
                </tr>
              </thead>
              <tbody>
                {touchpointRows.map((row, index) => (
                  <tr key={`${row.study_id}-${row.brand}-${row.touchpoint}-${index}`} className="border-b border-filete">
                    <td className="py-2">{row.study_id}</td>
                    <td className="py-2">{row.sector || "--"}</td>
                    <td className="py-2">{row.subsector || "--"}</td>
                    <td className="py-2">{row.category || "--"}</td>
                    <td className="py-2">{row.brand}</td>
                    <td className="py-2">{row.touchpoint}</td>
                    <td className="py-2 text-right">{row.recall == null ? "--" : `${row.recall}%`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </section>
  );
}
