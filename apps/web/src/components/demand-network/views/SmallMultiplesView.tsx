"use client";

// Vista «Por sector» (lienzo «Network-Sector»): una tarjeta por entidad del nivel con sus touchpoints
// principales, misma escala en todas. Verde: el touchpoint con más valor en cada tarjeta.

import { useMemo, useState } from "react";

import NetworkFigure, { METRIC_NOUN, METRIC_UNIT, Segmented } from "./NetworkFigure";
import { buildEntityTable, isHighlighted, pct1 } from "./entityTable";
import { useLang } from "../../../lib/i18n";

import type { DNLink, DNMetric, DNNode } from "./types";

const MAX_CARDS = 24;

export default function SmallMultiplesView({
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
  const [topN, setTopN] = useState(5);
  const table = useMemo(() => buildEntityTable(nodes, links, metricMode), [links, metricMode, nodes]);
  const tpLabel = useMemo(() => new Map(table.cols.map((c) => [c.id, c.label])), [table.cols]);

  const cards = useMemo(
    () =>
      table.rows.slice(0, MAX_CARDS).map((row) => ({
        row,
        items: Array.from(row.values.entries())
          .sort((a, b) => b[1] - a[1])
          .slice(0, topN)
          .map(([id, v]) => ({ id, label: tpLabel.get(id) ?? id, v })),
      })),
    [table.rows, topN, tpLabel]
  );
  const max = Math.max(0.0001, ...cards.flatMap((c) => c.items.map((i) => i.v)));

  return (
    <NetworkFigure
      label={t(`Gráfica 1 · ${METRIC_UNIT.es[metricMode]}`, `Chart 1 · ${METRIC_UNIT.en[metricMode]}`)}
      title={t(`Touchpoints principales por ${entitySingular}`, `Top touchpoints by ${entitySingular}`)}
      note={t(
        `Una tarjeta por ${entitySingular}, misma escala en todas. Verde: el touchpoint con más ${noun} en cada tarjeta.${
          table.rows.length > MAX_CARDS ? ` Se muestran las ${MAX_CARDS} con más ${noun} de ${table.rows.length}.` : ""
        }`,
        `One card per ${entitySingular}, same scale in all. Green: the touchpoint with the most ${noun} in each card.${
          table.rows.length > MAX_CARDS ? ` Showing the ${MAX_CARDS} with the most ${noun} out of ${table.rows.length}.` : ""
        }`
      )}
      actions={
        <Segmented
          label={t("Mostrar", "Show")}
          value={topN}
          options={[
            { value: 5, label: "Top 5" },
            { value: 10, label: "Top 10" },
          ]}
          onChange={setTopN}
        />
      }
      source={source}
    >
      {cards.length ? (
        <div className="grid grid-cols-1 gap-3 min-[560px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {cards.map(({ row, items }) => {
            const hl = isHighlighted(row, highlight);
            return (
              <div
                key={row.id}
                className={`flex flex-col gap-2 border border-filete px-3.5 pb-3 pt-3.5 ${hl ? "border-t-2 border-t-marca bg-niebla" : "border-t-tinta"}`}
              >
                <span className="truncate text-[15px] font-semibold" title={row.label}>
                  {row.label}
                </span>
                {items.map((item, i) => (
                  <div key={item.id} className="grid grid-cols-[96px_minmax(0,1fr)] items-center gap-2">
                    <span className={`truncate text-xs ${i === 0 ? "font-bold" : "font-medium"}`} title={item.label}>
                      {item.label}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <div
                        className="h-3"
                        style={{ width: `${(item.v / max) * 78}%`, background: i === 0 ? "#2E7D55" : "#C8C8C2" }}
                      />
                      <span className="text-xs font-semibold tabular-nums">{pct1(item.v)}</span>
                    </div>
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      ) : (
        <p className="font-serif text-sm text-gris">{t("No hay conexiones con datos para esta selección.", "No connections with data for this selection.")}</p>
      )}
    </NetworkFigure>
  );
}
