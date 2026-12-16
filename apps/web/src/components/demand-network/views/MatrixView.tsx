"use client";

// Vista «Matriz» (lienzo «Network-Matriz»): filas = entidades del nivel (sector, subsector, categoría o
// marca), columnas = touchpoints ordenados por total. Escala secuencial Niebla → Verde Marca; contorno
// Grafito en la relación más fuerte; fila de promedio al pie.

import { useMemo, useState } from "react";

import NetworkFigure, { METRIC_NOUN, METRIC_UNIT, SEQ, Segmented, SequentialLegend } from "./NetworkFigure";
import { buildEntityTable, isHighlighted, pct1 } from "./entityTable";
import { useLang } from "../../../lib/i18n";
import { baseLine, isSmallBase, SMALL_BASE_MARK } from "../../../lib/sample-size";

import type { DNLink, DNMetric, DNNode } from "./types";

const MAX_ROWS = 25;

export default function MatrixView({
  nodes,
  links,
  metricMode,
  highlight,
  entityLabel,
  source,
}: {
  nodes: DNNode[];
  links: DNLink[];
  metricMode: DNMetric;
  highlight: string | null;
  entityLabel: string;
  source: string;
}) {
  const { t, lang } = useLang();
  const noun = METRIC_NOUN[lang][metricMode];
  const [colCount, setColCount] = useState(11);
  const table = useMemo(() => buildEntityTable(nodes, links, metricMode), [links, metricMode, nodes]);
  const cols = table.cols.slice(0, colCount);
  const rows = table.rows.slice(0, MAX_ROWS);

  const { max, maxKey } = useMemo(() => {
    let best = 0;
    let key = "";
    for (const row of rows) {
      for (const col of cols) {
        const v = row.values.get(col.id) ?? 0;
        if (v > best) {
          best = v;
          key = `${row.id}::${col.id}`;
        }
      }
    }
    return { max: best || 1, maxKey: key };
  }, [cols, rows]);

  const averages = cols.map((col) => {
    const vals = rows.map((row) => row.values.get(col.id)).filter((v): v is number => typeof v === "number");
    return vals.length ? vals.reduce((s, v) => s + v, 0) / vals.length : null;
  });

  return (
    <NetworkFigure
      label={t(`Gráfica 1 · ${METRIC_UNIT.es[metricMode]}`, `Chart 1 · ${METRIC_UNIT.en[metricMode]}`)}
      title={t(`Matriz de ${noun}: ${entityLabel} y touchpoints`, `${noun[0].toUpperCase()}${noun.slice(1)} matrix: ${entityLabel} and touchpoints`)}
      note={t(
        `Filas: ${entityLabel}. Columnas: touchpoints ordenados por ${noun} total. Más oscuro, más ${noun}. Contorno negro: la relación más fuerte.${
          table.rows.length > MAX_ROWS ? ` Se muestran las ${MAX_ROWS} filas con más ${noun} de ${table.rows.length}.` : ""
        }`,
        `Rows: ${entityLabel}. Columns: touchpoints sorted by total ${noun}. Darker means more ${noun}. Black outline: the strongest relationship.${
          table.rows.length > MAX_ROWS ? ` Showing the ${MAX_ROWS} rows with the most ${noun} out of ${table.rows.length}.` : ""
        }`
      )}
      actions={
        <Segmented
          label={t("Columnas", "Columns")}
          value={colCount}
          options={[
            { value: 11, label: "Top 11" },
            { value: 20, label: "Top 20" },
            { value: 999, label: t("Todas", "All") },
          ]}
          onChange={setColCount}
        />
      }
      legend={<SequentialLegend from={t("Menor", "Lower")} to={t("Mayor", "Higher")} />}
      source={source}
    >
      {rows.length ? (
        <div className="max-h-[720px] overflow-auto">
          <table className="w-full min-w-[900px] border-collapse tabular-nums [table-layout:fixed]">
            <thead className="sticky top-0 z-10 bg-white">
              <tr className="border-b border-tinta">
                <th scope="col" className="w-[190px] pb-2 text-left align-bottom">
                  <span className="etiqueta">{entityLabel}</span>
                </th>
                {cols.map((col) => (
                  <th key={col.id} scope="col" className="w-[84px] px-0.5 pb-2 text-center align-bottom text-xs font-semibold leading-tight">
                    {col.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const hl = isHighlighted(row, highlight);
                return (
                  <tr key={row.id}>
                    <th
                      scope="row"
                      className={`truncate border-b border-[#F0F0EC] pr-2 text-left text-sm ${hl ? "font-semibold" : "font-normal"}`}
                      title={row.label}
                    >
                      {row.label}
                    </th>
                    {cols.map((col) => {
                      const v = row.values.get(col.id);
                      if (v == null) {
                        return (
                          <td key={col.id} className="p-0.5">
                            <div className="flex h-11 items-center justify-center text-sm text-borde">—</div>
                          </td>
                        );
                      }
                      const q = Math.max(0, Math.min(4, Math.floor((v / max) * 5 - 1e-9)));
                      const isMax = `${row.id}::${col.id}` === maxKey;
                      const base = row.bases.get(col.id) ?? null;
                      const small = isSmallBase(base);
                      return (
                        <td
                          key={col.id}
                          className="p-0.5"
                          title={`${row.label} · ${col.label}: ${pct1(v)}%${base != null ? `\n${baseLine(base, lang)}` : ""}`}
                        >
                          <div
                            className="flex h-11 items-center justify-center text-[15px]"
                            style={{
                              background: SEQ[q],
                              color: q >= 3 ? "#FFFFFF" : "#1C2B21",
                              fontWeight: isMax ? 700 : 500,
                              outline: isMax ? "3px solid #222623" : "none",
                              outlineOffset: -2,
                            }}
                          >
                            {pct1(v)}
                            {small ? <span className="ml-0.5 text-xs font-semibold">{SMALL_BASE_MARK}</span> : null}
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
              <tr className="border-t border-tinta">
                <th scope="row" className="pt-2.5 text-left">
                  <span className="etiqueta">{t("Promedio", "Average")}</span>
                </th>
                {averages.map((v, i) => (
                  <td key={cols[i].id} className="px-0.5 pt-2.5 text-center text-sm font-semibold">
                    {v == null ? "—" : pct1(v)}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      ) : (
        <p className="font-serif text-sm text-gris">{t("No hay conexiones con datos para esta selección.", "No connections with data for this selection.")}</p>
      )}
    </NetworkFigure>
  );
}
