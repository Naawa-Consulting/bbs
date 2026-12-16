"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { localeOf, pick, useLang, type Lang } from "../../../lib/i18n";
import type { HeatmapCell, HeatmapColumn, JourneyHeatmapMatrix } from "../heatmap/buildJourneyHeatmap";
import { formatBase, isSmallBase, SMALL_BASE_MARK, SMALL_BASE_N, smallBaseNote } from "../../../lib/sample-size";

type JourneyHeatmapTableProps = {
  matrix: JourneyHeatmapMatrix;
  focusedBrandName?: string | null;
  onFocusBrand?: (brandName: string | null) => void;
  benchmarkLabel?: string;
  /** Nombre singular de la fila: «sector», «subsector», «categoría», «marca». */
  entityLabel?: string;
  source?: string;
};

type HeatmapTab = "levels" | "conversion" | "gap";

const headerLabel = (col: HeatmapColumn) => col.label;

const clamp01 = (value: number) => Math.max(0, Math.min(1, value));

const pct = (value: number | null) => (typeof value === "number" ? `${(value * 100).toFixed(1)}%` : "--");
const pts = (value: number | null) => {
  if (typeof value !== "number") return "--";
  return `${value >= 0 ? "+" : ""}${(value * 100).toFixed(1)} pts`;
};
const pctMetric = (value: number | null) => {
  if (typeof value !== "number") return "--";
  const scaled = Math.abs(value) <= 1 ? value * 100 : value;
  return `${scaled.toFixed(1)}%`;
};

const SEQ = ["#E6EDE8", "#BACEBF", "#8FAF98", "#5E7A69", "#455F51"];
const MINUS = "\u2212";
const signedNumber = (v: number, dec: number) => {
  const eps = dec === 0 ? 0.5 : 0.05;
  return `${v >= eps ? "+" : v <= -eps ? MINUS : "\u00b1"}${Math.abs(v).toFixed(dec)}`;
};

const formatValue = (col: HeatmapColumn, value: number | null) => {
  if (value == null) return "--";
  if (col.key === "journey_index") return `${Math.round(value * 100)}`;
  if (col.key === "nps" || col.key === "csat") return pctMetric(value);
  return pct(value);
};
const formatSample = (value: number, lang: Lang) => Math.round(value).toLocaleString(localeOf(lang));

const buildTooltip = (
  tab: HeatmapTab,
  rowLabel: string,
  col: HeatmapColumn,
  cell: HeatmapCell | undefined,
  benchmarkLabel: string,
  lang: Lang
) => {
  if (!cell) return "";
  if (cell.missing)
    return `${rowLabel} - ${col.label}\n${pick(lang, "No disponible para esta selección.", "Not available for this selection.")}`;
  const sampleLines = [
    pick(
      lang,
      `Muestra entrevistada: ${formatSample(cell.coverageSample, lang)} panelistas`,
      `Interviewed sample: ${formatSample(cell.coverageSample, lang)} panelists`
    ),
    col.group === "conversion" && cell.effectiveBase != null
      ? pick(
          lang,
          `Base de la conversión: ~${formatBase(cell.effectiveBase, lang)} personas (quienes llegaron a la etapa anterior)`,
          `Conversion base: ~${formatBase(cell.effectiveBase, lang)} people (those who reached the previous stage)`
        )
      : null,
    isSmallBase(cell.effectiveBase)
      ? pick(
          lang,
          `${SMALL_BASE_MARK} Base menor a ${SMALL_BASE_N} personas: léela con cuidado.`,
          `${SMALL_BASE_MARK} Base under ${SMALL_BASE_N} people: read with care.`
        )
      : null,
  ]
    .filter(Boolean)
    .join("\n");

  if (tab === "levels") {
    return [
      `${rowLabel} - ${col.label}`,
      `${pick(lang, "Valor", "Value")}: ${formatValue(col, cell.value)}`,
      sampleLines,
    ].join("\n");
  }

  if (tab === "conversion") {
    const quality = cell.anomalyFlag
      ? [
          pick(
            lang,
            "Calidad: anomalía detectada (conversión >100% o etapas no monótonas).",
            "Quality: anomaly detected (conversion >100% or non-monotonic stages)."
          ),
          cell.excludedFromIndex
            ? pick(lang, "Journey Index: este tramo queda excluido.", "Journey Index: this step is excluded.")
            : null,
        ]
          .filter(Boolean)
          .join("\n")
      : null;
    return [
      `${rowLabel} - ${col.label}`,
      `${pick(lang, "Conversión", "Conversion")}: ${pct(cell.value)}`,
      `${pick(lang, "Diferencia vs bench", "Gap vs. bench")}: ${pts(cell.delta)}`,
      sampleLines,
      quality,
    ].join("\n");
  }

  return [
    `${rowLabel} - ${col.label}`,
    `${pick(lang, "Valor", "Value")}: ${formatValue(col, cell.value)}`,
    `${benchmarkLabel}: ${formatValue(col, cell.benchmarkValue)}`,
    `${pick(lang, "Diferencia", "Delta")}: ${pts(cell.delta)}`,
    sampleLines,
  ].join("\n");
};

export default function JourneyHeatmapTable({
  matrix,
  focusedBrandName = null,
  onFocusBrand,
  benchmarkLabel = "Benchmark",
  entityLabel: entityLabelProp,
  source: sourceProp,
}: JourneyHeatmapTableProps) {
  const { t, lang } = useLang();
  const entityLabel = entityLabelProp ?? t("marca", "brand");
  const source =
    sourceProp ??
    t(
      "Fuente: BBS, base consolidada de estudios. La escala de color se calcula por columna.",
      "Source: BBS, consolidated study base. The color scale is calculated by column."
    );
  const [sortKey, setSortKey] = useState<string>("stage:Brand Awareness");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [rowMode, setRowMode] = useState<"top25" | "all">("top25");
  const [activeTab, setActiveTab] = useState<HeatmapTab>("levels");
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const ROW_HEIGHT = 44;

  const HEADER_HEIGHT = 44;
  const VIEWPORT_HEIGHT = 620;

  const columns = useMemo(() => {
    const levels = matrix.columns.filter((col) => col.group === "stage" || col.group === "metric");
    const conversions = matrix.columns.filter((col) => col.group === "conversion");
    const gap = matrix.columns.filter((col) => col.group === "stage" || col.group === "metric" || col.group === "conversion");

    if (activeTab === "conversion") return conversions;
    if (activeTab === "gap") return gap;
    return levels;
  }, [activeTab, matrix.columns]);
  // Nota de base chica si alguna cifra de la pestaña activa tiene base < 30 (en cualquier fila, no solo
  // las visibles en la ventana virtual).
  const hasSmallBase = useMemo(
    () =>
      matrix.rows.some((row) =>
        columns.some((col) => {
          const cell = row.cells[col.key];
          return Boolean(cell && !cell.missing && isSmallBase(cell.effectiveBase));
        })
      ),
    [columns, matrix.rows]
  );

  useEffect(() => {
    if (!columns.some((col) => col.key === sortKey)) {
      setSortKey(columns[0]?.key || "");
      setSortDir("desc");
    }
  }, [columns, sortKey]);

  const sortedRows = useMemo(() => {
    const benchmarkRows = matrix.rows.filter((row) => row.isBenchmark);
    const nonBenchmark = matrix.rows.filter((row) => !row.isBenchmark);
    const ordered = nonBenchmark.slice().sort((a, b) => {
      const av = a.cells[sortKey]?.value;
      const bv = b.cells[sortKey]?.value;
      const aNum = typeof av === "number" ? av : Number.NEGATIVE_INFINITY;
      const bNum = typeof bv === "number" ? bv : Number.NEGATIVE_INFINITY;
      return sortDir === "desc" ? bNum - aNum : aNum - bNum;
    });

    const body = rowMode === "all" ? ordered : ordered.slice(0, 25);
    return { benchmarkRows, body };
  }, [matrix.rows, rowMode, sortDir, sortKey]);

  const bodyWindow = useMemo(() => {
    const shouldVirtualize = rowMode === "all" && sortedRows.body.length > 120;
    if (!shouldVirtualize) {
      return {
        rows: sortedRows.body,
        topSpacer: 0,
        bottomSpacer: 0,
      };
    }
    const overscan = 12;
    const start = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - overscan);
    const visibleCount = Math.ceil(VIEWPORT_HEIGHT / ROW_HEIGHT) + overscan * 2;
    const end = Math.min(sortedRows.body.length, start + visibleCount);
    return {
      rows: sortedRows.body.slice(start, end),
      topSpacer: start * ROW_HEIGHT,
      bottomSpacer: Math.max(0, (sortedRows.body.length - end) * ROW_HEIGHT),
    };
  }, [rowMode, scrollTop, sortedRows.body]);

  useEffect(() => {
    const node = scrollerRef.current;
    if (!node) return;
    const onScroll = () => setScrollTop(node.scrollTop);
    node.addEventListener("scroll", onScroll, { passive: true });
    return () => node.removeEventListener("scroll", onScroll);
  }, [columns, sortedRows]);

  // Escala secuencial Niebla → Verde Marca, calculada por columna sobre las filas que no son benchmark.
  const columnRanges = useMemo(() => {
    const ranges: Record<string, { min: number; max: number }> = {};
    const body = matrix.rows.filter((row) => !row.isBenchmark);
    for (const col of columns) {
      const values = body
        .map((row) => row.cells[col.key])
        .filter((cell) => cell && !cell.missing && typeof cell.value === "number")
        .map((cell) => cell!.value as number);
      if (values.length) ranges[col.key] = { min: Math.min(...values), max: Math.max(...values) };
    }
    return ranges;
  }, [columns, matrix.rows]);

  const getCellStyle = (col: HeatmapColumn, cell: HeatmapCell | undefined, isBenchmark: boolean) => {
    if (!cell || cell.missing) return { background: "#FFFFFF", color: "#6E6E68" };
    if (isBenchmark) return { background: "#F6F6F4", color: "#1C2B21" };
    if (activeTab === "gap") {
      const d = cell.delta;
      return { background: "#FFFFFF", color: d == null ? "#6E6E68" : d < 0 ? "#8F5334" : "#455F51" };
    }
    const range = columnRanges[col.key];
    const value = cell.value;
    if (!range || typeof value !== "number") return { background: "#FFFFFF", color: "#1C2B21" };
    const t = range.max === range.min ? 0 : (value - range.min) / (range.max - range.min);
    const q = Math.max(0, Math.min(4, Math.floor(t * 5 - 1e-9)));
    return { background: SEQ[q], color: q >= 3 ? "#FFFFFF" : "#1C2B21" };
  };

  const cellText = (col: HeatmapColumn, cell: HeatmapCell | undefined, isBenchmark: boolean) => {
    if (!cell || cell.missing) return "—";
    if (activeTab === "gap" && !isBenchmark) {
      if (cell.delta == null) return "—";
      return col.key === "journey_index" ? signedNumber(cell.delta * 100, 0) : signedNumber(cell.delta * 100, 1);
    }
    return formatValue(col, cell.value ?? null);
  };

  const tabTitles: Record<HeatmapTab, string> = {
    levels: t(`Comparativo por ${entityLabel}: niveles por etapa`, `Comparison by ${entityLabel}: levels by stage`),
    conversion: t(
      `Comparativo por ${entityLabel}: conversión entre etapas`,
      `Comparison by ${entityLabel}: conversion between stages`
    ),
    gap: t(
      `Comparativo por ${entityLabel}: brecha vs ${benchmarkLabel.toLowerCase()}`,
      `Comparison by ${entityLabel}: gap vs. ${benchmarkLabel.toLowerCase()}`
    ),
  };
  const tabUnits: Record<HeatmapTab, string> = {
    levels: t("% de la base por etapa", "% of the base by stage"),
    conversion: t("% que avanza a la siguiente etapa", "% moving on to the next stage"),
    gap: t(`pts vs ${benchmarkLabel.toLowerCase()}`, `pts vs. ${benchmarkLabel.toLowerCase()}`),
  };

  const renderRow = (row: (typeof matrix.rows)[number], stickyTop?: number) => {
    const isFocused = !!focusedBrandName && row.brandName === focusedBrandName;
    const sticky = stickyTop != null;
    return (
      <tr key={row.key} className="border-b border-filete">
        <th
          scope="row"
          className={`sticky left-0 border-r border-filete px-3 text-left text-[15px] ${
            sticky ? "z-[19] bg-humo" : "z-[12] bg-white"
          } ${row.isBenchmark || isFocused ? "font-semibold" : "font-normal"}`}
          style={sticky ? { top: `${stickyTop}px`, height: ROW_HEIGHT } : { height: ROW_HEIGHT }}
        >
          <span className="flex items-center gap-2 whitespace-nowrap">
            {onFocusBrand && !row.isBenchmark ? (
              <button type="button" className="text-left hover:underline" onClick={() => onFocusBrand(row.brandName)}>
                {row.brandName}
              </button>
            ) : (
              row.brandName
            )}
            {isFocused ? (
              <span className="bg-grafito px-1.5 py-0.5 text-[10px] font-semibold tracking-etiqueta text-white">{t("FOCO", "FOCUS")}</span>
            ) : null}
          </span>
        </th>
        {columns.map((col) => {
          const cell = row.cells[col.key];
          const style = getCellStyle(col, cell, row.isBenchmark);
          return (
            <td
              key={`${row.key}-${col.key}`}
              className={`p-0 text-right ${sticky ? "sticky z-[18]" : ""}`}
              style={sticky ? { top: `${stickyTop}px` } : undefined}
              title={buildTooltip(activeTab, row.brandName, col, cell, benchmarkLabel, lang)}
            >
              <div
                className="flex min-w-[96px] items-center justify-end gap-1 border-l-2 border-white px-3 text-[15px] font-medium tabular-nums"
                style={{ ...style, height: ROW_HEIGHT }}
              >
                {cellText(col, cell, row.isBenchmark)}
                {cell && !cell.missing && isSmallBase(cell.effectiveBase) ? (
                  <span className="text-[12px] font-semibold" aria-label={t("base menor a 30", "base under 30")}>
                    {SMALL_BASE_MARK}
                  </span>
                ) : null}
                {activeTab === "conversion" && cell?.anomalyFlag ? (
                  <span className="text-[11px] font-semibold" title={t(
                      "Anomalía: conversión >100% o etapas no monótonas",
                      "Anomaly: conversion >100% or non-monotonic stages"
                    )}>
                    !
                  </span>
                ) : null}
              </div>
            </td>
          );
        })}
      </tr>
    );
  };

  return (
    <figure className="m-0 flex flex-col gap-2 border border-filete bg-white p-8">
      <div className="flex flex-wrap items-start justify-between gap-5">
        <div className="flex min-w-0 flex-[1_1_520px] flex-col gap-2">
          <span className="etiqueta text-[11px]">
            {t("Gráfica 2", "Chart 2")} · {tabUnits[activeTab]}
          </span>
          <h2 className="m-0 text-[28px] font-medium leading-tight tracking-[-0.01em]">{tabTitles[activeTab]}</h2>
        </div>
        <div role="group" aria-label={t("Vista de la tabla", "Table view")} className="flex divide-x divide-filete border border-borde">
          {(
            [
              ["levels", t("Niveles", "Levels")],
              ["conversion", t("Conversión", "Conversion")],
              ["gap", t("Brecha vs benchmark", "Gap vs. benchmark")],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={activeTab === value}
              onClick={() => setActiveTab(value)}
              className={`min-h-[44px] px-4 text-sm font-medium transition-colors ${
                activeTab === value ? "bg-marca text-white" : "bg-white text-tinta hover:bg-niebla"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {matrix.rows.length > 26 && (
        <div role="group" aria-label={t("Filas visibles", "Visible rows")} className="mt-2 flex w-fit divide-x divide-filete border border-borde">
          {(
            [
              ["top25", "Top 25"],
              ["all", t("Todas", "All")],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={rowMode === value}
              onClick={() => setRowMode(value)}
              className={`min-h-[36px] px-3 text-xs font-medium ${
                rowMode === value ? "bg-marca text-white" : "bg-white text-tinta hover:bg-niebla"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      <div ref={scrollerRef} className="mt-5 max-h-[620px] overflow-auto">
        <table className="w-full min-w-[960px] border-separate border-spacing-0 tabular-nums">
          <thead className="sticky top-0 z-20 bg-white">
            <tr>
              <th
                scope="col"
                className="sticky left-0 z-30 min-w-[190px] border-b border-tinta bg-white py-2.5 pl-3 pr-3 text-left"
                style={{ height: HEADER_HEIGHT }}
              >
                <span className="etiqueta text-[11px]">{entityLabel}</span>
              </th>
              {columns.map((col) => (
                <th key={col.key} scope="col" className="border-b border-tinta bg-white px-3 py-2.5 text-right align-bottom">
                  <button
                    type="button"
                    className="inline-flex items-end gap-1 text-right text-[11px] font-medium uppercase leading-tight tracking-etiqueta text-gris hover:text-tinta"
                    onClick={() => {
                      if (sortKey === col.key) setSortDir((prev) => (prev === "desc" ? "asc" : "desc"));
                      else {
                        setSortKey(col.key);
                        setSortDir("desc");
                      }
                    }}
                    title={t(`Ordenar por ${headerLabel(col)}`, `Sort by ${headerLabel(col)}`)}
                  >
                    <span>{headerLabel(col)}</span>
                    {sortKey === col.key ? <span aria-hidden>{sortDir === "desc" ? "↓" : "↑"}</span> : null}
                  </button>
                </th>
              ))}
            </tr>
          </thead>

          {sortedRows.benchmarkRows.length > 0 && (
            <tbody>{sortedRows.benchmarkRows.map((row, idx) => renderRow(row, HEADER_HEIGHT + idx * ROW_HEIGHT))}</tbody>
          )}

          <tbody>
            {bodyWindow.topSpacer > 0 && (
              <tr>
                <td colSpan={columns.length + 1} style={{ height: `${bodyWindow.topSpacer}px` }} />
              </tr>
            )}
            {bodyWindow.rows.map((row) => renderRow(row))}
            {bodyWindow.bottomSpacer > 0 && (
              <tr>
                <td colSpan={columns.length + 1} style={{ height: `${bodyWindow.bottomSpacer}px` }} />
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="mt-4 flex flex-wrap justify-between gap-4 border-t border-filete pt-3">
        <div className="flex min-w-0 flex-col gap-1">
          <p className="m-0 font-serif text-[13px] text-gris">{source}</p>
          {hasSmallBase ? <p className="m-0 font-serif text-[13px] text-prosa">{smallBaseNote(lang)}</p> : null}
        </div>
        {activeTab !== "gap" ? (
          <div className="flex items-center gap-0.5" aria-hidden="true">
            <span className="mr-1.5 text-xs text-gris">{t("Menor", "Lower")}</span>
            {SEQ.map((color) => (
              <span key={color} className="h-3 w-7" style={{ background: color }} />
            ))}
            <span className="ml-1.5 text-xs text-gris">{t("Mayor", "Higher")}</span>
          </div>
        ) : null}
      </div>
    </figure>
  );
}
