"use client";

// Vista «Red» del rediseño naawa (lienzo «Network»): red radial sobre Verde Marca.
// Izquierda: las entidades del nivel elegido — sectores, subsectores o categorías (modo por nivel) o
// marcas (solo para quien tiene habilitado el nivel de marca) —, agrupadas bajo su sector y con su
// nombre. Derecha: los touchpoints en 6 tipos de medio.
//
// Capa de interpretación: como todos los estudios tienden a medir todos los touchpoints, «hay una línea»
// deja de informar. Por eso:
// - Tamaño del touchpoint = valor promedio de la métrica (ponderado por n_base) en lo visible, no número
//   de conexiones. Igual para las entidades de la izquierda.
// - Índice de cada conexión, por perfil: peso del touchpoint en la mezcla de la entidad (su valor ÷ la
//   suma de sus valores) ÷ peso del touchpoint en la mezcla promedio sobre los mismos touchpoints × 100.
//   Así una entidad grande en todo no destaca en todo: destaca donde su mezcla es distinta.
//   «Destacada» = índice ≥ 120, con al menos 3 entidades en el touchpoint y 3 touchpoints en la entidad.
//   En modo «Destacadas» solo esas se marcan; el resto queda tenue.
// - Al pasar el cursor o fijar un punto, los del otro lado cambian de tamaño según su valor con él, y
//   los destacados se pintan en verde.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { useLang } from "../../../lib/i18n";
import { baseLine, isSmallBase, SMALL_BASE_MARK } from "../../../lib/sample-size";
import { getLinkBase } from "./helpers";
import { MEDIA_TYPE_ORDER, mediaTypeLabel, mediaTypeOf, type MediaType } from "../mediaTypes";
import { METRIC_NOUN } from "./NetworkFigure";

export type RadialNode = {
  id: string;
  /** «brand» = entidad de la izquierda (marca o grupo del nivel); «touchpoint» = derecha. */
  type: string;
  label: string;
  /** Sector de la entidad: para «Resaltar». */
  sector?: string | null;
  /**
   * Ruta de grupos de la entidad, de lo general a lo particular: [sector], [sector, subsector] o
   * [sector, subsector, categoría]. El primero es el encabezado; los demás, rótulos intermedios.
   * Vacía = sin agrupar (p. ej. los propios sectores).
   */
  groups?: string[];
  /** Línea secundaria del panel de detalle. */
  detail?: string | null;
};

export type RadialLink = {
  source: string;
  target: string;
  type: string;
  w_recall_raw?: number | null;
  w_consideration_raw?: number | null;
  w_purchase_raw?: number | null;
  /** Peso de la conexión (filas de estudio detrás del valor). No es una base de respondentes. */
  n_base?: number | null;
  /** Personas en la base (B-003): de la marca (recall) y de quienes la recuerdan ahí (consideración/compra). */
  n_people?: number | null;
  n_recall?: number | null;
};

export type RadialMetric = "recall" | "consideration" | "purchase";
/** «featured»: solo se marcan las conexiones que pesan más que en la mezcla promedio; «all»: todas, intensidad por valor. */
export type RadialLinkMode = "featured" | "all";
export type RadialLevel = "sector" | "subsector" | "category";

/** Cómo nombrar a las entidades de la izquierda. */
export type RadialEntity = {
  plural: string; // «marcas», «sectores»…
  singular: string; // «marca», «sector»…
  feminine: boolean;
  /** Frase para «Cómo leerla»: «una marca, agrupada por sector y categoría». */
  description: string;
  /** Lo mismo en inglés (sin género): «brands», «brand», «a brand, grouped by sector». */
  en: { plural: string; singular: string; description: string };
};

const COLOR = {
  linea: "#CFDBA3",
  lineaResaltada: "#A3B56A",
  punto: "#F6F6F4",
  texto: "#F6F6F4",
  arco: "#8FAF98",
  hover: "#FFFFFF",
};

// Geometría (unidades del viewBox).
const W = 1240;
const H = 980;
const CX = 620;
const CY = 490;
const R = 300;
// Izquierda de arriba (256°) hacia abajo (104°): el grupo más grande queda arriba.
const LEFT_FROM = (256 * Math.PI) / 180;
const LEFT_TO = (104 * Math.PI) / 180;
const RIGHT_FROM = (-86 * Math.PI) / 180;
const RIGHT_TO = (86 * Math.PI) / 180;
/** Con más entidades que esto, la izquierda muestra solo puntos y encabezados (no cabe un nombre por punto). */
const MAX_LEFT_LABELS = 80;
/** Índice por perfil mínimo (peso en la mezcla propia ÷ peso en la mezcla promedio × 100) para que una conexión cuente como destacada. */
const INDEX_THRESHOLD = 120;
/** Con menos entidades que esto, el promedio de un touchpoint no es comparable y no hay destacadas. */
const MIN_ENTITIES_FOR_INDEX = 3;
/** Con menos touchpoints que esto, la mezcla de una entidad no es comparable. */
const MIN_TOUCHPOINTS_FOR_INDEX = 3;
const linkWeight = (link: RadialLink) =>
  typeof link.n_base === "number" && Number.isFinite(link.n_base) && link.n_base > 0 ? link.n_base : 1;

const metricValue = (link: RadialLink, metric: RadialMetric) => {
  const v = metric === "purchase" ? link.w_purchase_raw : metric === "consideration" ? link.w_consideration_raw : link.w_recall_raw;
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
};

const polar = (angle: number, radius: number) => ({ x: CX + radius * Math.cos(angle), y: CY + radius * Math.sin(angle) });
const labelDeg = (angle: number) => (angle * 180) / Math.PI;
/** Largo máximo de los rótulos. Cubre el nombre más largo de hoy (43 caracteres) para no cortar nombres;
 * el costo es que la red se encoge un poco, compensado con el alto de la figura. */
const LABEL_MAX = 44;
const r1 = (n: number) => Math.round(n * 10) / 10;
const truncate = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

type Slot =
  | { kind: "node"; id: string; units: number }
  | { kind: "header"; label: string; units: number }
  | { kind: "subheader"; depth: number; label: string; units: number }
  | { kind: "gap"; units: number };

/** Reparte slots en un arco y devuelve el ángulo central de cada uno. */
function layoutArc(slots: Slot[], from: number, to: number) {
  const total = slots.reduce((sum, slot) => sum + slot.units, 0) || 1;
  const per = (to - from) / total;
  let cursor = from;
  return slots.map((slot) => {
    const center = cursor + (slot.units * per) / 2;
    cursor += slot.units * per;
    return { slot, angle: center };
  });
}

export type RadialNetworkViewProps = {
  nodes: RadialNode[];
  links: RadialLink[];
  metric: RadialMetric;
  entity: RadialEntity;
  highlightSector: string | null;
  linkMode?: RadialLinkMode;
  /**
   * Máximo de destacadas por entidad (B-009): en modo por marca, solo sus N touchpoints más distintivos
   * (los de mayor índice sobre el umbral). null = sin límite.
   */
  maxFeaturedPerEntity?: number | null;
  /** Texto de la fuente al pie del panel. */
  source: string;
};

export default function RadialNetworkView({
  nodes,
  links,
  metric,
  entity,
  highlightSector,
  linkMode = "featured",
  maxFeaturedPerEntity = null,
  source,
}: RadialNetworkViewProps) {
  const { t, lang, locale } = useLang();
  const fmtInt = (n: number) => n.toLocaleString(locale);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const clearTimer = useRef<number | null>(null);
  const enterNode = useCallback((id: string) => {
    if (clearTimer.current !== null) {
      window.clearTimeout(clearTimer.current);
      clearTimer.current = null;
    }
    setHoverId(id);
  }, []);
  // Al salir de un punto se espera un momento: si el cursor entra al vecino, el cambio es directo y la
  // red no pasa por un instante «sin hover» (eso producía parpadeo).
  const leaveNode = useCallback(() => {
    if (clearTimer.current !== null) window.clearTimeout(clearTimer.current);
    clearTimer.current = window.setTimeout(() => {
      clearTimer.current = null;
      setHoverId(null);
    }, 140);
  }, []);
  useEffect(
    () => () => {
      if (clearTimer.current !== null) window.clearTimeout(clearTimer.current);
    },
    []
  );
  const [pinnedId, setPinnedId] = useState<string | null>(null);
  useEffect(() => setPinnedId(null), [nodes]);
  const activeId = hoverId ?? pinnedId;

  const model = useMemo(() => {
    const nodeById = new Map(nodes.map((node) => [node.id, node]));
    const valid = links
      .filter((link) => link.type === "primary_tp_brand")
      .map((link) => ({ link, value: metricValue(link, metric) }))
      .filter(({ link, value }) => value > 0 && nodeById.get(link.source)?.type === "touchpoint" && nodeById.get(link.target)?.type === "brand");

    const degree = new Map<string, number>();
    // Promedio ponderado de la métrica por punto (touchpoint o entidad) en lo visible.
    const sums = new Map<string, { num: number; den: number }>();
    const addSum = (id: string, value: number, w: number) => {
      const s = sums.get(id) ?? { num: 0, den: 0 };
      s.num += value * w;
      s.den += w;
      sums.set(id, s);
    };
    for (const { link, value } of valid) {
      degree.set(link.source, (degree.get(link.source) ?? 0) + 1);
      degree.set(link.target, (degree.get(link.target) ?? 0) + 1);
      const w = linkWeight(link);
      addSum(link.source, value, w);
      addSum(link.target, value, w);
    }
    const avg = new Map<string, number>();
    for (const [id, s] of sums) avg.set(id, s.den > 0 ? s.num / s.den : 0);

    const entities = nodes.filter((node) => node.type === "brand" && (degree.get(node.id) ?? 0) > 0);
    const touchpoints = nodes.filter((node) => node.type === "touchpoint" && (degree.get(node.id) ?? 0) > 0);
    const showLeftLabels = entities.length <= MAX_LEFT_LABELS;

    // Izquierda: encabezados por número de entidades; dentro, por ruta de grupos y luego por conexiones.
    // Cada nivel de la ruta que cambia abre un hueco y su rótulo (sector → subsector → categoría).
    const pathOf = (node: RadialNode) => (node.groups ?? []).filter(Boolean);
    const byHeader = new Map<string, RadialNode[]>();
    for (const node of entities) {
      const key = pathOf(node)[0] ?? "";
      const list = byHeader.get(key) ?? [];
      list.push(node);
      byHeader.set(key, list);
    }
    const headers = Array.from(byHeader.entries()).sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
    // Unidades de arco: con nombres en cada punto basta poco espacio para un rótulo; en modo denso
    // (solo puntos) los rótulos necesitan varias unidades para no encimarse con el vecino.
    const U = showLeftLabels
      ? { header: 1.2, sub: 1.1, gapHeader: 0.5, gapSub: 0.3 }
      : { header: 8.2, sub: 6.3, gapHeader: 2, gapSub: 1 };
    const leftSlots: Slot[] = [];
    headers.forEach(([header, list], hi) => {
      if (hi > 0) leftSlots.push({ kind: "gap", units: U.gapHeader });
      if (header) leftSlots.push({ kind: "header", label: header, units: U.header });
      const sorted = list
        .slice()
        .sort(
          (a, b) =>
            pathOf(a).join(" / ").localeCompare(pathOf(b).join(" / ")) ||
            (degree.get(b.id) ?? 0) - (degree.get(a.id) ?? 0) ||
            a.label.localeCompare(b.label)
        );
      let prevPath: string[] | null = null;
      for (const node of sorted) {
        const path = pathOf(node);
        let changeAt = 1;
        if (prevPath) {
          changeAt = path.length;
          for (let i = 1; i < Math.max(path.length, prevPath.length); i += 1) {
            if (path[i] !== prevPath[i]) {
              changeAt = i;
              break;
            }
          }
        }
        if (!prevPath || changeAt < path.length) {
          if (prevPath) leftSlots.push({ kind: "gap", units: U.gapSub });
          for (let depth = changeAt; depth < path.length; depth += 1) {
            leftSlots.push({ kind: "subheader", depth, label: path[depth], units: U.sub });
          }
        }
        prevPath = path;
        leftSlots.push({ kind: "node", id: node.id, units: 1 });
      }
    });

    // Derecha: tipos de medio en orden fijo; dentro, por valor promedio de la métrica.
    const byType = new Map<MediaType, RadialNode[]>();
    for (const tp of touchpoints) {
      const type = mediaTypeOf(tp.label);
      const list = byType.get(type) ?? [];
      list.push(tp);
      byType.set(type, list);
    }
    const rightSlots: Slot[] = [];
    const presentTypes = MEDIA_TYPE_ORDER.filter((type) => byType.has(type));
    presentTypes.forEach((type, ti) => {
      if (ti > 0) rightSlots.push({ kind: "gap", units: 0.4 });
      rightSlots.push({ kind: "header", label: type, units: 1.2 });
      const list = (byType.get(type) ?? []).slice().sort((a, b) => (avg.get(b.id) ?? 0) - (avg.get(a.id) ?? 0));
      for (const tp of list) rightSlots.push({ kind: "node", id: tp.id, units: 1 });
    });

    // Con pocas entidades, el arco izquierdo se acorta para que no queden puntos sueltos muy separados.
    const leftSpan = Math.min(1, 0.45 + leftSlots.reduce((s, slot) => s + slot.units, 0) / 40);
    const leftMid = (LEFT_FROM + LEFT_TO) / 2;
    const leftHalf = ((LEFT_FROM - LEFT_TO) / 2) * leftSpan;
    const leftLayout = layoutArc(leftSlots, leftMid + leftHalf, leftMid - leftHalf);
    const rightLayout = layoutArc(rightSlots, RIGHT_FROM, RIGHT_TO);

    const pos = new Map<string, { x: number; y: number; angle: number }>();
    for (const { slot, angle } of [...leftLayout, ...rightLayout]) {
      if (slot.kind === "node") pos.set(slot.id, { ...polar(angle, R), angle });
    }

    // Arcos bajo los puntos de la izquierda: uno por subgrupo (o por encabezado si no hay subgrupos).
    const groupArcs: Array<{ key: string; d: string; sector: string | null }> = [];
    {
      let current: { key: string; sector: string | null; from: number; to: number } | null = null;
      const flush = () => {
        if (!current) return;
        if (current.from !== current.to) {
          const a = polar(current.from, R + 9);
          const b = polar(current.to, R + 9);
          const large = Math.abs(current.to - current.from) > Math.PI ? 1 : 0;
          const sweep = current.to >= current.from ? 1 : 0;
          groupArcs.push({
            key: current.key,
            sector: current.sector,
            d: `M${r1(a.x)} ${r1(a.y)} A${R + 9} ${R + 9} 0 ${large} ${sweep} ${r1(b.x)} ${r1(b.y)}`,
          });
        }
        current = null;
      };
      for (const { slot, angle } of leftLayout) {
        if (slot.kind !== "node") {
          flush();
          continue;
        }
        const node = nodeById.get(slot.id)!;
        const nodePath = (node.groups ?? []).filter(Boolean);
        if (!nodePath.length) continue;
        const key = nodePath.join("::");
        if (!current || current.key !== key) {
          flush();
          current = { key, sector: node.sector ?? null, from: angle, to: angle };
        } else {
          current.to = angle;
        }
      }
      flush();
    }

    // Suma de la mezcla de cada entidad (sus valores) y de la mezcla promedio sobre los mismos touchpoints.
    const mixSum = new Map<string, number>();
    const benchMixSum = new Map<string, number>();
    for (const { link, value } of valid) {
      mixSum.set(link.target, (mixSum.get(link.target) ?? 0) + value);
      benchMixSum.set(link.target, (benchMixSum.get(link.target) ?? 0) + (avg.get(link.source) ?? 0));
    }

    const maxValue = Math.max(0.0001, ...valid.map(({ value }) => value));
    const maxTpAvg = Math.max(0.0001, ...touchpoints.map((tp) => avg.get(tp.id) ?? 0));
    const maxEntityAvg = Math.max(0.0001, ...entities.map((e) => avg.get(e.id) ?? 0));

    const paths = valid
      .map(({ link, value }) => {
        const b = pos.get(link.target);
        const t = pos.get(link.source);
        if (!b || !t) return null;
        const c1 = { x: CX + (b.x - CX) * 0.22, y: CY + (b.y - CY) * 0.22 };
        const c2 = { x: CX + (t.x - CX) * 0.22, y: CY + (t.y - CY) * 0.22 };
        const left = nodeById.get(link.target)!;
        // Índice por perfil: peso del touchpoint en la mezcla de la entidad ÷ su peso en la mezcla promedio,
        // ambas sobre los touchpoints que la entidad tiene medidos.
        const tpAvg = avg.get(link.source) ?? 0;
        const ownSum = mixSum.get(link.target) ?? 0;
        const benchSum = benchMixSum.get(link.target) ?? 0;
        const index = tpAvg > 0 && ownSum > 0 ? ((value / ownSum) / (tpAvg / benchSum)) * 100 : 100;
        const featured =
          (degree.get(link.source) ?? 0) >= MIN_ENTITIES_FOR_INDEX &&
          (degree.get(link.target) ?? 0) >= MIN_TOUCHPOINTS_FOR_INDEX &&
          index >= INDEX_THRESHOLD;
        return {
          index,
          featured,
          key: `${link.source}::${link.target}`,
          tp: link.source,
          entity: link.target,
          sector: left.sector ?? null,
          value,
          base: getLinkBase(link, metric),
          d: `M${r1(b.x)} ${r1(b.y)} C${r1(c1.x)} ${r1(c1.y)} ${r1(c2.x)} ${r1(c2.y)} ${r1(t.x)} ${r1(t.y)}`,
          opacity: r1((0.05 + 0.4 * Math.pow(value / maxValue, 0.7)) * 100) / 100,
        };
      })
      .filter((p): p is NonNullable<typeof p> => Boolean(p))
      .sort((a, b) => a.value - b.value);

    if (maxFeaturedPerEntity !== null) {
      const byEntity = new Map<string, typeof paths>();
      for (const p of paths) {
        if (!p.featured) continue;
        const list = byEntity.get(p.entity) ?? [];
        list.push(p);
        byEntity.set(p.entity, list);
      }
      for (const list of byEntity.values()) {
        list.sort((a, b) => b.index - a.index).slice(maxFeaturedPerEntity).forEach((p) => (p.featured = false));
      }
    }

    const sectors = Array.from(new Set(entities.map((e) => e.sector).filter((s): s is string => Boolean(s))));
    const featuredCount = new Map<string, number>();
    for (const p of paths) {
      if (!p.featured) continue;
      featuredCount.set(p.entity, (featuredCount.get(p.entity) ?? 0) + 1);
      featuredCount.set(p.tp, (featuredCount.get(p.tp) ?? 0) + 1);
    }
    const tpRanking = touchpoints
      .map((tp) => ({ label: tp.label, avg: avg.get(tp.id) ?? 0 }))
      .sort((a, b) => b.avg - a.avg);
    const entityRanking = entities
      .map((e) => ({ label: e.label, featured: featuredCount.get(e.id) ?? 0 }))
      .sort((a, b) => b.featured - a.featured || a.label.localeCompare(b.label));

    return {
      nodeById,
      degree,
      entities,
      touchpoints,
      showLeftLabels,
      leftLayout,
      rightLayout,
      pos,
      groupArcs,
      paths,
      avg,
      maxTpAvg,
      maxEntityAvg,
      featuredTotal: paths.filter((p) => p.featured).length,
      sectors,
      tpRanking,
      entityRanking,
      mediaTypesCount: presentTypes.filter((type) => type !== "Otros").length,
      connections: paths.length,
    };
  }, [links, metric, nodes, maxFeaturedPerEntity]);

  const highlight = highlightSector && model.sectors.includes(highlightSector) ? highlightSector : null;
  const highlightCount = highlight ? model.paths.filter((p) => p.sector === highlight).length : 0;
  const activeNode = activeId ? model.nodeById.get(activeId) ?? null : null;
  const activePaths = activeId ? model.paths.filter((p) => p.tp === activeId || p.entity === activeId) : [];
  const activeIsEntity = activeNode?.type === "brand";
  const otherSide = (p: (typeof activePaths)[number]) => (activeIsEntity ? p.tp : p.entity);
  const activeTop = activePaths
    .slice()
    .sort((a, b) => b.value - a.value)
    .slice(0, 3)
    .map((p) => ({ label: model.nodeById.get(otherSide(p))?.label ?? "", value: p.value, base: p.base }));
  const activeFeatured = activePaths.filter((p) => p.featured).sort((a, b) => b.index - a.index);
  const activeFeaturedTop = activeFeatured
    .slice(0, 3)
    .map((p) => ({ label: model.nodeById.get(otherSide(p))?.label ?? "", index: p.index }));
  // Con un punto activo, los del otro lado se dimensionan por su valor con él.
  const activeById = new Map(activePaths.map((p) => [otherSide(p), p]));
  const maxActiveValue = Math.max(0.0001, ...activePaths.map((p) => p.value));
  const featuredMode = linkMode === "featured";

  // La capa de líneas se memoriza: el hover solo cambia la opacidad del grupo, no vuelve a pintar 3,000+ trazos.
  // En «Destacadas», las no destacadas quedan tenues y las destacadas se pintan encima, con intensidad por índice.
  const baseLines = useMemo(() => {
    const ordered = featuredMode
      ? [...model.paths.filter((p) => !p.featured), ...model.paths.filter((p) => p.featured).sort((a, b) => a.index - b.index)]
      : model.paths;
    // Con cientos de destacadas (modo por marca) la intensidad baja para que no se vuelvan una mancha.
    const density = Math.min(1, Math.sqrt(120 / Math.max(1, model.featuredTotal)));
    return ordered.map((p) => {
      const isHl = highlight !== null && p.sector === highlight;
      const base = featuredMode
        ? p.featured
          ? (0.22 + 0.5 * Math.min(1, (p.index - INDEX_THRESHOLD) / 100)) * density
          : 0.035
        : p.opacity;
      const opacity = highlight ? (isHl ? Math.min(1, base * 2.2) : base * 0.45) : base;
      return (
        <path
          key={p.key}
          d={p.d}
          stroke={isHl || (featuredMode && p.featured) ? COLOR.lineaResaltada : COLOR.linea}
          strokeOpacity={r1(opacity * 100) / 100}
          strokeWidth={isHl ? 1.1 : 0.7}
        />
      );
    });
  }, [featuredMode, highlight, model.featuredTotal, model.paths]);

  const contentRef = useRef<SVGGElement | null>(null);
  const [viewBox, setViewBox] = useState(`0 0 ${W} ${H}`);
  useLayoutEffect(() => {
    const g = contentRef.current;
    if (!g) return;
    try {
      const box = g.getBBox();
      if (box.width > 0 && box.height > 0) {
        const pad = 12;
        setViewBox(`${r1(box.x - pad)} ${r1(box.y - pad)} ${r1(box.width + pad * 2)} ${r1(box.height + pad * 2)}`);
      }
    } catch {
      // getBBox puede fallar si el SVG aún no está en el documento; se queda el viewBox completo.
    }
  }, [model]);

  // Alto de la figura = ventana − header fijo − franja de cifras: gráfica y cifras caben juntas en una
  // pantalla al desplazarse hasta ellas (la Scope Bar y los selectores pueden quedar arriba, fuera).
  const stripRef = useRef<HTMLElement | null>(null);
  const [figureHeight, setFigureHeight] = useState<number | null>(null);
  useEffect(() => {
    const measure = () => {
      if (window.innerWidth < 768) {
        setFigureHeight(null);
        return;
      }
      const HEADER = 64;
      const strip = stripRef.current?.getBoundingClientRect().height ?? 0;
      // +24 % sobre el alto que cabe en pantalla (pedido del usuario): la red gana tamaño aunque la franja
      // de cifras quede un poco por debajo del borde.
      setFigureHeight(Math.max(460, Math.floor((window.innerHeight - HEADER - strip - 24) * 1.24)));
    };
    measure();
    const observer = new ResizeObserver(measure);
    if (stripRef.current) observer.observe(stripRef.current);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [model.connections]);

  const featuredShare = model.connections ? (model.featuredTotal / model.connections) * 100 : 0;
  const topTp = model.tpRanking[0];
  const topEntity = model.entityRanking[0];
  // Empates en el primer lugar (pasa seguido: son conteos enteros). Se nombra al primero y se dice
  // cuántos más empatan, en vez de elegir uno arbitrariamente por orden alfabético.
  const topEntityTies = topEntity ? model.entityRanking.filter((e) => e.featured === topEntity.featured).length : 0;
  const topEntityLabel = !topEntity
    ? ""
    : topEntityTies <= 1
      ? topEntity.label
      : topEntityTies === 2
        ? t(`${topEntity.label} y ${model.entityRanking[1].label}`, `${topEntity.label} and ${model.entityRanking[1].label}`)
        : t(`${topEntity.label} y ${topEntityTies - 1} más`, `${topEntity.label} and ${topEntityTies - 1} more`);
  const metricNoun = METRIC_NOUN[lang][metric];
  const connected = entity.feminine ? "conectadas" : "conectados";
  // Sustantivos de la entidad en el idioma activo (en español conservan género; en inglés no lo hay).
  const entPlural = t(entity.plural, entity.en.plural);
  const entSingular = t(entity.singular, entity.en.singular);
  const Entity = `${entSingular[0].toUpperCase()}${entSingular.slice(1)}`;
  const Entities = `${entPlural[0].toUpperCase()}${entPlural.slice(1)}`;

  const hoverProps = (id: string) => ({
    onMouseEnter: () => enterNode(id),
    onMouseLeave: leaveNode,
    onClick: () => setPinnedId((prev) => (prev === id ? null : id)),
    style: { cursor: "pointer" },
  });

  return (
    <div className="flex flex-col">
      <figure
        className="m-0 flex flex-col bg-marca text-humo md:flex-row"
        style={figureHeight ? { height: figureHeight } : undefined}
      >
        <div className="flex min-h-0 w-full flex-col gap-4 border-[#5E7A69] px-7 py-6 md:w-[320px] md:shrink-0 md:border-r">
          <div className="flex flex-col gap-2">
            <span className="etiqueta text-[11px] text-liquen-claro">
              {t(`Gráfica 1 · conexiones ${entity.singular}–touchpoint`, `Chart 1 · ${entity.en.singular}–touchpoint connections`)}
            </span>
            <h2 className="m-0 text-[28px] font-medium leading-tight tracking-[-0.01em] text-white">{t("Red de conexiones", "Connection network")}</h2>
          </div>

          <div className="grid grid-cols-2 gap-x-4 gap-y-2.5">
            {(
              [
                featuredMode
                  ? ([fmtInt(model.featuredTotal), t(`Destacadas de ${fmtInt(model.connections)}`, `Featured of ${fmtInt(model.connections)}`), true] as const)
                  : ([fmtInt(model.connections), t("Conexiones", "Connections"), true] as const),
                [fmtInt(model.entities.length), Entities, false],
                [fmtInt(model.touchpoints.length), "Touchpoints", false],
                [fmtInt(model.mediaTypesCount), t("Tipos de medio", "Media types"), false],
              ] as const
            ).map(([value, label, accent]) => (
              <div key={label} className="flex flex-col gap-1">
                <span
                  className={`text-[28px] font-semibold leading-none tracking-[-0.02em] tabular-nums ${accent ? "text-liquen" : "text-white"}`}
                >
                  {value}
                </span>
                <span className="etiqueta text-[11px] text-liquen-claro">{label}</span>
              </div>
            ))}
          </div>

          <div className="h-px bg-[#5E7A69]" />

          {/* Ocupa el alto restante de un panel de alto fijo: cambiar entre «Cómo leerla» y el detalle no
              mueve la red (eso causaba parpadeo); si el texto no cabe, se desplaza dentro del bloque. */}
          <div className="min-h-0 flex-1 overflow-y-auto pr-1">
            {activeNode ? (
              <div className="flex flex-col gap-2.5" aria-live="polite">
                <span className="etiqueta text-[11px] text-liquen-claro">
                  {activeNode.type === "brand" ? Entity : `Touchpoint · ${mediaTypeLabel(mediaTypeOf(activeNode.label), lang)}`}
                  {pinnedId && !hoverId ? t(" · fija", " · pinned") : ""}
                </span>
                <span className="text-xl font-semibold leading-tight text-white">{activeNode.label}</span>
                {activeNode.type === "brand" && activeNode.detail ? (
                  <span className="font-serif text-[15px] text-humo">{activeNode.detail}</span>
                ) : null}
                <span className="font-serif text-[15px] leading-normal text-humo">
                  {t(
                    `${activePaths.length} ${activeNode.type === "brand" ? "touchpoints conectados" : `${entity.plural} ${connected}`}. Con más ${metricNoun}:`,
                    `${activePaths.length} connected ${activeNode.type === "brand" ? "touchpoints" : entity.en.plural}. Highest ${metricNoun}:`
                  )}
                </span>
                <ol className="m-0 flex list-none flex-col gap-1.5 p-0">
                  {activeTop.map((item, i) => (
                    <li key={item.label} className="flex items-baseline justify-between gap-3 text-[15px]">
                      <span className="truncate">
                        <span className="mr-2 font-semibold text-xs tabular-nums text-liquen">{String(i + 1).padStart(2, "0")}</span>
                        {item.label}
                      </span>
                      <span
                        className="shrink-0 font-semibold tabular-nums text-white"
                        title={item.base != null ? baseLine(item.base, lang) : undefined}
                      >
                        {(item.value * 100).toFixed(1)}%
                        {isSmallBase(item.base) ? <span className="ml-0.5 text-xs">{SMALL_BASE_MARK}</span> : null}
                      </span>
                    </li>
                  ))}
                </ol>
                <div className="mt-1 h-px bg-[#5E7A69]" />
                <span className="font-serif text-[15px] leading-normal text-humo">
                  {activeIsEntity
                    ? t(
                        `${activeFeatured.length} de ${activePaths.length} touchpoints pesan más en su mezcla que en la promedio`,
                        `${activeFeatured.length} of ${activePaths.length} touchpoints weigh more in its mix than in the average`
                      )
                    : t(
                        `Promedio en ${activeNode.label}: ${((model.avg.get(activeNode.id) ?? 0) * 100).toFixed(1)}%. ${
                          activeFeatured.length
                        } ${entity.plural} le dan más peso que el promedio`,
                        `Average in ${activeNode.label}: ${((model.avg.get(activeNode.id) ?? 0) * 100).toFixed(1)}%. ${
                          activeFeatured.length
                        } ${entity.en.plural} give it more weight than average`
                      )}
                  {activeFeaturedTop.length ? ":" : "."}
                </span>
                {activeFeaturedTop.length ? (
                  <ol className="m-0 flex list-none flex-col gap-1.5 p-0">
                    {activeFeaturedTop.map((item, i) => (
                      <li key={item.label} className="flex items-baseline justify-between gap-3 text-[15px]">
                        <span className="truncate">
                          <span className="mr-2 font-semibold text-xs tabular-nums text-liquen">{String(i + 1).padStart(2, "0")}</span>
                          {item.label}
                        </span>
                        <span className="shrink-0 font-semibold tabular-nums text-liquen">{Math.round(item.index)}</span>
                      </li>
                    ))}
                  </ol>
                ) : null}
                {activeFeaturedTop.length ? (
                  <span className="font-serif text-[13px] leading-snug text-liquen-claro">
                    {t(
                      `Índice: peso del touchpoint en la mezcla ${activeIsEntity ? `de ${activeNode.label}` : `de cada ${entity.singular}`} ÷ su peso en la mezcla promedio × 100.`,
                      `Index: the touchpoint's weight in ${activeIsEntity ? `${activeNode.label}'s` : `each ${entity.en.singular}'s`} mix ÷ its weight in the average mix × 100.`
                    )}
                  </span>
                ) : null}
                {pinnedId ? (
                  <button
                    type="button"
                    className="self-start text-sm font-medium text-white underline decoration-liquen underline-offset-4"
                    onClick={() => setPinnedId(null)}
                  >
                    {t("Soltar selección", "Clear selection")}
                  </button>
                ) : null}
              </div>
            ) : (
              <div className="flex flex-col gap-2.5">
                <span className="etiqueta text-[11px] text-liquen-claro">{t("Cómo leerla", "How to read it")}</span>
                {(lang === "en"
                  ? [
                      `On the left, each dot is ${entity.en.description}.`,
                      `On the right, touchpoints by media type. Bigger dot, higher average ${metricNoun}.`,
                      featuredMode
                        ? `In green, touchpoints that weigh 20% more in the ${entity.en.singular}'s mix than in the average mix${
                            maxFeaturedPerEntity !== null ? ` (up to ${maxFeaturedPerEntity} per ${entity.en.singular}, the most distinctive)` : ""
                          }. More intense, bigger difference.`
                        : `Each line links a ${entity.en.singular} to a touchpoint ${entity.en.singular === "brand" ? "where it is recalled" : "where its brands are recalled"}. More intense, more ${metricNoun}.`,
                      `Select a dot and those on the other side resize by their ${metricNoun} with it; featured ones in green.`,
                    ]
                  : [
                      `A la izquierda, cada punto es ${entity.description}.`,
                      `A la derecha, los touchpoints por tipo de medio. Punto más grande, más ${metricNoun} promedio.`,
                      featuredMode
                        ? `En verde, los touchpoints que pesan 20 % más en la mezcla de ${entity.feminine ? "la" : "el"} ${entity.singular} que en la mezcla promedio${
                            maxFeaturedPerEntity !== null
                              ? ` (hasta ${maxFeaturedPerEntity} por ${entity.singular}, los más distintivos)`
                              : ""
                          }. Más intensa, más diferencia.`
                        : `Cada línea une ${entity.feminine ? "una" : "un"} ${entity.singular} con un touchpoint ${entity.singular === "marca" ? "donde la recuerdan" : "donde recuerdan sus marcas"}. Más intensa, más ${metricNoun}.`,
                      `Al elegir un punto, los del otro lado cambian de tamaño según su ${metricNoun} con él; en verde, los destacados.`,
                    ]
                ).map((text, i) => (
                  <div key={text} className="grid grid-cols-[28px_minmax(0,1fr)] gap-x-2">
                    <span className="font-semibold text-[13px] tabular-nums text-liquen">{String(i + 1).padStart(2, "0")}</span>
                    <span className="font-serif text-sm leading-snug text-humo">{text}</span>
                  </div>
                ))}
                <span className="font-serif text-[13px] text-liquen-claro">
                  {t(
                    "Pasa el cursor por un punto para ver sus conexiones; un clic las deja fijas.",
                    "Hover over a dot to see its connections; click to pin them."
                  )}
                </span>
              </div>
            )}
          </div>

          {highlight ? (
            <div className="flex items-center gap-2.5">
              <span className="h-[3px] w-7 bg-liquen" />
              <span className="text-sm font-medium text-humo">
                {t(`Resaltado: ${highlight}, ${fmtInt(highlightCount)} conexiones`, `Highlighted: ${highlight}, ${fmtInt(highlightCount)} connections`)}
              </span>
            </div>
          ) : null}

        </div>

        {/* Anclada arriba (no centrada), para que nada en el panel la desplace. */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col p-3">
          <div className="flex min-h-0 flex-1 items-center justify-center">
          {model.connections ? (
            <svg
              viewBox={viewBox}
              role="img"
              aria-label={t(
                `Red radial con ${model.entities.length} ${entity.plural}, unidas por ${model.connections} líneas con ${model.touchpoints.length} touchpoints agrupados por tipo de medio`,
                `Radial network of ${model.entities.length} ${entity.en.plural}, joined by ${model.connections} lines to ${model.touchpoints.length} touchpoints grouped by media type`
              )}
              className="block h-auto w-full font-sans md:h-full"
              onMouseLeave={leaveNode}
            >
              <g ref={contentRef}>
              {/* Las líneas no reciben el cursor: solo los puntos disparan el hover. */}
              <g fill="none" strokeWidth={0.7} pointerEvents="none" style={{ opacity: activeId ? 0.25 : 1 }}>
                {baseLines}
              </g>
              {activeId ? (
                <g fill="none" stroke={COLOR.hover} strokeWidth={1.2} pointerEvents="none">
                  {activePaths
                    .slice()
                    .sort((a, b) => Number(a.featured) - Number(b.featured))
                    .map((p) => (
                      <path
                        key={`a-${p.key}`}
                        d={p.d}
                        stroke={p.featured ? COLOR.lineaResaltada : COLOR.hover}
                        strokeWidth={p.featured ? 1.6 : 1}
                        strokeOpacity={p.featured ? 0.95 : Math.min(0.6, 0.18 + p.opacity)}
                      />
                    ))}
                </g>
              ) : null}

              <g fill="none" strokeWidth={2} pointerEvents="none">
                {model.groupArcs.map((arc) => (
                  <path key={arc.key} d={arc.d} stroke={highlight && highlight === arc.sector ? COLOR.lineaResaltada : COLOR.arco} />
                ))}
              </g>

              {/* Izquierda: entidades */}
              <g>
                {model.leftLayout.map(({ slot, angle }) => {
                  const deg = labelDeg(angle) + 180;
                  if (slot.kind === "header") {
                    const isHl = highlight === slot.label;
                    if (model.showLeftLabels) {
                      const p = polar(angle, R + 16);
                      return (
                        <text
                          key={`h-${slot.label}`}
                          x={r1(p.x)}
                          y={r1(p.y)}
                          transform={`rotate(${r1(deg)} ${r1(p.x)} ${r1(p.y)})`}
                          textAnchor="end"
                          dominantBaseline="middle"
                          fontSize={13.5}
                          fontWeight={600}
                          letterSpacing="0.14em"
                          fill={COLOR.lineaResaltada}
                        >
                          {truncate(slot.label.toUpperCase(), 30)}
                        </text>
                      );
                    }
                    const p = polar(angle, R + 16);
                    return (
                      <text
                        key={`h-${slot.label}`}
                        x={r1(p.x)}
                        y={r1(p.y)}
                        transform={`rotate(${r1(deg)} ${r1(p.x)} ${r1(p.y)})`}
                        textAnchor="end"
                        dominantBaseline="middle"
                        fontSize={16}
                        fontWeight={700}
                        fill={isHl ? COLOR.lineaResaltada : "#FFFFFF"}
                      >
                        {truncate(slot.label, 26)}
                      </text>
                    );
                  }
                  if (slot.kind === "subheader") {
                    const p = polar(angle, R + 16);
                    const isSub = slot.depth === 1;
                    return (
                      <text
                        key={`s-${slot.depth}-${slot.label}-${r1(angle)}`}
                        x={r1(p.x)}
                        y={r1(p.y)}
                        transform={`rotate(${r1(deg)} ${r1(p.x)} ${r1(p.y)})`}
                        textAnchor="end"
                        dominantBaseline="middle"
                        fontSize={isSub ? 14.5 : 14}
                        fontStyle={isSub ? "italic" : "normal"}
                        fontWeight={isSub ? 600 : 500}
                        fill={isSub ? "#CFDBA3" : "#F6F6F4"}
                      >
                        {truncate(slot.label, 30)}
                      </text>
                    );
                  }
                  if (slot.kind !== "node") return null;
                  const node = model.nodeById.get(slot.id)!;
                  const p = model.pos.get(slot.id)!;
                  const isHl = highlight !== null && node.sector === highlight;
                  const isActive = activeId === slot.id || activeById.has(slot.id);
                  // Con un touchpoint activo, cada entidad se dimensiona por su valor con él.
                  const sizedByActive = activeNode !== null && !activeIsEntity;
                  const link = sizedByActive ? activeById.get(slot.id) : undefined;
                  const share = link ? Math.sqrt(link.value / maxActiveValue) : 0;
                  const radius = sizedByActive
                    ? link
                      ? (model.showLeftLabels ? 2.2 + 6.5 * share : 1.8 + 3.2 * share)
                      : 1.6
                    : model.showLeftLabels
                      ? 2.5 + 6 * Math.sqrt((model.avg.get(slot.id) ?? 0) / model.maxEntityAvg)
                      : activeId === slot.id ? 3.4 : isHl ? 2.8 : 2.2;
                  const dotFill = link?.featured
                    ? COLOR.lineaResaltada
                    : isActive
                      ? COLOR.hover
                      : isHl
                        ? COLOR.lineaResaltada
                        : COLOR.punto;
                  const dimmed = sizedByActive && !link;
                  const labelPos = polar(angle, R + 16);
                  return (
                    <g key={slot.id} {...hoverProps(slot.id)}>
                      <title>{node.detail ? `${node.label} · ${node.detail}` : node.label}</title>
                      <circle cx={r1(p.x)} cy={r1(p.y)} r={model.showLeftLabels ? Math.max(radius, 7) : 4} fill="transparent" />
                      <circle
                        cx={r1(p.x)}
                        cy={r1(p.y)}
                        r={r1(radius)}
                        fill={dotFill}
                        fillOpacity={dimmed ? 0.35 : 1}
                      />
                      {model.showLeftLabels ? (
                        <text
                          x={r1(labelPos.x)}
                          y={r1(labelPos.y)}
                          transform={`rotate(${r1(deg)} ${r1(labelPos.x)} ${r1(labelPos.y)})`}
                          textAnchor="end"
                          dominantBaseline="middle"
                          fontSize={15}
                          fontWeight={isActive || isHl ? 700 : 500}
                          fill={link?.featured ? COLOR.lineaResaltada : isActive ? COLOR.hover : isHl ? COLOR.lineaResaltada : COLOR.texto}
                          fillOpacity={dimmed ? 0.45 : 1}
                        >
                          {truncate(node.label, LABEL_MAX)}
                        </text>
                      ) : null}
                    </g>
                  );
                })}
              </g>

              {/* Derecha: touchpoints */}
              <g>
                {model.rightLayout.map(({ slot, angle }) => {
                  const deg = labelDeg(angle);
                  if (slot.kind === "header") {
                    const p = polar(angle, R + 16);
                    return (
                      <text
                        key={`m-${slot.label}`}
                        x={r1(p.x)}
                        y={r1(p.y)}
                        transform={`rotate(${r1(deg)} ${r1(p.x)} ${r1(p.y)})`}
                        dominantBaseline="middle"
                        fontSize={13.5}
                        fontWeight={600}
                        letterSpacing="0.14em"
                        fill={COLOR.lineaResaltada}
                      >
                        {mediaTypeLabel(slot.label as MediaType, lang).toUpperCase()}
                      </text>
                    );
                  }
                  if (slot.kind !== "node") return null;
                  const node = model.nodeById.get(slot.id)!;
                  const p = model.pos.get(slot.id)!;
                  const tpAvg = model.avg.get(slot.id) ?? 0;
                  // Con una entidad activa, cada touchpoint se dimensiona por su valor con ella.
                  const sizedByActive = activeIsEntity;
                  const link = sizedByActive ? activeById.get(slot.id) : undefined;
                  const radius = sizedByActive
                    ? link
                      ? 2.2 + 6.5 * Math.sqrt(link.value / maxActiveValue)
                      : 1.6
                    : 2.5 + 6 * Math.sqrt(tpAvg / model.maxTpAvg);
                  const label = polar(angle, R + 16);
                  const isActive = activeId === slot.id || activeById.has(slot.id);
                  const dimmed = sizedByActive && !link;
                  const tint = link?.featured ? COLOR.lineaResaltada : isActive ? COLOR.hover : null;
                  return (
                    <g key={slot.id} {...hoverProps(slot.id)}>
                      <title>
                        {link
                          ? `${node.label} · ${(link.value * 100).toFixed(1)}% · ${t("índice", "index")} ${Math.round(link.index)}`
                          : t(
                              `${node.label} · ${metricNoun} promedio ${(tpAvg * 100).toFixed(1)}%`,
                              `${node.label} · average ${metricNoun} ${(tpAvg * 100).toFixed(1)}%`
                            )}
                      </title>
                      <circle cx={r1(p.x)} cy={r1(p.y)} r={Math.max(radius, 7)} fill="transparent" />
                      <circle
                        cx={r1(p.x)}
                        cy={r1(p.y)}
                        r={r1(radius)}
                        fill={tint ?? COLOR.punto}
                        fillOpacity={dimmed ? 0.35 : 1}
                      />
                      <text
                        x={r1(label.x)}
                        y={r1(label.y)}
                        transform={`rotate(${r1(deg)} ${r1(label.x)} ${r1(label.y)})`}
                        dominantBaseline="middle"
                        fontSize={14}
                        fontWeight={isActive ? 700 : 400}
                        fill={tint ?? COLOR.texto}
                        fillOpacity={dimmed ? 0.45 : 1}
                      >
                        {truncate(node.label, LABEL_MAX)}
                      </text>
                    </g>
                  );
                })}
              </g>
              </g>
            </svg>
          ) : (
            <p className="font-serif text-base text-liquen-claro">
              {t("No hay conexiones con datos para esta selección.", "No connections with data for this selection.")}
            </p>
          )}
          </div>
          {/* Fuente al pie del área del gráfico: libera alto en el panel izquierdo. */}
          <p className="m-0 px-2 pt-1 font-serif text-xs leading-snug text-liquen-claro">{source}</p>
        </div>
      </figure>

      {model.connections ? (
        <section ref={stripRef} aria-label={t("Cifras de la red", "Network figures")} className="grid bg-grafito text-humo [grid-template-columns:repeat(auto-fit,minmax(240px,1fr))]">
          <div className="flex flex-col gap-1.5 border-r border-prosa px-7 py-4">
            <span className="etiqueta text-[11px] text-borde">{topTp?.label} · {t(`touchpoint con más ${metricNoun}`, `touchpoint with the most ${metricNoun}`)}</span>
            <span className="text-4xl font-semibold leading-none tracking-[-0.02em] tabular-nums text-liquen">
              {((topTp?.avg ?? 0) * 100).toFixed(1)}%
            </span>
            <span className="font-serif text-sm leading-snug text-borde">
              {t(
                `${metricNoun} promedio entre ${entity.plural === "marcas" ? "las marcas" : `los ${entity.plural}`} visibles.`,
                `Average ${metricNoun} across visible ${entity.en.plural}.`
              )}
              {model.tpRanking.length > 2
                ? t(
                    ` Le siguen ${model.tpRanking[1].label} (${(model.tpRanking[1].avg * 100).toFixed(1)}%) y ${model.tpRanking[2].label} (${(model.tpRanking[2].avg * 100).toFixed(1)}%).`,
                    ` Followed by ${model.tpRanking[1].label} (${(model.tpRanking[1].avg * 100).toFixed(1)}%) and ${model.tpRanking[2].label} (${(model.tpRanking[2].avg * 100).toFixed(1)}%).`
                  )
                : ""}
            </span>
          </div>
          <div className="flex flex-col gap-1.5 border-r border-prosa px-7 py-4">
            <span className="etiqueta text-[11px] text-borde">{t("Conexiones destacadas", "Featured connections")}</span>
            <span className="text-4xl font-semibold leading-none tracking-[-0.02em] tabular-nums text-liquen">
              {featuredShare.toFixed(0)}%
            </span>
            <span className="font-serif text-sm leading-snug text-borde">
              {t(
                `${fmtInt(model.featuredTotal)} de ${fmtInt(model.connections)} conexiones: el touchpoint pesa 20 % más en la mezcla ${entity.feminine ? "de la" : "del"} ${entity.singular} que en la mezcla promedio${
                  maxFeaturedPerEntity !== null ? `; hasta ${maxFeaturedPerEntity} por ${entity.singular}` : ""
                }.`,
                `${fmtInt(model.featuredTotal)} of ${fmtInt(model.connections)} connections: the touchpoint weighs 20% more in the ${entity.en.singular}'s mix than in the average mix${
                  maxFeaturedPerEntity !== null ? `; up to ${maxFeaturedPerEntity} per ${entity.en.singular}` : ""
                }.`
              )}
            </span>
          </div>
          <div className="flex flex-col gap-1.5 px-7 py-4">
            <span className="etiqueta text-[11px] text-borde">
              {topEntityLabel} ·{" "}
              {topEntityTies > 1
                ? t(`empatan con más destacadas`, `tied for the most featured`)
                : t(`${entity.singular} con más destacadas`, `${entity.en.singular} with the most featured`)}
            </span>
            <span className="text-4xl font-semibold leading-none tracking-[-0.02em] tabular-nums text-liquen">
              {fmtInt(topEntity?.featured ?? 0)}
            </span>
            <span className="font-serif text-sm leading-snug text-borde">
              {topEntityTies > 1
                ? t(
                    `touchpoints que pesan 20 % más en la mezcla de cada ${entity.singular} que en la promedio.`,
                    `touchpoints that weigh 20% more in each ${entity.en.singular}'s mix than in the average.`
                  )
                : t("touchpoints que pesan 20 % más en su mezcla que en la promedio.", "touchpoints that weigh 20% more in its mix than in the average.")}
            </span>
          </div>
        </section>
      ) : null}
    </div>
  );
}
