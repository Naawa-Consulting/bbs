"use client";

// Tendencias, rediseño naawa (lienzo «Tracking»): cifras clave, evolución de una entidad resaltada
// frente al resto, cambio entre periodos de esa entidad y tablas por periodo.
//
// Comparabilidad: los estudios cambian de un año a otro (un sector medido en 2025 puede no estarlo en
// 2026). Por eso el cambio de las cifras clave compara solo las entidades con dato en ambos periodos;
// promediar todo lo visible mezclaría el efecto de qué se midió con el de cómo cambió.

import { useMemo, useState, type ReactNode } from "react";

import NetworkFigure from "../../../components/demand-network/views/NetworkFigure";
import { useLang, type Lang } from "../../../lib/i18n";
import { baseLine, isSmallBase, SMALL_BASE_MARK, smallBaseNote } from "../../../lib/sample-size";
import type {
  TrackingBrandMetricKey,
  TrackingSeriesMetric,
  TrackingSeriesModel,
  TrackingTouchpointMetricKey,
} from "../types";

const MINUS = "−";
const COLOR = {
  resaltado: "#2E7D55",
  contexto: "#C8C8C2",
  positivo: "#455F51",
  negativo: "#8F5334",
  grafito: "#222623",
  gris: "#6E6E68",
  tinta: "#1C2B21",
};

export const BRAND_METRIC_LABEL: Record<TrackingBrandMetricKey, Record<Lang, string>> = {
  brand_awareness: { es: "Awareness", en: "Awareness" },
  ad_awareness: { es: "Ad awareness", en: "Ad awareness" },
  brand_consideration: { es: "Consideración", en: "Consideration" },
  brand_purchase: { es: "Compra", en: "Purchase" },
  brand_satisfaction: { es: "Satisfacción", en: "Satisfaction" },
  brand_recommendation: { es: "Recomendación", en: "Recommendation" },
  csat: { es: "CSAT", en: "CSAT" },
  nps: { es: "NPS", en: "NPS" },
};
const BRAND_METRICS = Object.keys(BRAND_METRIC_LABEL) as TrackingBrandMetricKey[];
const KPI_METRICS: TrackingBrandMetricKey[] = ["brand_awareness", "brand_consideration", "brand_purchase", "csat", "nps"];

export const TP_METRIC_LABEL: Record<TrackingTouchpointMetricKey, Record<Lang, string>> = {
  recall: { es: "Recall", en: "Recall" },
  consideration: { es: "Consideración", en: "Consideration" },
  purchase: { es: "Compra", en: "Purchase" },
};
const TP_METRIC_UNIT: Record<TrackingTouchpointMetricKey, Record<Lang, string>> = {
  recall: { es: "% de la base", en: "% of base" },
  consideration: { es: "% de quienes la recuerdan ahí", en: "% of those who recall it there" },
  purchase: { es: "% de quienes la recuerdan ahí", en: "% of those who recall it there" },
};

type EntityNames = { singular: string; plural: string; feminine: boolean };
export const ENTITY_NAMES: Record<TrackingSeriesModel["resolved_breakdown"], Record<Lang, EntityNames>> = {
  sector: {
    es: { singular: "sector", plural: "sectores", feminine: false },
    en: { singular: "sector", plural: "sectors", feminine: false },
  },
  subsector: {
    es: { singular: "subsector", plural: "subsectores", feminine: false },
    en: { singular: "subsector", plural: "subsectors", feminine: false },
  },
  category: {
    es: { singular: "categoría", plural: "categorías", feminine: true },
    en: { singular: "category", plural: "categories", feminine: false },
  },
  brand: {
    es: { singular: "marca", plural: "marcas", feminine: true },
    en: { singular: "brand", plural: "brands", feminine: false },
  },
};

const signed = (v: number) => `${v > 0 ? "+" : v < 0 ? MINUS : ""}${Math.abs(v).toFixed(1)}`;
const pct = (v: number) => `${v.toFixed(1)}%`;
const cap = (s: string) => `${s[0].toUpperCase()}${s.slice(1)}`;
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

type Row = {
  name: string;
  metrics: Record<string, TrackingSeriesMetric>;
  /** Personas en la base por periodo (B-003). */
  bases?: Record<string, number>;
  /** Touchpoint: consideración y compra se miden sobre quienes recuerdan (base × recall). */
  conditional?: boolean;
};

/** Personas detrás de un valor (B-003); null = no se sabe. */
function baseOf(row: Row, metric: string, period: string): number | null {
  const base = num(row.bases?.[period]);
  if (base === null) return null;
  if (!row.conditional || metric === "recall") return base;
  const recall = valueOf(row, "recall", period);
  return recall === null ? null : (base * recall) / 100;
}

function valueOf(row: Row, metric: string, period: string) {
  return num(row.metrics[metric]?.values?.[period]);
}

/** Periodo corto para etiquetas de cambio: «2024 → 25», o el periodo completo si no es un año. */
function shortPair(from: string, to: string) {
  if (/^\d{4}$/.test(from) && /^\d{4}$/.test(to) && from.slice(0, 2) === to.slice(0, 2)) return `${from} → ${to.slice(2)}`;
  return `${from} → ${to}`;
}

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
          className="h-11 max-w-[260px] appearance-none border border-borde bg-white pl-3 pr-8 text-sm font-medium text-tinta hover:border-gris focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-marca"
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

export type TrendsViewProps = {
  model: TrackingSeriesModel;
  /** «Fuente: BBS, base consolidada de estudios 2019–2026.» (ya en el idioma activo) */
  sourceText: string;
  headerActions?: ReactNode;
};

export default function TrendsView({ model, sourceText, headerActions }: TrendsViewProps) {
  const { t, lang } = useLang();
  const en = lang === "en";
  const names = ENTITY_NAMES[model.resolved_breakdown][lang];
  const brandLabel = (m: TrackingBrandMetricKey) => BRAND_METRIC_LABEL[m][lang];
  const tpLabel = (m: TrackingTouchpointMetricKey) => TP_METRIC_LABEL[m][lang];
  const periods = model.periods;
  const periodKeys = periods.map((p) => p.key);
  const labelOf = (key: string) => periods.find((p) => p.key === key)?.label ?? key;
  const isYear = model.resolved_granularity === "year";

  const rows: Row[] = useMemo(
    () =>
      model.entity_rows.map((r) => ({
        name: r.entity,
        metrics: r.metrics as unknown as Record<string, TrackingSeriesMetric>,
        bases: r.bases,
      })),
    [model.entity_rows]
  );
  const tpRows: Row[] = useMemo(
    () =>
      model.secondary_rows.map((r) => ({
        name: r.entity,
        metrics: r.metrics as unknown as Record<string, TrackingSeriesMetric>,
        bases: model.meta?.period_bases,
        conditional: true,
      })),
    [model.meta?.period_bases, model.secondary_rows]
  );

  const [metric, setMetric] = useState<TrackingBrandMetricKey>("brand_awareness");
  const availableMetrics = BRAND_METRICS.filter((m) => rows.some((r) => periodKeys.some((p) => valueOf(r, m, p) !== null)));
  const activeMetric = availableMetrics.includes(metric) ? metric : availableMetrics[0] ?? "brand_awareness";
  const metricLabel = brandLabel(activeMetric);

  // Entidad resaltada por defecto: la que tiene más periodos medidos (desempata el último valor).
  const measured = (row: Row, m: string) => periodKeys.filter((p) => valueOf(row, m, p) !== null);
  const defaultHighlight = useMemo(() => {
    const ranked = rows
      .map((row) => {
        const ps = measured(row, activeMetric);
        return { name: row.name, n: ps.length, last: ps.length ? valueOf(row, activeMetric, ps[ps.length - 1]) ?? 0 : 0 };
      })
      .filter((r) => r.n > 0)
      .sort((a, b) => b.n - a.n || b.last - a.last);
    return ranked[0]?.name ?? null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, activeMetric, model.periods]);
  const [picked, setPicked] = useState<string | null>(null);
  const highlight = picked && rows.some((r) => r.name === picked && measured(r, activeMetric).length) ? picked : defaultHighlight;
  const hlRow = rows.find((r) => r.name === highlight) ?? null;

  // ---- Cifras clave -------------------------------------------------------------------------
  const latest = periodKeys[periodKeys.length - 1];
  const previous = periodKeys.length > 1 ? periodKeys[periodKeys.length - 2] : null;
  const kpis = KPI_METRICS.map((m) => {
    const now = rows.map((r) => valueOf(r, m, latest)).filter((v): v is number => v !== null);
    const pairs = previous
      ? rows
          .map((r) => ({ a: valueOf(r, m, previous), b: valueOf(r, m, latest) }))
          .filter((p): p is { a: number; b: number } => p.a !== null && p.b !== null)
      : [];
    const value = now.length ? now.reduce((s, v) => s + v, 0) / now.length : null;
    const delta = pairs.length ? pairs.reduce((s, p) => s + (p.b - p.a), 0) / pairs.length : null;
    return { m, value, n: now.length, delta, comparable: pairs.length };
  }).filter((k) => k.value !== null);
  // Entidades con dato en ambos periodos para alguna de las cifras clave: se nombran en la nota.
  const comparableNames = previous
    ? rows
        .filter((r) => KPI_METRICS.some((m) => valueOf(r, m, previous) !== null && valueOf(r, m, latest) !== null))
        .map((r) => r.name)
    : [];
  const nowCount = Math.max(0, ...kpis.map((k) => k.n));

  // ---- Gráfica 1: evolución ----------------------------------------------------------------
  // Eje: con años, continuo entre el primero y el último (un año sin estudio queda como hueco
  // punteado); con trimestres, los periodos tal cual.
  const axis = useMemo(() => {
    if (!isYear || !periodKeys.length || !periodKeys.every((k) => /^\d{4}$/.test(k))) return periodKeys;
    const first = Number(periodKeys[0]);
    const last = Number(periodKeys[periodKeys.length - 1]);
    return Array.from({ length: last - first + 1 }, (_, i) => String(first + i));
  }, [isYear, periodKeys]);
  const missingPeriods = axis.filter((k) => !periodKeys.includes(k));

  const VB_W = 900;
  const VB_H = 370;
  const X0 = 60;
  const X1 = 760;
  const Y0 = 30;
  const Y1 = 330;
  const span = Math.max(1, axis.length - 1);
  const xOf = (k: string) => X0 + (axis.indexOf(k) / span) * (X1 - X0);
  const allValues = rows.flatMap((r) => periodKeys.map((p) => valueOf(r, activeMetric, p))).filter((v): v is number => v !== null);
  const maxV = Math.max(1, ...allValues);
  const step = maxV > 60 ? 20 : maxV > 25 ? 10 : 5;
  const yMax = Math.ceil(maxV / step) * step;
  const yOf = (v: number) => Y1 - (v / yMax) * (Y1 - Y0);
  const ticks = Array.from({ length: Math.round(yMax / step) + 1 }, (_, i) => i * step);

  const seriesOf = (row: Row) => {
    const points = axis
      .map((k) => ({ k, v: valueOf(row, activeMetric, k) }))
      .filter((p): p is { k: string; v: number } => p.v !== null);
    const segs = points.slice(1).map((b, i) => {
      const a = points[i];
      return { a, b, dashed: axis.indexOf(b.k) - axis.indexOf(a.k) > 1 };
    });
    return { points, segs };
  };
  const others = rows.filter((r) => r.name !== highlight && measured(r, activeMetric).length);

  // Etiquetas de cada serie, todas en la columna derecha (después del último periodo) y separadas al
  // menos 16 px. Antes se ponían junto al último punto: las series que terminan a mitad del eje dejaban
  // su etiqueta encima de las líneas de las demás. Las que terminan antes dicen en qué periodo.
  const lastAxisKey = axis[axis.length - 1];
  const pointBaseText = (row: Row, period: string) => {
    const base = baseOf(row, activeMetric, period);
    return base === null ? "" : `\n${baseLine(base, lang)}`;
  };
  const endLabels = (() => {
    const items = [...(hlRow ? [hlRow] : []), ...others]
      .map((row) => {
        const pts = seriesOf(row).points;
        const end = pts[pts.length - 1];
        return end
          ? {
              name: row.name,
              end,
              hl: row.name === highlight,
              early: end.k !== lastAxisKey,
              small: isSmallBase(baseOf(row, activeMetric, end.k)),
              y: yOf(end.v) + 4,
            }
          : null;
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x))
      .sort((a, b) => a.y - b.y);
    for (let i = 1; i < items.length; i += 1) {
      const gap = items[i].hl || items[i - 1].hl ? 34 : 16;
      if (items[i].y - items[i - 1].y < gap) items[i].y = items[i - 1].y + gap;
    }
    return items;
  })();

  // ---- Gráfica 2: cambio entre periodos medidos de la entidad resaltada ----------------------
  const changes = useMemo(() => {
    if (!hlRow) return [];
    const pts = periodKeys.map((k) => ({ k, v: valueOf(hlRow, activeMetric, k) })).filter((p): p is { k: string; v: number } => p.v !== null);
    return pts.slice(1).map((b, i) => ({ from: pts[i].k, to: b.k, delta: b.v - pts[i].v }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hlRow, activeMetric, model.periods]);
  const maxAbs = Math.max(0.1, ...changes.map((c) => Math.abs(c.delta)));
  const biggest = changes.reduce<(typeof changes)[number] | null>((best, c) => (!best || Math.abs(c.delta) > Math.abs(best.delta) ? c : best), null);

  // ---- Tablas ------------------------------------------------------------------------------
  const lastChange = (row: Row, m: string) => {
    const ps = measured(row, m);
    if (ps.length < 2) return null;
    const a = ps[ps.length - 2];
    const b = ps[ps.length - 1];
    return { from: a, to: b, delta: (valueOf(row, m, b) ?? 0) - (valueOf(row, m, a) ?? 0) };
  };

  const [tpMetric, setTpMetric] = useState<TrackingTouchpointMetricKey>("recall");
  const tpAvailable = (Object.keys(TP_METRIC_LABEL) as TrackingTouchpointMetricKey[]).filter((m) =>
    tpRows.some((r) => periodKeys.some((p) => valueOf(r, m, p) !== null))
  );
  const activeTpMetric = tpAvailable.includes(tpMetric) ? tpMetric : tpAvailable[0] ?? "recall";
  const [tpAll, setTpAll] = useState(false);
  const tpSorted = useMemo(() => {
    const lastValue = (r: Row) => {
      const ps = measured(r, activeTpMetric);
      return ps.length ? valueOf(r, activeTpMetric, ps[ps.length - 1]) ?? 0 : -1;
    };
    return tpRows.filter((r) => measured(r, activeTpMetric).length).sort((a, b) => lastValue(b) - lastValue(a));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tpRows, activeTpMetric, model.periods]);
  const TP_TOP = 15;
  const tpShown = tpAll ? tpSorted : tpSorted.slice(0, TP_TOP);

  const entityRowsSorted = useMemo(() => {
    const withData = rows.filter((r) => measured(r, activeMetric).length);
    return [...withData.filter((r) => r.name === highlight), ...withData.filter((r) => r.name !== highlight)];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, activeMetric, highlight, model.periods]);

  const missingNote = en
    ? missingPeriods.length
      ? ` "—": no study in that period; ${missingPeriods.join(", ")} with no study at all.`
      : ` "—": no study in that period.`
    : missingPeriods.length
      ? ` «—»: sin estudio en ese periodo; ${missingPeriods.join(", ")} sin ningún estudio.`
      : " «—»: sin estudio en ese periodo.";

  // Aviso de muestra chica (B-003): nota al pie en cada figura que tenga alguna cifra marcada.
  const anySmall = (list: Row[], m: string) =>
    list.some((row) => periodKeys.some((k) => valueOf(row, m, k) !== null && isSmallBase(baseOf(row, m, k))));
  const smallNote = ` ${smallBaseNote(lang)}`;
  const chartSmall = anySmall([...(hlRow ? [hlRow] : []), ...others], activeMetric);
  const table1Small = anySmall(entityRowsSorted, activeMetric);
  const table2Small = anySmall(tpShown, activeTpMetric);

  const table = (
    tableRows: Row[],
    m: string,
    opts: { highlightName?: string | null; onPick?: (name: string) => void; firstCol: string }
  ) => (
    <div className="mt-4 overflow-x-auto">
      <table className="w-full min-w-[860px] border-collapse tabular-nums">
        <thead>
          <tr className="border-b border-tinta">
            <th scope="col" className="etiqueta py-2.5 pr-3 text-left text-[11px]">
              {opts.firstCol}
            </th>
            {periods.map((p) => (
              <th key={p.key} scope="col" className="etiqueta px-3 py-2.5 text-right text-[11px]">
                {p.label}
              </th>
            ))}
            <th scope="col" className="etiqueta whitespace-nowrap py-2.5 pl-3 text-right text-[11px]">
              {t("Último cambio", "Last change")}
            </th>
          </tr>
        </thead>
        <tbody>
          {tableRows.map((row) => {
            const isHl = opts.highlightName === row.name;
            const lc = lastChange(row, m);
            return (
              <tr
                key={row.name}
                className={`border-b border-filete ${isHl ? "bg-humo" : "bg-white"} ${opts.onPick ? "cursor-pointer hover:bg-humo" : ""}`}
                onClick={opts.onPick ? () => opts.onPick!(row.name) : undefined}
                title={opts.onPick && !isHl ? t("Resaltar en las gráficas", "Highlight in the charts") : undefined}
              >
                <th scope="row" className={`whitespace-nowrap py-3 pr-3 text-left text-[15px] text-tinta ${isHl ? "font-semibold" : "font-normal"}`}>
                  {row.name}
                </th>
                {periods.map((p) => {
                  const v = valueOf(row, m, p.key);
                  const base = v === null ? null : baseOf(row, m, p.key);
                  return (
                    <td
                      key={p.key}
                      className={`px-3 py-3 text-right text-[15px] font-medium ${v === null ? "text-gris" : "text-tinta"}`}
                      title={base !== null ? baseLine(base, lang) : undefined}
                    >
                      {v === null ? "—" : pct(v)}
                      {v !== null && isSmallBase(base) ? <span className="ml-0.5 text-xs font-semibold">{SMALL_BASE_MARK}</span> : null}
                    </td>
                  );
                })}
                <td className="whitespace-nowrap py-3 pl-3 text-right">
                  {lc ? (
                    <span className="flex flex-col items-end leading-tight">
                      <span className="text-[15px] font-semibold" style={{ color: lc.delta < 0 ? COLOR.negativo : COLOR.positivo }}>
                        {signed(lc.delta)}
                      </span>
                      <span className="text-[11px] text-gris">{shortPair(labelOf(lc.from), labelOf(lc.to))}</span>
                    </span>
                  ) : (
                    <span className="text-[15px] text-gris">—</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );

  return (
    <div className="flex flex-col gap-10">
      <div className="flex flex-wrap items-end justify-between gap-6">
        <div className="flex min-w-0 flex-[1_1_640px] flex-col gap-3.5">
          <h1 className="m-0 text-[40px] font-semibold leading-[1.1] tracking-[-0.02em]">{t("Tendencias", "Trends")}</h1>
          <p className="m-0 max-w-[760px] font-serif text-[17px] leading-relaxed text-prosa">
            {en ? (
              <>
                {isYear ? "Year-over-year" : "Quarter-over-quarter"} comparison by {names.singular}. Each key figure is the
                average of the {names.plural} visible in the latest period.
              </>
            ) : (
              <>
                Comparación {isYear ? "año contra año" : "trimestre contra trimestre"} por {names.singular}. Cada cifra clave es el
                promedio de {names.feminine ? "las" : "los"} {names.plural} visibles en el último periodo.
              </>
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div
            role="group"
            aria-label={t("Periodo de comparación", "Comparison period")}
            title={t(
              "El periodo se elige solo: por año si el alcance tiene varios años; por trimestre si tiene uno.",
              "The period is picked automatically: by year if the scope spans several years; by quarter if it has only one."
            )}
            className="flex divide-x divide-filete border border-borde"
          >
            {(["year", "quarter"] as const).map((g) => (
              <span
                key={g}
                aria-current={model.resolved_granularity === g ? "true" : undefined}
                className={`flex min-h-[44px] items-center px-4 text-sm font-medium ${
                  model.resolved_granularity === g ? "bg-marca text-white" : "bg-white text-gris"
                }`}
              >
                {g === "year" ? t("Por año", "By year") : t("Por trimestre", "By quarter")}
              </span>
            ))}
          </div>
          {headerActions}
        </div>
      </div>

      {kpis.length ? (
        <section aria-label={t("Cifras clave", "Key figures")} className="flex flex-col gap-2">
          <div className="grid border-b border-t border-b-filete border-t-tinta bg-white [grid-template-columns:repeat(auto-fit,minmax(200px,1fr))]">
            {kpis.map((k, i) => (
              <div key={k.m} className={`flex flex-col gap-1.5 px-5 pb-[22px] pt-5 ${i < kpis.length - 1 ? "border-r border-filete" : ""}`}>
                <span className="etiqueta text-[11px]">{brandLabel(k.m)}</span>
                <span className="text-[40px] font-semibold leading-none tracking-[-0.02em] tabular-nums">{pct(k.value!)}</span>
                <span
                  className="text-sm font-medium"
                  style={{ color: k.delta === null ? COLOR.gris : k.delta < 0 ? COLOR.negativo : COLOR.positivo }}
                >
                  {k.delta === null
                    ? t(`Sin ${names.plural} comparables`, `No comparable ${names.plural}`)
                    : `${signed(k.delta)} pts vs ${previous ? labelOf(previous) : ""}`}
                </span>
              </div>
            ))}
          </div>
          <p className="m-0 font-serif text-[13px] text-gris">
            {en ? (
              <>
                Simple average of {nowCount} {nowCount === 1 ? names.singular : names.plural} with data in {labelOf(latest)}. The
                change compares only what was measured in {previous ? labelOf(previous) : "the previous period"} and in{" "}
                {labelOf(latest)}
                {comparableNames.length
                  ? comparableNames.length <= 3
                    ? ` (${comparableNames.join(", ")})`
                    : ` (${comparableNames.length} ${names.plural})`
                  : ` (no ${names.singular} measured in both)`}
                , so real changes aren&apos;t confused with changes in what was measured.
              </>
            ) : (
              <>
            Promedio simple de {nowCount} {nowCount === 1 ? names.singular : names.plural} con dato en {labelOf(latest)}. El cambio
            compara solo lo medido en {previous ? labelOf(previous) : "el periodo anterior"} y en {labelOf(latest)}
            {comparableNames.length
              ? comparableNames.length <= 3
                ? ` (${comparableNames.join(", ")})`
                : ` (${comparableNames.length} ${names.plural})`
              : ` (${names.feminine ? "ninguna" : "ningún"} ${names.singular} medid${names.feminine ? "a" : "o"} en ambos)`}
            , para no confundir cambios reales con cambios en qué se midió.
              </>
            )}
          </p>
        </section>
      ) : null}

      <div className="flex flex-wrap items-stretch gap-8">
        <div className="min-w-0 flex-[999_1_640px]">
          <NetworkFigure
            label={t(`Gráfica 1 · ${metricLabel}, % de la base`, `Chart 1 · ${metricLabel}, % of base`)}
            title={t(`Evolución por ${names.singular}`, `Evolution by ${names.singular}`)}
            actions={
              <div className="flex flex-wrap items-center gap-4">
                <InlineSelect
                  label={t("Métrica", "Metric")}
                  value={activeMetric}
                  options={availableMetrics.map((m) => ({ value: m, label: brandLabel(m) }))}
                  onChange={(v) => setMetric(v as TrackingBrandMetricKey)}
                />
                <InlineSelect
                  label={t("Resaltar", "Highlight")}
                  value={highlight ?? ""}
                  options={rows.filter((r) => measured(r, activeMetric).length).map((r) => ({ value: r.name, label: r.name }))}
                  onChange={(v) => setPicked(v)}
                />
              </div>
            }
            note={
              en
                ? `Green line: ${highlight ?? "—"}. Gray: the other ${names.plural}. Dotted segment: periods without data.${
                    missingPeriods.length ? ` ${missingPeriods.join(", ")} with no study.` : ""
                  }`
                : `Línea verde: ${highlight ?? "—"}. Gris: ${names.feminine ? "las demás" : "los demás"} ${names.plural}. Tramo punteado: periodos sin dato.${
                    missingPeriods.length ? ` ${missingPeriods.join(", ")} sin estudio.` : ""
                  }`
            }
            source={`${sourceText}${chartSmall ? smallNote : ""}`}
          >
            {allValues.length ? (
              <div className="overflow-x-auto">
                <svg
                  viewBox={`0 0 ${VB_W} ${VB_H}`}
                  role="img"
                  aria-label={`${metricLabel} ${en ? "for" : "de"} ${highlight ?? ""} ${en ? "by period" : "por periodo"}: ${
                    hlRow ? seriesOf(hlRow).points.map((p) => `${labelOf(p.k)} ${pct(p.v)}`).join(", ") : ""
                  }`}
                  className="block h-auto w-full min-w-[600px] font-sans"
                >
                  <g stroke="#F0F0EC" strokeWidth={1}>
                    {ticks.slice(1).map((t) => (
                      <line key={t} x1={X0} x2={X1 + 20} y1={yOf(t)} y2={yOf(t)} />
                    ))}
                  </g>
                  <line x1={X0} x2={X1 + 20} y1={Y1} y2={Y1} stroke="#C8C8C2" strokeWidth={1} />
                  <g fontSize={12} fill={COLOR.gris} textAnchor="end">
                    {ticks.map((t) => (
                      <text key={t} x={X0 - 12} y={yOf(t) + 4}>
                        {t}%
                      </text>
                    ))}
                  </g>
                  <g fontSize={12} fill={COLOR.gris} textAnchor="middle">
                    {axis.map((k) => (
                      <text key={k} x={xOf(k)} y={Y1 + 24}>
                        {labelOf(k)}
                      </text>
                    ))}
                  </g>

                  {/* Contexto: el resto de entidades en gris. */}
                  {others.map((row) => {
                    const { points, segs } = seriesOf(row);
                    return (
                      <g key={row.name}>
                        <g fill="none" stroke={COLOR.contexto} strokeWidth={2}>
                          {segs.map((s, i) => (
                            <path
                              key={i}
                              d={`M${xOf(s.a.k)} ${yOf(s.a.v).toFixed(1)} L${xOf(s.b.k)} ${yOf(s.b.v).toFixed(1)}`}
                              strokeDasharray={s.dashed ? "4 4" : undefined}
                            />
                          ))}
                        </g>
                        <g fill={COLOR.contexto}>
                          {points.map((p) => (
                            <circle key={p.k} cx={xOf(p.k)} cy={yOf(p.v)} r={3.5}>
                              <title>{`${row.name} · ${labelOf(p.k)}: ${pct(p.v)}${pointBaseText(row, p.k)}`}</title>
                            </circle>
                          ))}
                        </g>
                      </g>
                    );
                  })}

                  {/* Entidad resaltada. */}
                  {hlRow
                    ? (() => {
                        const { points, segs } = seriesOf(hlRow);
                        const last = points[points.length - 1];
                        return (
                          <g>
                            <g fill="none" stroke={COLOR.resaltado} strokeWidth={2.5}>
                              {segs.map((s, i) => (
                                <path
                                  key={i}
                                  d={`M${xOf(s.a.k)} ${yOf(s.a.v).toFixed(1)} L${xOf(s.b.k)} ${yOf(s.b.v).toFixed(1)}`}
                                  strokeDasharray={s.dashed ? "5 4" : undefined}
                                />
                              ))}
                            </g>
                            {points.slice(0, -1).map((p) => (
                              <g key={p.k}>
                                <circle cx={xOf(p.k)} cy={yOf(p.v)} r={4} fill={COLOR.resaltado}>
                                  <title>{`${hlRow.name} · ${labelOf(p.k)}: ${pct(p.v)}${pointBaseText(hlRow, p.k)}`}</title>
                                </circle>
                                <text x={xOf(p.k)} y={yOf(p.v) - 12} fontSize={13} fontWeight={600} fill={COLOR.tinta} textAnchor="middle">
                                  {pct(p.v)}
                                  {isSmallBase(baseOf(hlRow, activeMetric, p.k)) ? SMALL_BASE_MARK : ""}
                                </text>
                              </g>
                            ))}
                            {last ? (
                              <g>
                                <circle cx={xOf(last.k)} cy={yOf(last.v)} r={12} fill={COLOR.grafito} fillOpacity={0.12} />
                                <circle cx={xOf(last.k)} cy={yOf(last.v)} r={5} fill={COLOR.grafito}>
                                  <title>{`${hlRow.name} · ${labelOf(last.k)}: ${pct(last.v)}${pointBaseText(hlRow, last.k)}`}</title>
                                </circle>
                              </g>
                            ) : null}
                          </g>
                        );
                      })()
                    : null}

                  {endLabels.map((item) => (
                    <g key={`l-${item.name}`}>
                      {item.hl ? (
                        <>
                          <text x={X1 + 16} y={item.y} fontSize={14} fontWeight={700} fill={COLOR.resaltado}>
                            {item.name.length > 15 ? `${item.name.slice(0, 14)}…` : item.name}
                            <title>{item.name}</title>
                          </text>
                          <text x={X1 + 16} y={item.y + 18} fontSize={14} fontWeight={700} fill={COLOR.tinta}>
                            {pct(item.end.v)}
                            {item.small ? SMALL_BASE_MARK : ""}
                            {item.early ? (
                              <tspan fontSize={11} fontWeight={400} fill={COLOR.gris}>{` · ${labelOf(item.end.k)}`}</tspan>
                            ) : null}
                          </text>
                        </>
                      ) : (
                        <text x={X1 + 10} y={item.y} fontSize={item.early ? 11 : 12} fill={COLOR.gris}>
                          {item.early
                            ? `${item.name.length > 11 ? `${item.name.slice(0, 10)}…` : item.name} ${pct(item.end.v)}${item.small ? SMALL_BASE_MARK : ""} · ${labelOf(item.end.k)}`
                            : `${item.name.length > 16 ? `${item.name.slice(0, 15)}…` : item.name} ${pct(item.end.v)}${item.small ? SMALL_BASE_MARK : ""}`}
                          <title>{`${item.name} · ${labelOf(item.end.k)}: ${pct(item.end.v)}`}</title>
                        </text>
                      )}
                    </g>
                  ))}
                </svg>
              </div>
            ) : (
              <p className="font-serif text-sm text-gris">
                {t(
                  `No hay datos de ${metricLabel.toLowerCase()} para esta selección.`,
                  `No ${metricLabel.toLowerCase()} data for this selection.`
                )}
              </p>
            )}
          </NetworkFigure>
        </div>

        <div className="flex min-w-0 flex-[1_1_360px]">
          <NetworkFigure
            label={t("Gráfica 2 · cambio vs periodo anterior, pts", "Chart 2 · change vs previous period, pts")}
            title={t("Cambio entre periodos", "Change between periods")}
            source={`${highlight ?? ""}, ${metricLabel.toLowerCase()}. ${sourceText}`}
          >
            {changes.length ? (
              <div className="mt-4 flex flex-col gap-3">
                {changes.map((c) => {
                  const neg = c.delta < 0;
                  const w = `${((Math.abs(c.delta) / maxAbs) * 80).toFixed(1)}%`;
                  const isBig = biggest === c;
                  return (
                    <div key={`${c.from}-${c.to}`} className="grid grid-cols-[96px_minmax(0,1fr)_minmax(0,1fr)] items-center">
                      <span className="text-[13px] font-medium tabular-nums text-gris">{shortPair(labelOf(c.from), labelOf(c.to))}</span>
                      <div className="flex h-[26px] items-center justify-end gap-1.5 border-r border-borde">
                        {neg ? (
                          <>
                            <span className="text-[13px] tabular-nums" style={{ color: COLOR.negativo, fontWeight: isBig ? 700 : 500 }}>
                              {signed(c.delta)}
                            </span>
                            <div className="h-[18px]" style={{ width: w, background: isBig ? COLOR.grafito : COLOR.negativo }} />
                          </>
                        ) : null}
                      </div>
                      <div className="flex h-[26px] items-center gap-1.5">
                        {!neg ? (
                          <>
                            <div className="h-[18px]" style={{ width: w, background: isBig ? COLOR.grafito : COLOR.positivo }} />
                            <span className="text-[13px] tabular-nums" style={{ color: COLOR.positivo, fontWeight: isBig ? 700 : 600 }}>
                              {signed(c.delta)}
                            </span>
                          </>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="mt-4 font-serif text-sm text-gris">
                {highlight
                  ? t(
                      `${highlight} tiene un solo periodo medido: no hay cambio que mostrar.`,
                      `${highlight} has only one measured period: no change to show.`
                    )
                  : t("Sin datos.", "No data.")}
              </p>
            )}
          </NetworkFigure>
        </div>
      </div>

      <NetworkFigure
        label={t(
          `Tabla 1 · ${metricLabel} por ${names.singular} y periodo, % de la base`,
          `Table 1 · ${metricLabel} by ${names.singular} and period, % of base`
        )}
        title={t(`Comparativo por ${names.singular} y periodo`, `Comparison by ${names.singular} and period`)}
        note={t(
          `Clic en una fila para resaltar${names.feminine ? "la" : "lo"} en las gráficas. Último cambio: entre los dos periodos más recientes con dato.`,
          "Click a row to highlight it in the charts. Last change: between the two most recent periods with data."
        )}
        source={`${sourceText}${missingNote}${table1Small ? smallNote : ""}`}
      >
        {table(entityRowsSorted, activeMetric, { highlightName: highlight, onPick: setPicked, firstCol: cap(names.singular) })}
      </NetworkFigure>

      {tpSorted.length ? (
        <NetworkFigure
          label={t(
            `Tabla 2 · ${tpLabel(activeTpMetric)} por touchpoint y periodo, ${TP_METRIC_UNIT[activeTpMetric].es}`,
            `Table 2 · ${tpLabel(activeTpMetric)} by touchpoint and period, ${TP_METRIC_UNIT[activeTpMetric].en}`
          )}
          title={t("Touchpoints por periodo", "Touchpoints by period")}
          actions={
            <InlineSelect
              label={t("Métrica", "Metric")}
              value={activeTpMetric}
              options={tpAvailable.map((m) => ({ value: m, label: tpLabel(m) }))}
              onChange={(v) => setTpMetric(v as TrackingTouchpointMetricKey)}
            />
          }
          note={
            en
              ? `Sorted by the latest measured value. ${
                  tpAll || tpSorted.length <= TP_TOP
                    ? `${tpSorted.length} ${tpSorted.length === 1 ? "touchpoint" : "touchpoints"}.`
                    : `Top ${TP_TOP} of ${tpSorted.length}.`
                }`
              : `Ordenados por el último valor medido. ${
                  tpAll || tpSorted.length <= TP_TOP ? `${tpSorted.length} touchpoints.` : `Los ${TP_TOP} primeros de ${tpSorted.length}.`
                }`
          }
          source={`${sourceText}${missingNote}${table2Small ? smallNote : ""}`}
        >
          {table(tpShown, activeTpMetric, { firstCol: "Touchpoint" })}
          {tpSorted.length > TP_TOP ? (
            <button
              type="button"
              onClick={() => setTpAll((v) => !v)}
              className="mt-3 self-start text-sm font-medium text-marca underline decoration-liquen underline-offset-4"
            >
              {tpAll
                ? t(`Ver solo los ${TP_TOP} primeros`, `Show only the top ${TP_TOP}`)
                : t(`Ver los ${tpSorted.length} touchpoints`, `Show all ${tpSorted.length} touchpoints`)}
            </button>
          ) : null}
        </NetworkFigure>
      ) : null}
    </div>
  );
}
