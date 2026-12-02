import type { JourneyStage } from "./journeySchema";

/** Nombre en español de cada etapa, como se muestra en la UI. */
export const STAGE_NAME_ES: Record<JourneyStage, string> = {
  "Brand Awareness": "Awareness",
  "Ad Awareness": "Ad Awareness",
  "Brand Consideration": "Consideración",
  "Brand Purchase": "Compra",
  "Brand Satisfaction": "Satisfacción",
  "Brand Recommendation": "Recomendación",
};

export const stageNameEs = (stage: JourneyStage | string | null | undefined) =>
  stage ? STAGE_NAME_ES[stage as JourneyStage] ?? String(stage) : "";

export const linkNameEs = (from: JourneyStage | string, to: JourneyStage | string) =>
  `${stageNameEs(from)} → ${stageNameEs(to)}`;

const MINUS = "−";

/** Puntos con signo tipográfico: 0.123 → «+12.3 pts», −0.05 → «−5.0 pts». */
export const signedPts = (value: number | null | undefined, decimals = 1) => {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  const points = value * 100;
  const eps = decimals === 0 ? 0.5 : 0.05;
  const sign = points >= eps ? "+" : points <= -eps ? MINUS : "±";
  return `${sign}${Math.abs(points).toFixed(decimals)} pts`;
};

/** Puntos sin signo: 0.123 → «12.3 pts». */
export const pts = (value: number | null | undefined, decimals = 1) =>
  typeof value === "number" && Number.isFinite(value) ? `${Math.abs(value * 100).toFixed(decimals)} pts` : "—";

/** Porcentaje: 0.123 → «12.3%». Acepta 0..1 o 0..100. */
export const pctEs = (value: number | null | undefined, decimals = 1) => {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  const scaled = Math.abs(value) <= 1 ? value * 100 : value;
  return `${scaled.toFixed(decimals)}%`;
};
