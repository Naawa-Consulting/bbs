"use client";

// Vista «En el tiempo» (lienzo «Network-Tiempo»): evolución de la métrica por touchpoint, año por año.
// La red no trae cortes por año, así que se pide una vez por año (máximo 3 a la vez) con el mismo
// alcance. Valor de un touchpoint en un año = promedio ponderado por base (n_base) del valor de sus
// enlaces con marcas. Tres touchpoints en color, dos de contexto en gris; tramo punteado donde falta un
// año; punto negro en el máximo de cada serie en color. Panel lateral: mayores cambios entre los dos
// últimos años con dato. Botón «Reproducir»: dibuja las series año por año con la escala fija.

import { useEffect, useMemo, useState } from "react";

import NetworkFigure, { METRIC_NOUN, METRIC_UNIT } from "./NetworkFigure";
import { useLang } from "../../../lib/i18n";

import type { DNMetric } from "./types";

type YearSeries = Map<string, number>; // touchpoint label -> valor 0..1

type NetworkPayload = {
  ok?: boolean;
  nodes?: Array<{ id: string; type: string; label: string }>;
  links?: Array<{
    source: string;
    target: string;
    type: string;
    n_base?: number | null;
    w_recall_raw?: number | null;
    w_consideration_raw?: number | null;
    w_purchase_raw?: number | null;
  }>;
};

const COLORS = ["#2E7D55", "#9AAE45", "#B4693F"];
// Texto en color de serie: tonos de texto de la marca (#9AAE45 no llega a 3:1 sobre blanco y #B4693F
// es solo para marcas de gráfica).
const TEXT_COLORS = ["#2E7D55", "#66752A", "#8F5334"];
const CONTEXT = "#C8C8C2";
const MINUS = "−";

const metricOf = (link: NonNullable<NetworkPayload["links"]>[number], metric: DNMetric) => {
  const v = metric === "purchase" ? link.w_purchase_raw : metric === "consideration" ? link.w_consideration_raw : link.w_recall_raw;
  return typeof v === "number" && Number.isFinite(v) ? v : null;
};

function summarize(payload: NetworkPayload, metric: DNMetric): YearSeries {
  const label = new Map((payload.nodes ?? []).filter((n) => n.type === "touchpoint").map((n) => [n.id, n.label]));
  const acc = new Map<string, { sum: number; w: number }>();
  for (const link of payload.links ?? []) {
    if (link.type !== "primary_tp_brand") continue;
    const v = metricOf(link, metric);
    const name = label.get(link.source);
    if (v == null || !name) continue;
    const w = typeof link.n_base === "number" && link.n_base > 0 ? link.n_base : 1;
    const cur = acc.get(name) ?? { sum: 0, w: 0 };
    cur.sum += v * w;
    cur.w += w;
    acc.set(name, cur);
  }
  const out: YearSeries = new Map();
  for (const [name, { sum, w }] of acc) if (w > 0) out.set(name, sum / w);
  return out;
}

const signedPts = (d: number) => {
  const pts = d * 100;
  return `${pts >= 0.05 ? "+" : pts <= -0.05 ? MINUS : "±"}${Math.abs(pts).toFixed(1)} pts`;
};

export default function TimeView({
  baseQuery,
  years,
  metricMode,
  sourcePrefix,
}: {
  /** Query de /network sin el parámetro `years`. */
  baseQuery: string;
  /** Años a consultar, ascendentes. */
  years: string[];
  metricMode: DNMetric;
  sourcePrefix: string;
}) {
  const { t } = useLang();
  const [byYear, setByYear] = useState<Map<string, YearSeries>>(new Map());
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [picked, setPicked] = useState<string[] | null>(null);
  // Reproducción: índice del último año visible del eje; null = todos los años (sin reproducir).
  const [playIdx, setPlayIdx] = useState<number | null>(null);

  const yearsKey = years.join(",");
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setLoading(true);
    setFailed(false);
    setByYear(new Map());
    setPlayIdx(null);
    const queue = years.slice();
    const results = new Map<string, YearSeries>();
    const worker = async () => {
      while (queue.length && active) {
        const year = queue.shift()!;
        try {
          const params = new URLSearchParams(baseQuery);
          params.set("years", year);
          const response = await fetch(`/network?${params.toString()}`, { signal: controller.signal });
          const payload = (await response.json()) as NetworkPayload;
          if (response.ok && payload.ok !== false) results.set(year, summarize(payload, metricMode));
        } catch {
          if (!active) return;
        }
      }
    };
    Promise.all([worker(), worker(), worker()]).then(() => {
      if (!active) return;
      setByYear(new Map(results));
      setFailed(results.size === 0 && years.length > 0);
      setLoading(false);
    });
    return () => {
      active = false;
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseQuery, yearsKey, metricMode]);

  const model = useMemo(() => {
    const withData = years.filter((y) => (byYear.get(y)?.size ?? 0) > 0);
    const last = withData[withData.length - 1];
    const prev = withData[withData.length - 2];
    const all = new Set<string>();
    for (const series of byYear.values()) for (const name of series.keys()) all.add(name);
    const latest = last ? byYear.get(last)! : new Map<string, number>();
    const ranked = Array.from(all).sort((a, b) => (latest.get(b) ?? 0) - (latest.get(a) ?? 0));
    const changes =
      last && prev
        ? Array.from(all)
            .map((name) => {
              const a = byYear.get(prev)!.get(name);
              const b = byYear.get(last)!.get(name);
              return a != null && b != null ? { name, delta: b - a } : null;
            })
            .filter((c): c is { name: string; delta: number } => Boolean(c))
            .sort((x, y) => Math.abs(y.delta) - Math.abs(x.delta))
            .slice(0, 6)
        : [];
    return { withData, last, prev, ranked, changes };
  }, [byYear, years]);

  const colored = (picked ?? model.ranked.slice(0, 3)).filter((name) => model.ranked.includes(name)).slice(0, 3);
  const context = model.ranked.filter((name) => !colored.includes(name)).slice(0, 2);

  const togglePick = (name: string) => {
    const current = colored;
    if (current.includes(name)) setPicked(current.filter((n) => n !== name));
    else setPicked([...current.slice(-2), name]);
  };

  // Eje continuo entre el primer y el último año con datos: un año sin estudio queda como hueco
  // (tramo punteado) en lugar de desaparecer del eje.
  const axisYears = (() => {
    if (!model.withData.length) return years;
    const first = Number(model.withData[0]);
    const last = Number(model.withData[model.withData.length - 1]);
    return Array.from({ length: last - first + 1 }, (_, i) => String(first + i));
  })();

  // Avanza un año cada 0.9 s y al llegar al último vuelve a mostrar todo.
  const axisLength = axisYears.length;
  useEffect(() => {
    if (playIdx === null) return;
    const handle = setTimeout(() => setPlayIdx(playIdx < axisLength - 1 ? playIdx + 1 : null), 900);
    return () => clearTimeout(handle);
  }, [playIdx, axisLength]);
  const playing = playIdx !== null;
  const visibleUntil = playIdx === null ? axisYears.length - 1 : playIdx;
  const currentYear = playing ? axisYears[visibleUntil] : model.last;

  // Geometría del gráfico.
  const VB_W = 900;
  const VB_H = 380;
  const X0 = 70;
  const X1 = 780;
  const Y0 = 24;
  const Y1 = 330;
  const span = Math.max(1, axisYears.length - 1);
  const xOf = (year: string) => X0 + ((axisYears.indexOf(year) / span) * (X1 - X0));
  const shown = [...colored, ...context];
  const maxV = Math.max(
    0.01,
    ...shown.flatMap((name) => axisYears.map((y) => byYear.get(y)?.get(name) ?? 0))
  );
  const step = maxV > 0.3 ? 0.1 : maxV > 0.12 ? 0.05 : maxV > 0.06 ? 0.02 : 0.01;
  const yMax = Math.ceil(maxV / step) * step;
  const yOf = (v: number) => Y1 - (v / yMax) * (Y1 - Y0);
  const ticks = Array.from({ length: Math.round(yMax / step) + 1 }, (_, i) => i * step);

  const segments = (name: string) => {
    // La escala (maxV) usa todos los años; aquí solo entran los visibles, para que al reproducir los
    // ejes no salten.
    const points = axisYears
      .slice(0, visibleUntil + 1)
      .map((y) => ({ y, v: byYear.get(y)?.get(name) }))
      .filter((p): p is { y: string; v: number } => typeof p.v === "number");
    const segs: Array<{ points: string; dashed: boolean }> = [];
    for (let i = 0; i < points.length - 1; i += 1) {
      const a = points[i];
      const b = points[i + 1];
      const gap = axisYears.indexOf(b.y) - axisYears.indexOf(a.y) > 1;
      segs.push({ points: `${xOf(a.y)},${yOf(a.v).toFixed(1)} ${xOf(b.y)},${yOf(b.v).toFixed(1)}`, dashed: gap });
    }
    return { points, segs };
  };

  const missing = axisYears.filter((y) => !model.withData.includes(y));
  const source = `${sourcePrefix}${
    missing.length ? t(` ${missing.join(", ")} sin datos de touchpoints.`, ` ${missing.join(", ")}: no touchpoint data.`) : ""
  }`;

  // Etiquetas al final de cada serie, separadas al menos 15 px en vertical para que no se encimen.
  const endLabels = (() => {
    const items = [...colored.map((name, ci) => ({ name, ci, context: false })), ...context.map((name) => ({ name, ci: -1, context: true }))]
      .map((item) => {
        const pts = segments(item.name).points;
        const end = pts[pts.length - 1];
        return end ? { ...item, end, y: yOf(end.v) + 4 } : null;
      })
      .filter((item): item is NonNullable<typeof item> => Boolean(item))
      .sort((a, b) => a.y - b.y);
    for (let i = 1; i < items.length; i += 1) {
      if (items[i].y - items[i - 1].y < 15) items[i].y = items[i - 1].y + 15;
    }
    return items;
  })();

  return (
    <NetworkFigure
      label={t(`Gráfica 1 · ${METRIC_UNIT.es[metricMode]} por touchpoint`, `Chart 1 · ${METRIC_UNIT.en[metricMode]} by touchpoint`)}
      title={t("Evolución de touchpoints", "Touchpoint trends")}
      note={t(
        "Tres touchpoints en color y dos de contexto en gris. Tramo punteado: años sin dato. Punto negro: el valor más alto entre las series en color. Valor anual: promedio ponderado por base de las marcas medidas.",
        "Three touchpoints in color and two for context in gray. Dashed segment: years without data. Black dot: the highest value across the colored series. Annual value: base-weighted average across measured brands."
      )}
      source={source}
      actions={
        !loading && !failed && axisYears.length > 1 && model.withData.length ? (
          <button
            type="button"
            aria-pressed={playing}
            onClick={() => setPlayIdx(playing ? null : 0)}
            className="flex h-10 items-center gap-2 border border-borde bg-white px-4 text-sm font-medium text-marca hover:border-marca"
          >
            <span aria-hidden="true" className="text-xs">{playing ? "■" : "▶"}</span>
            {playing ? t("Detener", "Stop") : t("Reproducir", "Play")}
          </button>
        ) : null
      }
    >
      {loading ? (
        <div className="h-[380px] animate-pulse bg-humo" aria-label={t("Cargando la evolución", "Loading trends")} />
      ) : failed || !model.withData.length ? (
        <p className="font-serif text-sm text-gris">{t("No hay datos por año para esta selección.", "No yearly data for this selection.")}</p>
      ) : (
        <div className="flex flex-wrap items-stretch gap-8">
          <div className="min-w-0 flex-[999_1_560px]">
            {playing ? (
              <span className="sr-only" aria-live="polite">
                {currentYear}
              </span>
            ) : null}
            <svg
              viewBox={`0 0 ${VB_W} ${VB_H}`}
              role="img"
              aria-label={t(
                `${METRIC_NOUN.es[metricMode]} por año de ${colored.join(", ")}`,
                `${METRIC_NOUN.en[metricMode]} by year for ${colored.join(", ")}`
              )}
              className="block h-auto w-full font-sans"
            >
              <g stroke="#F0F0EC" strokeWidth={1}>
                {ticks.map((tick) => (
                  <line key={tick} x1={X0} x2={X1} y1={yOf(tick)} y2={yOf(tick)} />
                ))}
              </g>
              <g fontSize={12} fill="#6E6E68" textAnchor="end">
                {ticks.map((tick) => (
                  <text key={tick} x={X0 - 10} y={yOf(tick) + 4}>
                    {Math.round(tick * 1000) / 10}%
                  </text>
                ))}
              </g>
              <g fontSize={12} fill="#6E6E68" textAnchor="middle">
                {axisYears.map((y) => (
                  <text key={y} x={xOf(y)} y={Y1 + 24} fill={y === currentYear ? "#1C2B21" : "#6E6E68"} fontWeight={y === currentYear ? 600 : 400}>
                    {y}
                  </text>
                ))}
              </g>
              <g fill="none" strokeWidth={1.5}>
                {context.map((name) =>
                  segments(name).segs.map((seg, i) => (
                    <polyline key={`${name}-${i}`} points={seg.points} stroke={CONTEXT} strokeDasharray={seg.dashed ? "5 4" : undefined} />
                  ))
                )}
              </g>
              {colored.map((name, ci) => {
                const { points, segs } = segments(name);
                return (
                  <g key={name}>
                    <g fill="none" strokeWidth={2.5} stroke={COLORS[ci]}>
                      {segs.map((seg, i) => (
                        <polyline key={i} points={seg.points} strokeDasharray={seg.dashed ? "5 4" : undefined} />
                      ))}
                    </g>
                    <g fill={COLORS[ci]}>
                      {points.map((p) => (
                        <circle key={p.y} cx={xOf(p.y)} cy={yOf(p.v)} r={4} />
                      ))}
                    </g>
                  </g>
                );
              })}
              {/* Un solo dato resaltado por gráfica: el máximo entre las series en color. */}
              {(() => {
                const peak = colored
                  .flatMap((name) => segments(name).points)
                  .reduce<{ y: string; v: number } | null>((best, p) => (!best || p.v > best.v ? p : best), null);
                return peak ? <circle cx={xOf(peak.y)} cy={yOf(peak.v)} r={5.5} fill="#222623" /> : null;
              })()}
              {endLabels.map((item) => (
                <text
                  key={`l-${item.name}`}
                  x={xOf(item.end.y) + 12}
                  y={item.y}
                  fontSize={item.context ? 12 : 13}
                  fontWeight={item.context ? 400 : 600}
                  fill={item.context ? "#6E6E68" : TEXT_COLORS[item.ci]}
                >
                  {item.name}
                  {item.context ? "" : ` ${(item.end.v * 100).toFixed(1)}%`}
                </text>
              ))}
            </svg>
          </div>

          <aside className="flex min-w-0 flex-[1_1_260px] flex-col gap-3 border-filete md:border-l md:pl-7">
            <span className="etiqueta text-[11px]">
              {t("Mayores cambios", "Biggest changes")}{model.prev && model.last ? ` · ${model.prev} → ${model.last}` : ""}
            </span>
            {model.changes.length ? (
              <div className="flex flex-col">
                {model.changes.map((change, i) => {
                  const isColored = colored.includes(change.name);
                  return (
                    <button
                      key={change.name}
                      type="button"
                      aria-pressed={isColored}
                      title={isColored ? t("Quitar del gráfico", "Remove from chart") : t("Mostrar en color", "Show in color")}
                      onClick={() => togglePick(change.name)}
                      className="flex items-baseline justify-between gap-3 border-b border-filete py-3 text-left hover:bg-humo"
                    >
                      <span className={`text-[15px] ${i === 0 ? "font-semibold" : "font-medium"}`}>
                        {isColored ? <span className="mr-2 inline-block h-2.5 w-2.5" style={{ background: COLORS[colored.indexOf(change.name)] }} /> : null}
                        {change.name}
                      </span>
                      <span
                        className={`shrink-0 text-base tabular-nums ${i === 0 ? "font-bold" : "font-semibold"}`}
                        style={{ color: change.delta < 0 ? "#8F5334" : "#455F51" }}
                      >
                        {signedPts(change.delta)}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="font-serif text-sm text-gris">{t("Hace falta más de un año con datos para comparar.", "At least two years with data are needed to compare.")}</p>
            )}
            <p className="m-0 font-serif text-[13px] text-gris">{t("Clic en un touchpoint para pasarlo a color (hasta tres).", "Click a touchpoint to show it in color (up to three).")}</p>
          </aside>
        </div>
      )}
    </NetworkFigure>
  );
}
