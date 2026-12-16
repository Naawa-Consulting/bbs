import type { TrackingBrandMetricKey, TrackingSeriesModel, TrackingTouchpointMetricKey } from "../types";
import { pick, type Lang } from "../../../lib/i18n";
import { localizeServerNotice } from "../../../lib/server-messages";
import { BRAND_METRIC_LABEL, ENTITY_NAMES, TP_METRIC_LABEL } from "../components/TrendsView";

const BRAND_METRICS: TrackingBrandMetricKey[] = [
  "brand_awareness",
  "ad_awareness",
  "brand_consideration",
  "brand_purchase",
  "brand_satisfaction",
  "brand_recommendation",
  "csat",
  "nps",
];
const TOUCHPOINT_METRICS: TrackingTouchpointMetricKey[] = ["recall", "consideration", "purchase"];

function toCell(value: number | null) {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return Number(value.toFixed(2));
}

export async function exportTrackingXlsx(model: TrackingSeriesModel, lang: Lang) {
  const xlsx = await import("xlsx");
  const workbook = xlsx.utils.book_new();
  // Encabezados en el idioma activo; las etiquetas del API vienen en inglés.
  const entityName = ENTITY_NAMES[model.resolved_breakdown][lang].singular;
  const entityHeader = `${entityName[0].toUpperCase()}${entityName.slice(1)}`;
  const deltaLabel = (delta: TrackingSeriesModel["delta_columns"][number]) =>
    `${pick(lang, "Cambio", "Change")} ${delta.to} vs ${delta.from}`;

  const entityRows = model.entity_rows.map((row) => {
    const output: Record<string, string | number | null> = { [entityHeader]: row.entity };
    for (const metricKey of BRAND_METRICS) {
      const meta = model.metric_meta_brand[metricKey];
      if (!meta) continue;
      const label = BRAND_METRIC_LABEL[metricKey][lang];
      for (const period of model.periods) {
        output[`${label} ${period.label}`] = toCell(row.metrics[metricKey]?.values?.[period.key] ?? null);
      }
      for (const delta of model.delta_columns) {
        output[`${label} ${deltaLabel(delta)}`] = toCell(row.metrics[metricKey]?.deltas?.[delta.key] ?? null);
      }
    }
    return output;
  });

  const secondaryRows = model.secondary_rows.map((row) => {
    const output: Record<string, string | number | null> = { Touchpoint: row.entity };
    for (const metricKey of TOUCHPOINT_METRICS) {
      const meta = model.metric_meta_touchpoint[metricKey];
      if (!meta) continue;
      const label = TP_METRIC_LABEL[metricKey][lang];
      for (const period of model.periods) {
        output[`${label} ${period.label}`] = toCell(row.metrics[metricKey]?.values?.[period.key] ?? null);
      }
      for (const delta of model.delta_columns) {
        output[`${label} ${deltaLabel(delta)}`] = toCell(row.metrics[metricKey]?.deltas?.[delta.key] ?? null);
      }
    }
    return output;
  });

  const fieldKey = pick(lang, "Campo", "Field");
  const valueKey = pick(lang, "Valor", "Value");
  const granularity =
    model.resolved_granularity === "quarter" ? pick(lang, "Trimestre", "Quarter") : pick(lang, "Año", "Year");
  const metadataRows = [
    [pick(lang, "Periodo de comparación", "Comparison period"), granularity],
    [pick(lang, "Desglose", "Breakdown"), entityHeader],
    [pick(lang, "Periodos", "Periods"), model.periods.map((item) => item.label).join(", ")],
    [pick(lang, "Estudios considerados", "Studies considered"), (model.meta.studies_considered || []).join(", ")],
    [pick(lang, "Estudios usados", "Studies used"), (model.meta.studies_used || []).join(", ")],
    [pick(lang, "Avisos", "Warnings"), (model.meta.warnings || []).map((w) => localizeServerNotice(lang, w)).join(" | ")],
    [pick(lang, "Exportado el", "Exported at"), new Date().toISOString()],
  ].map(([field, value]) => ({ [fieldKey]: field, [valueKey]: value }));

  xlsx.utils.book_append_sheet(workbook, xlsx.utils.json_to_sheet(entityRows), pick(lang, "Comparativo", "Comparison"));
  xlsx.utils.book_append_sheet(workbook, xlsx.utils.json_to_sheet(secondaryRows), "Touchpoints");
  xlsx.utils.book_append_sheet(workbook, xlsx.utils.json_to_sheet(metadataRows), pick(lang, "Metadatos", "Metadata"));
  xlsx.writeFile(workbook, `${pick(lang, "tendencias", "trends-series")}-${Date.now()}.xlsx`);
}
