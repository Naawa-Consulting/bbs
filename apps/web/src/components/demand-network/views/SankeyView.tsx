"use client";

// Vista «Flujo» (lienzo «Network-Flujo»): de cada entidad del nivel a sus touchpoints principales.
// Grosor de banda = valor de la métrica; a la derecha, la suma por touchpoint. La entidad resaltada va
// en verde y el resto en gris; sin resaltado, todas las bandas van en Calor 3.

import { useMemo, useState } from "react";

import NetworkFigure, { METRIC_NOUN, METRIC_UNIT, Segmented } from "./NetworkFigure";
import { buildEntityTable, isHighlighted, pct1 } from "./entityTable";
import { useLang } from "../../../lib/i18n";

import type { DNLink, DNMetric, DNNode } from "./types";

const MAX_ENTITIES = 10;
const VB_W = 1040;
const LEFT_X = 236;
const RIGHT_X = 760;
const BAR_W = 16;
const TOP = 16;
const NODE_GAP = 12;
const TP_GAP = 10;

const r1 = (n: number) => Math.round(n * 10) / 10;
const truncate = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

export default function SankeyView({
  nodes,
  links,
  metricMode,
  highlight,
  entityLabel,
  entitySingular,
  source,
}: {
  nodes: DNNode[];
  links: DNLink[];
  metricMode: DNMetric;
  highlight: string | null;
  entityLabel: string;
  entitySingular: string;
  source: string;
}) {
  const { t, lang } = useLang();
  const noun = METRIC_NOUN[lang][metricMode];
  const [perEntity, setPerEntity] = useState(3);
  const table = useMemo(() => buildEntityTable(nodes, links, metricMode), [links, metricMode, nodes]);

  const layout = useMemo(() => {
    const entities = table.rows.slice(0, MAX_ENTITIES).map((row) => {
      const top = Array.from(row.values.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, perEntity);
      return { row, top, sum: top.reduce((s, [, v]) => s + v, 0) };
    });
    const tpTotals = new Map<string, number>();
    for (const e of entities) for (const [tp, v] of e.top) tpTotals.set(tp, (tpTotals.get(tp) ?? 0) + v);
    const tps = Array.from(tpTotals.entries()).sort((a, b) => b[1] - a[1]);

    const totalValue = entities.reduce((s, e) => s + e.sum, 0) || 1;
    const usable = 520;
    const leftGaps = NODE_GAP * Math.max(0, entities.length - 1);
    const rightGaps = TP_GAP * Math.max(0, tps.length - 1);
    const scale = (usable - Math.max(leftGaps, rightGaps)) / totalValue;
    const height = TOP * 2 + usable;

    // Posiciones de los nodos.
    let y = TOP;
    const leftNodes = entities.map((e) => {
      const h = Math.max(2, e.sum * scale);
      const node = { ...e, y, h };
      y += h + NODE_GAP;
      return node;
    });
    let yr = TOP;
    const tpLabel = new Map(table.cols.map((c) => [c.id, c.label]));
    const rightNodes = tps.map(([id, total]) => {
      const h = Math.max(2, total * scale);
      const node = { id, label: tpLabel.get(id) ?? id, total, y: yr, h };
      yr += h + TP_GAP;
      return node;
    });
    const rightById = new Map(rightNodes.map((n) => [n.id, n]));

    // Bandas: se apilan en cada extremo en el orden de los touchpoints de la derecha.
    const rightCursor = new Map(rightNodes.map((n) => [n.id, n.y]));
    const bands: Array<{ key: string; d: string; hl: boolean; title: string }> = [];
    for (const left of leftNodes) {
      let ly = left.y;
      const ordered = left.top.slice().sort((a, b) => (rightById.get(a[0])?.y ?? 0) - (rightById.get(b[0])?.y ?? 0));
      for (const [tp, v] of ordered) {
        const h = v * scale;
        const ry = rightCursor.get(tp) ?? 0;
        rightCursor.set(tp, ry + h);
        const x0 = LEFT_X + BAR_W;
        const x1 = RIGHT_X;
        const mx = (x0 + x1) / 2;
        bands.push({
          key: `${left.row.id}::${tp}`,
          hl: isHighlighted(left.row, highlight),
          title: `${left.row.label} → ${tpLabel.get(tp) ?? tp}: ${pct1(v)}%`,
          d: `M${x0} ${r1(ly)} C${mx} ${r1(ly)} ${mx} ${r1(ry)} ${x1} ${r1(ry)} L${x1} ${r1(ry + h)} C${mx} ${r1(ry + h)} ${mx} ${r1(ly + h)} ${x0} ${r1(ly + h)} Z`,
        });
        ly += h;
      }
    }
    return { leftNodes, rightNodes, bands, height: Math.max(height, yr + TOP, y + TOP) };
  }, [highlight, perEntity, table]);

  const anyHighlight = layout.leftNodes.some((n) => isHighlighted(n.row, highlight));
  const topTp = layout.rightNodes[0];

  return (
    <NetworkFigure
      label={t(
        `Gráfica 1 · ${METRIC_UNIT.es[metricMode]}, top ${perEntity} touchpoints por ${entitySingular}`,
        `Chart 1 · ${METRIC_UNIT.en[metricMode]}, top ${perEntity} touchpoints per ${entitySingular}`
      )}
      title={t(`Flujo de ${noun}: de ${entityLabel} a touchpoint`, `${noun[0].toUpperCase()}${noun.slice(1)} flow: from ${entityLabel} to touchpoint`)}
      note={t(
        `Grosor de banda: ${noun}. A la derecha, la suma por touchpoint.${
          anyHighlight ? ` Verde: ${highlight}.` : " Elige un sector en «Resaltar» para verlo en verde."
        }${table.rows.length > MAX_ENTITIES ? ` Se muestran las ${MAX_ENTITIES} entidades con más ${noun}.` : ""}`,
        `Band width: ${noun}. On the right, the sum per touchpoint.${
          anyHighlight ? ` Green: ${highlight}.` : " Pick a sector in “Highlight” to see it in green."
        }${table.rows.length > MAX_ENTITIES ? ` Showing the ${MAX_ENTITIES} entities with the most ${noun}.` : ""}`
      )}
      actions={
        <Segmented
          label={t("Touchpoints por fila", "Touchpoints per row")}
          value={perEntity}
          options={[
            { value: 3, label: "Top 3" },
            { value: 5, label: "Top 5" },
          ]}
          onChange={setPerEntity}
        />
      }
      source={source}
    >
      {layout.leftNodes.length ? (
        <div className="overflow-x-auto">
          <svg
            viewBox={`0 0 ${VB_W} ${r1(layout.height)}`}
            role="img"
            aria-label={t(
              `Flujo de ${layout.leftNodes.length} entidades hacia ${layout.rightNodes.length} touchpoints.${
                topTp ? ` ${topTp.label} concentra ${pct1(topTp.total)} puntos.` : ""
              }`,
              `Flow from ${layout.leftNodes.length} entities to ${layout.rightNodes.length} touchpoints.${
                topTp ? ` ${topTp.label} accounts for ${pct1(topTp.total)} points.` : ""
              }`
            )}
            className="block h-auto w-full min-w-[760px] font-sans"
          >
            <g>
              {layout.bands
                .slice()
                .sort((a, b) => Number(a.hl) - Number(b.hl))
                .map((band) => (
                  <path
                    key={band.key}
                    d={band.d}
                    fill={anyHighlight ? (band.hl ? "#2E7D55" : "#C8C8C2") : "#8FAF98"}
                    fillOpacity={anyHighlight ? (band.hl ? 0.75 : 0.55) : 0.55}
                  >
                    <title>{band.title}</title>
                  </path>
                ))}
            </g>
            <g fontSize={14} fill="#1C2B21">
              {layout.leftNodes.map((node) => {
                const hl = isHighlighted(node.row, highlight);
                return (
                  <g key={node.row.id}>
                    <rect x={LEFT_X} y={r1(node.y)} width={BAR_W} height={r1(node.h)} fill={hl ? "#222623" : "#455F51"} />
                    <text x={LEFT_X - 12} y={r1(node.y + node.h / 2)} textAnchor="end" dominantBaseline="middle" fontWeight={hl ? 700 : 500}>
                      {truncate(node.row.label, 26)}
                    </text>
                  </g>
                );
              })}
            </g>
            <g fontSize={14} fill="#1C2B21">
              {layout.rightNodes.map((node) => (
                <g key={node.id}>
                  <rect x={RIGHT_X} y={r1(node.y)} width={BAR_W} height={r1(node.h)} fill="#455F51" />
                  <text x={RIGHT_X + BAR_W + 12} y={r1(node.y + node.h / 2)} dominantBaseline="middle" fontWeight={600}>
                    {truncate(node.label, 24)}{" "}
                    <tspan fill="#6E6E68" fontWeight={400}>
                      {pct1(node.total)}
                    </tspan>
                  </text>
                </g>
              ))}
            </g>
          </svg>
        </div>
      ) : (
        <p className="font-serif text-sm text-gris">{t("No hay conexiones con datos para esta selección.", "No connections with data for this selection.")}</p>
      )}
    </NetworkFigure>
  );
}
