import type { Lang } from "../../../lib/i18n-shared";
import type { JourneyStage } from "./journeySchema";

/** Nombre de cada etapa en cada idioma, como se muestra en la UI. */
export const STAGE_NAMES: Record<JourneyStage, { es: string; en: string }> = {
  "Brand Awareness": { es: "Awareness", en: "Awareness" },
  "Ad Awareness": { es: "Ad Awareness", en: "Ad Awareness" },
  "Brand Consideration": { es: "Consideración", en: "Consideration" },
  "Brand Purchase": { es: "Compra", en: "Purchase" },
  "Brand Satisfaction": { es: "Satisfacción", en: "Satisfaction" },
  "Brand Recommendation": { es: "Recomendación", en: "Recommendation" },
};

export const stageName = (stage: JourneyStage | string | null | undefined, lang: Lang) =>
  stage ? STAGE_NAMES[stage as JourneyStage]?.[lang] ?? String(stage) : "";

export const linkName = (from: JourneyStage | string, to: JourneyStage | string, lang: Lang) =>
  `${stageName(from, lang)} → ${stageName(to, lang)}`;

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
