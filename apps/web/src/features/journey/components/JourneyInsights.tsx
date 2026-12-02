"use client";

// Hallazgos de Journey como paneles de lectura (rediseño naawa): Niebla, etiqueta en versalitas,
// titular con la etapa o el paso, cifra con signo y la lectura en serif. «Ver detalle» abre el panel
// lateral con todos los hallazgos filtrados por tipo.

import { useEffect, useMemo, useState } from "react";
import type { JourneyInsight } from "../insights/generateJourneyInsights";
import { useLang, type Lang } from "../../../lib/i18n";
import { linkName, pctEs, signedPts, stageName } from "../data/stageNames";

type JourneyInsightsProps = {
  insights: JourneyInsight[];
  /** Entidad en foco, para el encabezado de la sección. */
  focusLabel?: string | null;
};

type InsightKind = "risk" | "strength" | "opportunity" | "experience";

type ExperienceMetric = {
  value: number | null;
  benchmark: number | null;
};

const KIND_LABEL: Record<InsightKind, { es: string; en: string }> = {
  risk: { es: "Riesgos", en: "Risks" },
  strength: { es: "Fortalezas", en: "Strengths" },
  opportunity: { es: "Oportunidades", en: "Opportunities" },
  experience: { es: "Experiencia", en: "Experience" },
};

const levelWeight = (level: JourneyInsight["coverage"]["level"]) => {
  if (level === "high") return 1;
  if (level === "med") return 0.7;
  return 0.45;
};

const getNumericStat = (insight: JourneyInsight | null | undefined, key: string) => {
  if (!insight) return null;
  const value = insight.stats?.[key];
  return typeof value === "number" ? value : null;
};

const getStringStat = (insight: JourneyInsight | null | undefined, key: string) => {
  if (!insight) return null;
  const value = insight.stats?.[key];
  return typeof value === "string" && value.trim() ? value : null;
};

const getInsightEntityLabel = (insight: JourneyInsight | null, lang: Lang) => {
  if (!insight) return null;
  const brand = getStringStat(insight, "brand");
  const compareBrand = getStringStat(insight, "compareBrand");
  const brandA = getStringStat(insight, "brandA");
  const brandB = getStringStat(insight, "brandB");
  if (brand && compareBrand) return lang === "en" ? `${brand} vs. ${compareBrand}` : `${brand} frente a ${compareBrand}`;
  if (brandA && brandB) return lang === "en" ? `${brandA} and ${brandB}` : `${brandA} y ${brandB}`;
  if (brand) return brand;
  return null;
};

const resolveDelta = (insight: JourneyInsight) => {
  const delta = getNumericStat(insight, "delta");
  if (delta != null) return delta;
  const diff = getNumericStat(insight, "diff");
  if (diff != null && insight.id.startsWith("focus-compare")) return diff;
  const stageValue = getNumericStat(insight, "stageValue");
  const benchmarkValue = getNumericStat(insight, "benchmarkValue");
  if (stageValue != null && benchmarkValue != null) return stageValue - benchmarkValue;
  const conversion = getNumericStat(insight, "conversion");
  const benchmarkConversion = getNumericStat(insight, "benchmarkConversion");
  if (conversion != null && benchmarkConversion != null) return conversion - benchmarkConversion;
  return null;
};

const resolveDropMagnitude = (insight: JourneyInsight) => {
  const drop = getNumericStat(insight, "drop");
  if (drop != null) return Math.abs(drop);
  const benchmarkDrop = getNumericStat(insight, "benchmarkDrop");
  if (benchmarkDrop != null) return Math.abs(benchmarkDrop);
  return 0;
};

/**
 * Clasificación por tipo de hallazgo (prefijo del id) y severidad, no por el texto del título:
 * así traducir o reescribir títulos no cambia qué panel muestra cada hallazgo.
 */
const classify = (insight: JourneyInsight): InsightKind => {
  const id = insight.id.toLowerCase();
  if (id.startsWith("csat-") || id.startsWith("nps-")) return "experience";
  if (insight.severity === "positive") return "strength";
  if (id.startsWith("drop-") || id.startsWith("warn-")) return "risk";
  if (insight.severity === "warning") return "opportunity";
  return "opportunity";
};

const scoreRisk = (insight: JourneyInsight) => {
  const delta = resolveDelta(insight);
  const weight = levelWeight(insight.coverage.level);
  if (delta != null && delta < 0) return Math.abs(delta) * 2.4 * weight;
  return resolveDropMagnitude(insight) * 2.1 * weight + insight.score * 0.2;
};

const scoreStrength = (insight: JourneyInsight) => {
  const delta = resolveDelta(insight);
  const weight = levelWeight(insight.coverage.level);
  if (delta != null && delta > 0) return delta * 2.4 * weight;
  return insight.score * 0.6 * weight;
};

const scoreOpportunity = (insight: JourneyInsight) => {
  const delta = resolveDelta(insight);
  const weight = levelWeight(insight.coverage.level);
  return Math.abs(delta ?? 0) * 2 * weight + insight.score * 0.4;
};

/** Titular del panel: el paso o la etapa a la que se refiere el hallazgo. */
const headlineOf = (insight: JourneyInsight, lang: Lang) => {
  if (insight.relatedLink) return linkName(insight.relatedLink.fromStage, insight.relatedLink.toStage, lang);
  if (insight.relatedStage && !insight.id.startsWith("csat-") && !insight.id.startsWith("nps-")) {
    return stageName(insight.relatedStage, lang);
  }
  return insight.title;
};

/** Cifra principal: salida en pts para las salidas, diferencia con signo para lo demás. */
const metricOf = (insight: JourneyInsight, lang: Lang): { text: string; tone: string } | null => {
  if (insight.id.startsWith("drop")) {
    const drop = getNumericStat(insight, "drop");
    if (drop == null) return null;
    return { text: `${signedPts(-Math.abs(drop))} ${lang === "en" ? "drop off" : "salen"}`, tone: "text-terracota" };
  }
  const delta = resolveDelta(insight);
  if (delta == null) return null;
  // Las conversiones se leen en enteros en toda la página: la diferencia sale de los % redondeados
  // que se muestran, para que «63% frente a 52%» diga «+11 pts» y no «+12».
  if (insight.id.startsWith("conv-")) {
    const c = getNumericStat(insight, "conversion");
    const b = getNumericStat(insight, "benchmarkConversion");
    const rounded = c != null && b != null ? (Math.round(c * 100) - Math.round(b * 100)) / 100 : delta;
    return { text: signedPts(rounded, 0), tone: rounded < 0 ? "text-terracota" : "text-marca" };
  }
  return { text: signedPts(delta), tone: delta < 0 ? "text-terracota" : "text-marca" };
};

const toneOfDelta = (value: number | null, bench: number | null) => {
  if (typeof value !== "number" || typeof bench !== "number") return "text-gris";
  const d = value - bench;
  // Lo que se redondea a «±0.0 pts» va en gris.
  if (d >= 0.0005) return "text-marca";
  if (d <= -0.0005) return "text-terracota";
  return "text-gris";
};

const LINK_CLASS = "text-sm font-medium text-marca underline decoration-liquen underline-offset-4 hover:text-tinta";

function ReadingPanel({
  label,
  insight,
  fallback,
  onSeeDetails,
}: {
  label: string;
  insight: JourneyInsight | null;
  fallback: string;
  onSeeDetails: () => void;
}) {
  const { t, lang } = useLang();
  const metric = insight ? metricOf(insight, lang) : null;
  return (
    <article className="flex min-h-[220px] flex-col gap-2 bg-niebla p-5">
      <span className="etiqueta text-[11px] text-marca">{label}</span>
      {insight ? (
        <>
          <h3 className="m-0 text-lg font-semibold leading-snug">{headlineOf(insight, lang)}</h3>
          {metric ? (
            <span className={`text-[28px] font-semibold leading-none tracking-[-0.01em] tabular-nums ${metric.tone}`}>
              {metric.text}
            </span>
          ) : null}
          <p className="m-0 font-serif text-[15px] leading-relaxed text-prosa">{insight.description}</p>
        </>
      ) : (
        <p className="m-0 font-serif text-[15px] leading-relaxed text-gris">{fallback}</p>
      )}
      <div className="flex-1" />
      <button type="button" className={`self-start ${LINK_CLASS}`} onClick={onSeeDetails}>
        {t("Ver detalle", "See details")}
      </button>
    </article>
  );
}

function ExperiencePanel({
  csat,
  nps,
  onSeeDetails,
}: {
  csat: ExperienceMetric;
  nps: ExperienceMetric;
  onSeeDetails: () => void;
}) {
  const { t } = useLang();
  const metrics = [
    ["CSAT", csat],
    ["NPS", nps],
  ] as const;
  return (
    <article className="flex min-h-[220px] flex-col gap-2 bg-niebla p-5">
      <span className="etiqueta text-[11px] text-marca">{t("Experiencia", "Experience")}</span>
      <h3 className="m-0 text-lg font-semibold leading-snug">
        {t("Satisfacción y recomendación", "Satisfaction and recommendation")}
      </h3>
      <div className="grid grid-cols-2 gap-3 pt-1">
        {metrics.map(([label, metric]) => (
          <div key={label} className="flex flex-col gap-1 border-t border-tinta/20 pt-2">
            <span className="etiqueta text-[11px]">{label}</span>
            <span className="text-[28px] font-semibold leading-none tabular-nums">{pctEs(metric.value)}</span>
            <span className={`text-[13px] font-medium tabular-nums ${toneOfDelta(metric.value, metric.benchmark)}`}>
              {typeof metric.value === "number" && typeof metric.benchmark === "number"
                ? `${signedPts(metric.value - metric.benchmark)} vs bench`
                : t("sin referencia", "no reference")}
            </span>
          </div>
        ))}
      </div>
      <div className="flex-1" />
      <button type="button" className={`self-start ${LINK_CLASS}`} onClick={onSeeDetails}>
        {t("Ver detalle", "See details")}
      </button>
    </article>
  );
}

export default function JourneyInsights({ insights, focusLabel }: JourneyInsightsProps) {
  const { t, lang } = useLang();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerFilter, setDrawerFilter] = useState<"all" | InsightKind>("all");

  useEffect(() => {
    if (!drawerOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDrawerOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [drawerOpen]);

  const sortedInsights = useMemo(
    () =>
      [...insights].sort((a, b) => {
        const impactA = Math.max(Math.abs(resolveDelta(a) ?? 0), resolveDropMagnitude(a), a.score);
        const impactB = Math.max(Math.abs(resolveDelta(b) ?? 0), resolveDropMagnitude(b), b.score);
        if (impactB !== impactA) return impactB - impactA;
        return levelWeight(b.coverage.level) - levelWeight(a.coverage.level);
      }),
    [insights]
  );

  const grouped = useMemo(() => {
    const riskCandidates = sortedInsights.filter((item) => classify(item) === "risk");
    const strengthCandidates = sortedInsights.filter((item) => classify(item) === "strength");
    const opportunityCandidates = sortedInsights.filter((item) => classify(item) === "opportunity");
    const experienceCandidates = sortedInsights.filter((item) => classify(item) === "experience");

    const biggestRisk =
      riskCandidates.slice().sort((a, b) => scoreRisk(b) - scoreRisk(a))[0] ||
      opportunityCandidates.slice().sort((a, b) => scoreRisk(b) - scoreRisk(a))[0] ||
      null;

    const strongestStage = strengthCandidates.slice().sort((a, b) => scoreStrength(b) - scoreStrength(a))[0] || null;

    const strategicOpportunity =
      opportunityCandidates
        .filter((item) => item.id !== biggestRisk?.id)
        .slice()
        .sort((a, b) => scoreOpportunity(b) - scoreOpportunity(a))[0] ||
      riskCandidates
        .filter((item) => item.id !== biggestRisk?.id)
        .slice()
        .sort((a, b) => scoreOpportunity(b) - scoreOpportunity(a))[0] ||
      null;

    const csatInsight = experienceCandidates.find((item) => item.id.startsWith("csat-")) || null;
    const npsInsight = experienceCandidates.find((item) => item.id.startsWith("nps-")) || null;

    return {
      biggestRisk,
      strongestStage,
      strategicOpportunity,
      csat: { value: getNumericStat(csatInsight, "csat"), benchmark: getNumericStat(csatInsight, "benchmark") },
      nps: { value: getNumericStat(npsInsight, "nps"), benchmark: getNumericStat(npsInsight, "benchmark") },
      entityLabel:
        getInsightEntityLabel(biggestRisk, lang) ||
        getInsightEntityLabel(csatInsight, lang) ||
        getInsightEntityLabel(npsInsight, lang),
    };
  }, [lang, sortedInsights]);

  const drawerInsights = useMemo(() => {
    if (drawerFilter === "all") return sortedInsights;
    return sortedInsights.filter((item) => classify(item) === drawerFilter);
  }, [drawerFilter, sortedInsights]);

  const openDrawer = (filter: "all" | InsightKind) => {
    setDrawerFilter(filter);
    setDrawerOpen(true);
  };

  const subject = focusLabel || grouped.entityLabel;

  return (
    <section className="flex flex-col gap-5 border border-filete bg-white p-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-2">
          <span className="etiqueta text-[11px]">
            {t("Lectura", "Reading")}
            {subject ? ` · ${subject}` : ""}
          </span>
          <h2 className="m-0 text-[28px] font-medium leading-tight tracking-[-0.01em]">{t("Hallazgos", "Findings")}</h2>
        </div>
        <button type="button" className={LINK_CLASS} onClick={() => openDrawer("all")}>
          {t(
            `Ver los ${insights.length} hallazgos`,
            insights.length === 1 ? "See the 1 finding" : `See the ${insights.length} findings`
          )}
        </button>
      </div>

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        <ReadingPanel
          label={t("Riesgo principal", "Main risk")}
          insight={grouped.biggestRisk}
          fallback={t("No hay datos suficientes con los filtros actuales.", "Not enough data with the current filters.")}
          onSeeDetails={() => openDrawer("risk")}
        />
        <ReadingPanel
          label={t("Etapa más fuerte", "Strongest stage")}
          insight={grouped.strongestStage}
          fallback={t("Todavía no hay una fortaleza clara.", "No clear strength yet.")}
          onSeeDetails={() => openDrawer("strength")}
        />
        <ReadingPanel
          label={t("Oportunidad", "Opportunity")}
          insight={grouped.strategicOpportunity}
          fallback={t("Todavía no aparece una oportunidad clara.", "No clear opportunity yet.")}
          onSeeDetails={() => openDrawer("opportunity")}
        />
        <ExperiencePanel csat={grouped.csat} nps={grouped.nps} onSeeDetails={() => openDrawer("experience")} />
      </div>

      {drawerOpen && (
        <div className="fixed inset-0 z-[90]">
          <button
            type="button"
            className="absolute inset-0 bg-tinta/30"
            aria-label={t("Cerrar el panel de hallazgos", "Close the findings panel")}
            onClick={() => setDrawerOpen(false)}
          />
          <aside
            role="dialog"
            aria-modal="true"
            aria-label={t("Todos los hallazgos", "All findings")}
            className="absolute right-0 top-0 flex h-full w-full max-w-[560px] flex-col border-l border-filete bg-white"
          >
            <div className="flex items-start justify-between gap-3 border-b border-filete px-6 pb-4 pt-6">
              <div className="flex flex-col gap-1.5">
                <span className="etiqueta text-[11px]">
                  {t("Lectura", "Reading")}
                  {subject ? ` · ${subject}` : ""}
                </span>
                <h3 className="m-0 text-2xl font-medium">{t("Todos los hallazgos", "All findings")}</h3>
              </div>
              <button
                type="button"
                autoFocus
                className="h-10 border border-borde bg-white px-4 text-sm font-medium text-marca hover:border-marca"
                onClick={() => setDrawerOpen(false)}
              >
                {t("Cerrar", "Close")}
              </button>
            </div>

            <div className="px-6 pt-4">
              <div role="group" aria-label={t("Tipo de hallazgo", "Finding type")} className="flex w-fit flex-wrap divide-x divide-filete border border-borde">
                {(
                  [
                    ["all", t("Todos", "All")],
                    ["risk", KIND_LABEL.risk[lang]],
                    ["strength", KIND_LABEL.strength[lang]],
                    ["opportunity", KIND_LABEL.opportunity[lang]],
                    ["experience", KIND_LABEL.experience[lang]],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={drawerFilter === value}
                    className={`min-h-[36px] px-3 text-xs font-medium transition-colors ${
                      drawerFilter === value ? "bg-marca text-white" : "bg-white text-tinta hover:bg-niebla"
                    }`}
                    onClick={() => setDrawerFilter(value)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex-1 overflow-auto px-6 pb-6 pt-2">
              {drawerInsights.map((insight) => {
                const metric = metricOf(insight, lang);
                const entity = getInsightEntityLabel(insight, lang);
                return (
                  <article key={insight.id} className="flex flex-col gap-1.5 border-b border-filete py-4">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="etiqueta text-[11px] text-marca">{insight.title}</span>
                      {metric ? (
                        <span className={`shrink-0 text-sm font-semibold tabular-nums ${metric.tone}`}>{metric.text}</span>
                      ) : null}
                    </div>
                    <p className="m-0 text-base font-semibold">{headlineOf(insight, lang)}</p>
                    <p className="m-0 font-serif text-[15px] leading-relaxed text-prosa">{insight.description}</p>
                    {entity ? <p className="m-0 text-xs text-gris">{entity}</p> : null}
                  </article>
                );
              })}
              {!drawerInsights.length && (
                <p className="py-4 font-serif text-sm text-gris">{t("No hay hallazgos de este tipo.", "No findings of this type.")}</p>
              )}
            </div>
          </aside>
        </div>
      )}
    </section>
  );
}
