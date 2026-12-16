"use client";

// Gráfica 1 de Journey (rediseño naawa, lienzo «Main»): flujo grande de la entidad en foco con el
// benchmark de referencia como marca terracota en cada etapa, panel de lectura a la derecha y, debajo,
// el top 5 por Journey Index en flujos pequeños a la misma escala, seleccionables.
// Etapas sin dato se dejan vacías (sin imputar cero): el nodo no se dibuja y sus enlaces tampoco.

import { useLang, type Lang } from "../../../lib/i18n";
import type { JourneyStage } from "../data/journeySchema";
import { stageName } from "../data/stageNames";
import { baseLine, isSmallBase, SMALL_BASE_MARK, smallBaseNote } from "../../../lib/sample-size";

export const FLOW_STAGES: JourneyStage[] = [
  "Brand Awareness",
  "Brand Consideration",
  "Brand Purchase",
  "Brand Satisfaction",
  "Brand Recommendation",
];
/** Nombres de las etapas del flujo, en el orden de FLOW_STAGES. */
export const flowStageNames = (lang: Lang) => FLOW_STAGES.map((stage) => stageName(stage, lang));
const STAGE_SHORT: Record<Lang, string[]> = {
  es: ["Awareness", "Consid.", "Compra", "Satisf.", "Recom."],
  en: ["Awareness", "Consid.", "Purchase", "Satisf.", "Recom."],
};

export type FlowEntity = {
  key: string;
  name: string;
  /** Valores 0..1 por etapa, en el orden de FLOW_STAGES; null = sin dato. */
  values: Array<number | null>;
  csat: number | null;
  nps: number | null;
  index: number | null;
  /** Personas en la base (suma de estudios); null = no se sabe. Para el aviso de muestra chica (B-003). */
  base?: number | null;
};

const COLOR = {
  avanza: "#8FAF98",
  sale: "#E2E2DC", // Filete: la pérdida se lee como superficie neutra, no como dato.
  eje: "#C8C8C2",
  nodo: "#2E7D55",
  bench: "#B4693F",
  critico: "#222623",
  tinta: "#1C2B21",
  prosa: "#3C3C38",
  gris: "#6E6E68",
  pos: "#455F51",
  neg: "#8F5334",
};

const isBenchLabel = (label: string) => {
  const lower = label.toLowerCase();
  return lower.startsWith("benchmark") || lower.endsWith("benchmark");
};
const deRef = (label: string, lang: Lang) =>
  lang === "en"
    ? isBenchLabel(label)
      ? `for the ${label}`
      : `for ${label}`
    : isBenchLabel(label)
      ? `del ${label}`
      : `de ${label}`;
const frenteRef = (label: string, lang: Lang) =>
  lang === "en"
    ? isBenchLabel(label)
      ? `vs. the ${label}`
      : `vs. ${label}`
    : isBenchLabel(label)
      ? `frente al ${label}`
      : `frente a ${label}`;

const MINUS = "−";
const r1 = (n: number) => Math.round(n * 10) / 10;
export const fmtPct = (v: number | null) => (v == null ? "—" : `${(v * 100).toFixed(1)}%`);
/** CSAT/NPS pueden venir en 0..1 o 0..100. */
export const toUnit = (v: number | null | undefined) =>
  typeof v === "number" && Number.isFinite(v) ? (Math.abs(v) <= 1 ? v : v / 100) : null;
export const signed = (v: number, dec = 1) => {
  const s = Math.abs(v).toFixed(dec);
  const eps = dec === 0 ? 0.5 : 0.05;
  return `${v >= eps ? "+" : v <= -eps ? MINUS : "±"}${s}`;
};

/**
 * El Journey Index de un benchmark se calcula contra sí mismo: no es comparable con el de otro
 * benchmark, así que cuando el foco es un benchmark su índice se muestra como referencia.
 */
export const isBenchmarkKey = (key: string) => key.startsWith("__benchmark");
const indexDelta = (entity: FlowEntity, reference: FlowEntity | null) =>
  reference && !isBenchmarkKey(entity.key) && entity.index != null && reference.index != null
    ? entity.index - reference.index
    : null;

const conversion = (values: Array<number | null>, i: number) => {
  const a = values[i];
  const b = values[i + 1];
  if (a == null || b == null || a <= 0) return null;
  return b / a;
};

/** Paso crítico: la conversión con mayor desventaja frente a la referencia; sin referencia, la más baja. */
export function criticalStep(entity: FlowEntity, reference: FlowEntity | null): number | null {
  let best: number | null = null;
  let bestVal = Infinity;
  for (let i = 0; i < FLOW_STAGES.length - 1; i += 1) {
    const c = conversion(entity.values, i);
    if (c == null) continue;
    const rc = reference ? conversion(reference.values, i) : null;
    const val = reference && rc != null ? c - rc : c;
    if (val < bestVal) {
      bestVal = val;
      best = i;
    }
  }
  return best;
}

function biggestLoss(entity: FlowEntity): { step: number; drop: number } | null {
  let out: { step: number; drop: number } | null = null;
  for (let i = 0; i < FLOW_STAGES.length - 1; i += 1) {
    const a = entity.values[i];
    const b = entity.values[i + 1];
    if (a == null || b == null) continue;
    const drop = a - b;
    if (!out || drop > out.drop) out = { step: i, drop };
  }
  return out;
}

type Geometry = {
  x0: number;
  step: number;
  nodeW: number;
  top: number;
  base: number;
  gap: number;
  mk: number;
  /** px por unidad (1 = 100% de la base). */
  scale: number;
};

type Link = {
  j: number;
  rect: string;
  band: string | null;
  labelX: number;
  drop: number;
  crit: boolean;
};

function buildLinks(entity: FlowEntity, g: Geometry, crit: number | null): Link[] {
  const links: Link[] = [];
  const maxBand = g.step - g.nodeW - g.gap - 4;
  for (let j = 0; j < FLOW_STAGES.length - 1; j += 1) {
    const a = entity.values[j];
    const b = entity.values[j + 1];
    if (a == null || b == null) continue;
    const x0 = g.x0 + j * g.step + g.nodeW;
    const x1 = g.x0 + (j + 1) * g.step;
    const keep = Math.min(a, b);
    const y1 = r1(g.top + keep * g.scale);
    const y2 = r1(g.top + a * g.scale);
    const t = Math.min(r1(y2 - y1), maxBand);
    const xb = x0 + g.gap;
    const xo = r1(xb + t);
    links.push({
      j,
      rect: `${x0},${g.top} ${x1},${g.top} ${x1},${y1} ${x0},${y1}`,
      band:
        y2 - y1 > 0.5
          ? `M${x0} ${y1} C${xo} ${y1} ${xo} ${y1} ${xo} ${g.base} L${xb} ${g.base} C${xb} ${y2} ${xb} ${y2} ${x0} ${y2} Z`
          : null,
      labelX: r1(xb + Math.max(t, 0) / 2),
      drop: a - b,
      crit: j === crit,
    });
  }
  return links;
}

function FlowMarks({
  entity,
  reference,
  g,
  crit,
}: {
  entity: FlowEntity;
  reference: FlowEntity | null;
  g: Geometry;
  crit: number | null;
}) {
  const links = buildLinks(entity, g, crit);
  return (
    <>
      <g fill={COLOR.avanza}>
        {links.map((l) => (
          <polygon key={`r${l.j}`} points={l.rect} />
        ))}
      </g>
      {links.map((l) =>
        l.band ? <path key={`l${l.j}`} d={l.band} fill={l.crit ? COLOR.critico : COLOR.sale} /> : null
      )}
      <g fill={COLOR.nodo}>
        {entity.values.map((v, i) =>
          v == null ? null : (
            <rect key={`n${i}`} x={g.x0 + i * g.step} y={g.top} width={g.nodeW} height={r1(Math.max(v * g.scale, 1))} />
          )
        )}
      </g>
      {reference ? (
        <g stroke={COLOR.bench} strokeWidth={g.mk > 5 ? 2.5 : 2}>
          {reference.values.map((v, i) => {
            if (v == null) return null;
            const x = g.x0 + i * g.step;
            const y = r1(g.top + v * g.scale);
            return <line key={`b${i}`} x1={x - g.mk} y1={y} x2={x + g.nodeW + g.mk} y2={y} />;
          })}
        </g>
      ) : null}
    </>
  );
}

const HERO: Omit<Geometry, "scale"> = { x0: 40, step: 180, nodeW: 24, top: 70, base: 370, gap: 20, mk: 8 };
const MINI: Omit<Geometry, "scale"> = { x0: 6, step: 60, nodeW: 10, top: 6, base: 132, gap: 5, mk: 4 };

const maxValue = (entities: Array<FlowEntity | null>) =>
  Math.max(
    0.01,
    ...entities.flatMap((e) => (e ? e.values.filter((v): v is number => typeof v === "number") : []))
  );

function HeroFlow({ entity, reference, crit }: { entity: FlowEntity; reference: FlowEntity | null; crit: number | null }) {
  const { t, lang } = useLang();
  const g: Geometry = { ...HERO, scale: 280 / maxValue([entity, reference]) };
  const links = buildLinks(entity, g, crit);
  const values = entity.values.map(fmtPct).join(", ");
  const aria = t(`Flujo de ${entity.name}: ${values} por etapa`, `${entity.name} flow: ${values} by stage`);
  return (
    <svg viewBox="0 0 800 420" role="img" aria-label={aria} className="block h-auto w-full min-w-[600px] font-sans">
      <FlowMarks entity={entity} reference={reference} g={g} crit={crit} />
      <g fontSize={14} fontWeight={600} fill={COLOR.tinta}>
        {flowStageNames(lang).map((name, i) => (
          <text key={name} x={i === 4 ? 784 : g.x0 + i * g.step} y={26} textAnchor={i === 4 ? "end" : undefined}>
            {name}
          </text>
        ))}
      </g>
      <g fontSize={22} fontWeight={600} fill={COLOR.tinta}>
        {entity.values.map((v, i) => (
          <text key={i} x={i === 4 ? 784 : g.x0 + i * g.step} y={54} textAnchor={i === 4 ? "end" : undefined}>
            {fmtPct(v)}
          </text>
        ))}
      </g>
      {[0, 1, 2, 3].map((j) => {
        const c = conversion(entity.values, j);
        if (c == null) return null;
        const rc = reference ? conversion(reference.values, j) : null;
        const x = g.x0 + j * g.step + 34;
        return (
          <g key={`cv${j}`}>
            <text x={x} y={90} fontSize={14} fontWeight={600} fill={COLOR.tinta}>
              {Math.round(c * 100)}% {t("avanza", "move on")}
            </text>
            {rc != null ? (
              <text x={x} y={106} fontSize={12} fill={COLOR.prosa}>
                bench {Math.round(rc * 100)}%
              </text>
            ) : null}
          </g>
        );
      })}
      <line x1={24} y1={g.base} x2={790} y2={g.base} stroke={COLOR.eje} strokeWidth={1} />
      {links.map((l) => (
        <g key={`lost${l.j}`} textAnchor="middle">
          <text x={l.labelX} y={392} fontSize={14} fontWeight={l.crit ? 700 : 600} fill={l.crit ? COLOR.tinta : COLOR.neg}>
            {l.drop >= 0 ? `${MINUS}${(l.drop * 100).toFixed(1)} pts` : `+${(-l.drop * 100).toFixed(1)} pts`}
          </text>
          <text x={l.labelX} y={410} fontSize={12} fill={COLOR.gris}>
            {l.drop >= 0
              ? l.crit
                ? t("salen · crítico", "drop off · critical")
                : t("salen", "drop off")
              : t("suben", "rise")}
          </text>
        </g>
      ))}
    </svg>
  );
}

/** Color de una diferencia; lo que se redondea a «±0» va en gris (eps en las unidades de `d`). */
function deltaColor(d: number | null, eps: number) {
  if (d == null || Math.abs(d) < eps) return COLOR.gris;
  return d < 0 ? COLOR.neg : COLOR.pos;
}

function ReadingPanel({
  entity,
  reference,
  referenceLabel,
  crit,
  insightsHref,
  insightsCount,
}: {
  entity: FlowEntity;
  reference: FlowEntity | null;
  referenceLabel: string;
  crit: number | null;
  insightsHref?: string;
  insightsCount?: number;
}) {
  const { t, lang } = useLang();
  const stageNames = flowStageNames(lang);
  const loss = biggestLoss(entity);
  const idxDelta = indexDelta(entity, reference);
  const csatDelta = reference && entity.csat != null && reference.csat != null ? entity.csat - reference.csat : null;
  const npsDelta = reference && entity.nps != null && reference.nps != null ? entity.nps - reference.nps : null;
  const cc = crit != null ? conversion(entity.values, crit) : null;
  const cb = crit != null && reference ? conversion(reference.values, crit) : null;
  const critGap = cc != null && cb != null ? signed(Math.round(cc * 100) - Math.round(cb * 100), 0) : "";
  const critDetail =
    cc == null
      ? t("Sin conversiones suficientes para calcularlo.", "Not enough conversions to calculate it.")
      : cb != null
        ? t(
            `${Math.round(cc * 100)}% avanza frente a ${Math.round(cb * 100)}% ${deRef(referenceLabel, lang)} (${critGap} pts).`,
            `${Math.round(cc * 100)}% move on vs. ${Math.round(cb * 100)}% ${deRef(referenceLabel, lang)} (${critGap} pts).`
          )
        : t(
            `La conversión más baja del embudo: ${Math.round(cc * 100)}% avanza.`,
            `The lowest conversion in the funnel: ${Math.round(cc * 100)}% move on.`
          );

  return (
    <aside
      aria-label={t("Lectura del embudo", "Funnel reading")}
      className="flex min-w-0 flex-[1_1_280px] flex-col gap-[18px] border-filete pt-6 md:border-l md:pl-7 md:pt-0"
    >
      <div className="flex flex-col gap-1">
        <span className="etiqueta text-[11px]">Journey Index</span>
        <div className="flex items-baseline gap-2.5">
          <span className="text-5xl font-semibold leading-none tracking-[-0.02em] tabular-nums">
            {entity.index == null ? "—" : Math.round(entity.index)}
          </span>
          <span className="text-sm font-semibold" style={{ color: deltaColor(idxDelta, 0.5) }}>
            {idxDelta == null ? t("referencia", "reference") : `${signed(idxDelta, 0)} vs ${referenceLabel}`}
          </span>
        </div>
      </div>
      <div className="h-px bg-filete" />
      <div className="flex flex-col gap-1.5">
        <span className="etiqueta text-[11px]">{t("Paso crítico", "Critical step")}</span>
        <span className="text-lg font-semibold">
          {crit == null ? "—" : `${stageNames[crit]} → ${stageNames[crit + 1]}`}
        </span>
        <span className="font-serif text-sm text-prosa">{critDetail}</span>
      </div>
      <div className="flex flex-col gap-1.5">
        <span className="etiqueta text-[11px]">{t("Mayor salida", "Largest drop-off")}</span>
        <span className="text-lg font-semibold">
          {loss ? `${stageNames[loss.step]} → ${stageNames[loss.step + 1]}` : "—"}
        </span>
        <span className="font-serif text-sm text-prosa">
          {loss
            ? t(
                `Salen ${(loss.drop * 100).toFixed(1)} pts de la base en este paso.`,
                `${(loss.drop * 100).toFixed(1)} pts of the base drop off at this step.`
              )
            : t("Sin datos suficientes.", "Not enough data.")}
        </span>
      </div>
      <div className="h-px bg-filete" />
      <div className="grid grid-cols-2 gap-3">
        {(
          [
            ["CSAT", entity.csat, csatDelta],
            ["NPS", entity.nps, npsDelta],
          ] as const
        ).map(([label, value, delta]) => (
          <div key={label} className="flex flex-col gap-1">
            <span className="etiqueta text-[11px]">{label}</span>
            <span className="text-2xl font-semibold tabular-nums">{fmtPct(value)}</span>
            <span className="text-[13px] font-medium" style={{ color: deltaColor(delta, 0.0005) }}>
              {delta == null ? t("referencia", "reference") : `${signed(delta * 100)} pts`}
            </span>
          </div>
        ))}
      </div>
      <div className="flex-1" />
      {insightsHref && insightsCount ? (
        <a
          href={insightsHref}
          className="text-[15px] font-medium text-marca underline decoration-liquen underline-offset-4 hover:text-tinta"
        >
          {t(
            `Ver los ${insightsCount} hallazgos`,
            insightsCount === 1 ? "See the 1 finding" : `See the ${insightsCount} findings`
          )}
        </a>
      ) : null}
    </aside>
  );
}

function MiniFlow({
  entity,
  rank,
  reference,
  scale,
  selected,
  onSelect,
}: {
  entity: FlowEntity;
  rank: number;
  reference: FlowEntity | null;
  scale: number;
  selected: boolean;
  onSelect: () => void;
}) {
  const { t, lang } = useLang();
  const crit = criticalStep(entity, reference);
  const g: Geometry = { ...MINI, scale };
  const indexText = entity.index == null ? t("sin dato", "no data") : String(Math.round(entity.index));
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      aria-label={t(
        `${entity.name}, Journey Index ${indexText}. Ver en el embudo principal`,
        `${entity.name}, Journey Index ${indexText}. View in the main funnel`
      )}
      className={`flex flex-col gap-2 px-3.5 pb-3 pt-3.5 text-left text-tinta transition-colors ${
        selected ? "border-2 border-marca bg-niebla" : "border border-filete bg-white hover:border-borde"
      }`}
    >
      <span className="flex w-full items-baseline gap-2">
        <span className="font-semibold text-xs tabular-nums text-marca">{String(rank).padStart(2, "0")}</span>
        <span className="min-w-0 flex-1 truncate text-[15px] font-semibold">
          {entity.name}
          {isSmallBase(entity.base) ? <span title={baseLine(entity.base!, lang)}> {SMALL_BASE_MARK}</span> : null}
        </span>
        <span className="text-lg font-semibold tabular-nums">{entity.index == null ? "—" : Math.round(entity.index)}</span>
      </span>
      <svg viewBox="0 0 260 140" aria-hidden="true" className="block h-auto w-full">
        <FlowMarks entity={entity} reference={reference} g={g} crit={crit} />
        <line x1={0} y1={132} x2={260} y2={132} stroke={COLOR.eje} strokeWidth={1} />
      </svg>
      <span className="text-xs text-prosa">
        {t("Crítico:", "Critical:")}{" "}
        <span className="font-semibold">
          {crit == null ? "—" : `${STAGE_SHORT[lang][crit]} → ${STAGE_SHORT[lang][crit + 1]}`}
        </span>
      </span>
    </button>
  );
}

/** Cifras clave de la entidad en foco frente a su referencia (filete de Tinta arriba, celdas con filete). */
export function FocusKpis({
  focus,
  reference,
  referenceLabel,
}: {
  focus: FlowEntity;
  reference: FlowEntity | null;
  referenceLabel: string;
}) {
  const { t, lang } = useLang();
  const stageNames = flowStageNames(lang);
  const focusSmall = isSmallBase(focus.base);
  const items: Array<{ label: string; value: string; delta: number | null; unit: string }> = [
    ...[0, 1, 2].map((i) => ({
      label: stageNames[i],
      value: fmtPct(focus.values[i]),
      delta: reference && focus.values[i] != null && reference.values[i] != null ? (focus.values[i]! - reference.values[i]!) * 100 : null,
      unit: " pts",
    })),
    {
      label: "CSAT",
      value: fmtPct(focus.csat),
      delta: reference && focus.csat != null && reference.csat != null ? (focus.csat - reference.csat) * 100 : null,
      unit: " pts",
    },
    {
      label: "NPS",
      value: fmtPct(focus.nps),
      delta: reference && focus.nps != null && reference.nps != null ? (focus.nps - reference.nps) * 100 : null,
      unit: " pts",
    },
    {
      label: "Journey Index",
      value: focus.index == null ? "—" : String(Math.round(focus.index)),
      delta: indexDelta(focus, reference),
      unit: "",
    },
  ];
  return (
    <section
      aria-label={t("Cifras clave", "Key figures")}
      className="grid border-b border-t border-b-filete border-t-tinta bg-white [grid-template-columns:repeat(auto-fit,minmax(170px,1fr))]"
    >
      {items.map((item) => (
        <div key={item.label} className="flex flex-col gap-1.5 border-r border-filete px-5 pb-[22px] pt-5">
          <span className="etiqueta text-[11px]">{item.label}</span>
          <span className="text-[40px] font-semibold leading-none tracking-[-0.02em] tabular-nums">
            {item.value}
            {focusSmall && item.value !== "—" ? (
              <span className="ml-1 align-top text-lg font-semibold" title={baseLine(focus.base!, lang)}>
                {SMALL_BASE_MARK}
              </span>
            ) : null}
          </span>
          <span className="text-sm font-medium tabular-nums" style={{ color: deltaColor(item.delta, item.unit ? 0.05 : 0.5) }}>
            {item.delta == null
              ? reference && !(item.label === "Journey Index" && isBenchmarkKey(focus.key))
                ? t("sin dato", "no data")
                : t("referencia", "reference")
              : `${signed(item.delta, item.unit ? 1 : 0)}${item.unit} vs ${referenceLabel}`}
          </span>
        </div>
      ))}
    </section>
  );
}

export type JourneyFlowProps = {
  focus: FlowEntity;
  /** Referencia contra la que se compara el foco (marcas terracota y deltas). */
  reference: FlowEntity | null;
  referenceLabel: string;
  /** Entidad «benchmark de la selección», seleccionable con su propio botón. */
  benchmark: FlowEntity;
  /** Referencia del top 5 (el benchmark de la selección). */
  topReference: FlowEntity | null;
  top: FlowEntity[];
  levelLabelPlural: string;
  levelLabelSingular?: string;
  onSelect: (key: string) => void;
  insightsHref?: string;
  insightsCount?: number;
  source: string;
};

export default function JourneyFlow({
  focus,
  reference,
  referenceLabel,
  benchmark,
  topReference,
  top,
  levelLabelPlural,
  levelLabelSingular,
  onSelect,
  insightsHref,
  insightsCount,
  source,
}: JourneyFlowProps) {
  const { t, lang } = useLang();
  const singular = levelLabelSingular ?? t("elemento", "item");
  const isBench = focus.key === benchmark.key;
  const crit = criticalStep(focus, reference);
  const miniScale = 110 / maxValue([...top, topReference]);

  return (
    <figure className="m-0 flex flex-col border border-filete bg-white">
      <div className="flex flex-col gap-2 px-8 pb-2 pt-8">
        <span className="etiqueta text-[11px]">
          {t(
            "Gráfica 1 · pts de la base que avanzan y que salen en cada etapa",
            "Chart 1 · pts of the base that move on and drop off at each stage"
          )}
        </span>
        <h2 className="m-0 text-[28px] font-medium leading-tight tracking-[-0.01em]">{t("Embudo de marca", "Brand funnel")}</h2>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 font-serif text-sm text-gris">
          <span className="flex items-center gap-1.5">
            <span className="h-3.5 w-2.5 bg-serie-1" />
            {t("% en la etapa", "% at the stage")}
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-[18px] bg-calor-3" />
            {t("avanza", "moves on")}
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-[18px] bg-filete" />
            {t("sale", "drops off")}
          </span>
          {reference ? (
            <span className="flex items-center gap-1.5">
              <span className="h-0.5 w-[18px] bg-terracota-grafica" />
              {referenceLabel}
            </span>
          ) : null}
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-[18px] bg-grafito" />
            {t("paso crítico", "critical step")}
          </span>
        </div>
      </div>

      <div className="flex flex-wrap px-8 pb-6 pt-4">
        <div className="flex min-w-0 flex-[999_1_620px] flex-col gap-1 md:pr-8">
          <div className="flex flex-wrap items-baseline gap-3">
            <span className="text-[22px] font-semibold">{focus.name}</span>
            {focus.base ? (
              <span className={`text-sm ${isSmallBase(focus.base) ? "font-medium text-prosa" : "text-gris"}`}>
                {baseLine(focus.base, lang)}
              </span>
            ) : null}
            {reference ? <span className="text-sm text-gris">{frenteRef(referenceLabel, lang)}</span> : null}
          </div>
          <div className="overflow-x-auto">
            <HeroFlow entity={focus} reference={reference} crit={crit} />
          </div>
        </div>
        <ReadingPanel
          entity={focus}
          reference={reference}
          referenceLabel={referenceLabel}
          crit={crit}
          insightsHref={insightsHref}
          insightsCount={insightsCount}
        />
      </div>

      <div className="flex flex-col gap-4 border-t border-filete bg-humo px-8 pb-7 pt-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-col gap-1">
            <span className="etiqueta text-[11px] text-marca">
              {top.length >= 5 ? `Top 5 ${levelLabelPlural}` : levelLabelPlural}{" "}
              {t("por Journey Index · misma escala", "by Journey Index · same scale")}
            </span>
            <span className="font-serif text-sm text-gris">
              {top.length >= 2
                ? t(
                    "El nivel sigue a tu selección: sectores, subsectores, categorías o marcas. Elige uno para verlo arriba.",
                    "The level follows your selection: sectors, subsectors, categories or brands. Pick one to see it above."
                  )
                : t(
                    "El nivel sigue a tu selección: sectores, subsectores, categorías o marcas.",
                    "The level follows your selection: sectors, subsectors, categories or brands."
                  )}
            </span>
          </div>
          <button
            type="button"
            onClick={() => onSelect(benchmark.key)}
            aria-pressed={isBench}
            className={`min-h-[44px] border border-marca px-4 text-sm font-medium transition-colors ${
              isBench ? "bg-marca text-white" : "bg-white text-marca hover:bg-niebla"
            }`}
          >
            {benchmark.name}
          </button>
        </div>
        {top.length >= 2 ? (
          <div className="grid grid-cols-1 gap-3 min-[520px]:grid-cols-2 md:grid-cols-3 xl:grid-cols-5">
            {top.map((entity, i) => (
              <MiniFlow
                key={entity.key}
                entity={entity}
                rank={i + 1}
                reference={topReference}
                scale={miniScale}
                selected={entity.key === focus.key}
                onSelect={() => onSelect(entity.key)}
              />
            ))}
          </div>
        ) : (
          <p className="font-serif text-sm text-gris">
            {top.length === 1
              ? t(
                  `Solo hay ${/a$/.test(singular) ? "una" : "un"} ${singular} en esta selección (${top[0].name}), así que no hay comparativa. Elige otro nivel en la barra de alcance para comparar.`,
                  `There is only one ${singular} in this selection (${top[0].name}), so there is nothing to compare. Pick another level in the scope bar to compare.`
                )
              : t(`No hay ${levelLabelPlural} con datos en esta selección.`, `No ${levelLabelPlural} with data in this selection.`)}
          </p>
        )}
      </div>

      <div className="flex flex-col gap-1 border-t border-filete px-8 pb-4 pt-3">
        <p className="m-0 font-serif text-[13px] text-gris">{source}</p>
        {[focus, reference, ...top].some((entity) => isSmallBase(entity?.base)) ? (
          <p className="m-0 font-serif text-[13px] text-prosa">{smallBaseNote(lang)}</p>
        ) : null}
      </div>
    </figure>
  );
}
