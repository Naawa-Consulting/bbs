import { buildAggregatedLinks, getLinkBase, getMetricValue } from "./helpers";
import type { DNLink, DNMetric, DNNode } from "./types";

export type EntityRow = {
  id: string;
  label: string;
  sector: string | null;
  /** Valor de la métrica (0..1) por id de touchpoint. */
  values: Map<string, number>;
  /** Personas detrás de cada valor (B-003), por id de touchpoint; ausente = no se sabe. */
  bases: Map<string, number>;
  total: number;
};

export type TouchpointCol = { id: string; label: string; total: number; rows: number };

/**
 * Filas = nodos «brand» de la vista (sectores, subsectores, categorías o marcas, según el modo);
 * columnas = touchpoints. Solo enlaces primarios con valor > 0.
 */
export function buildEntityTable(nodes: DNNode[], links: DNLink[], metric: DNMetric) {
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const rowsById = new Map<string, EntityRow>();
  const colsById = new Map<string, TouchpointCol>();

  for (const link of buildAggregatedLinks(links)) {
    if (link.type !== "primary_tp_brand") continue;
    const value = getMetricValue(link, metric);
    if (!(value > 0)) continue;
    const entity = nodeById.get(link.target);
    const tp = nodeById.get(link.source);
    if (!entity || !tp || entity.type !== "brand" || tp.type !== "touchpoint") continue;

    let row = rowsById.get(entity.id);
    if (!row) {
      row = { id: entity.id, label: entity.label, sector: entity.sector ?? null, values: new Map(), bases: new Map(), total: 0 };
      rowsById.set(entity.id, row);
    }
    row.values.set(tp.id, value);
    const base = getLinkBase(link, metric);
    if (base !== null) row.bases.set(tp.id, base);
    row.total += value;

    let col = colsById.get(tp.id);
    if (!col) {
      col = { id: tp.id, label: tp.label, total: 0, rows: 0 };
      colsById.set(tp.id, col);
    }
    col.total += value;
    col.rows += 1;
  }

  const rows = Array.from(rowsById.values()).sort((a, b) => b.total - a.total || a.label.localeCompare(b.label));
  const cols = Array.from(colsById.values()).sort((a, b) => b.total - a.total || a.label.localeCompare(b.label));
  return { rows, cols };
}

export const isHighlighted = (row: EntityRow, highlight: string | null) =>
  Boolean(highlight) && (row.label === highlight || row.sector === highlight);

export const pct1 = (value: number) => (value * 100).toFixed(1);
