// Tipos de medio de la vista Red (rediseño naawa): los 63 touchpoints se agrupan en 6 familias.
// La clasificación es por nombre del touchpoint; lo que no encaja cae en «Otros» para que nunca se
// pierda un nodo. Si aparece un touchpoint nuevo, basta con agregarlo a la regla que corresponda.

import type { Lang } from "../../lib/i18n-shared";

export const MEDIA_TYPES = [
  "Medios masivos",
  "Social y digital pagado",
  "Social orgánico",
  "Búsqueda y web",
  "Comercio",
  "Personas y eventos",
] as const;

export type MediaType = (typeof MEDIA_TYPES)[number] | "Otros";

const norm = (value: string) =>
  value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim();

const MASIVOS = new Set([
  "tv",
  "open tv",
  "paid tv",
  "radio",
  "print",
  "magazines",
  "newspaper",
  "ooh",
  "transporte",
  "cine",
  "brochures",
  "mailing",
]);

const BUSQUEDA_WEB = new Set([
  "search",
  "internet",
  "pagina web",
  "web sites",
  "online newspaper",
  "online magazine",
  "mobile app",
  "streaming",
  "podcast",
]);

const SOCIAL_ORGANICO = new Set(["influencer", "whatsapp", "blogs", "opiniones en blogs"]);

const COMERCIO = new Set([
  "store",
  "farmacia",
  "agencias",
  "delivery app",
  "hospitales o clinicas",
  "consultorio medico",
]);

export function mediaTypeOf(label: string): MediaType {
  const n = norm(label);
  if (MASIVOS.has(n)) return "Medios masivos";
  if (n.endsWith(" ads")) return "Social y digital pagado";
  if (n.endsWith(" organic") || SOCIAL_ORGANICO.has(n)) return "Social orgánico";
  if (BUSQUEDA_WEB.has(n)) return "Búsqueda y web";
  if (n.startsWith("marketplace") || COMERCIO.has(n)) return "Comercio";
  if (n.startsWith("recomendacion") || n.includes("sponsorship") || n.includes("eventos")) return "Personas y eventos";
  return "Otros";
}

export const MEDIA_TYPE_ORDER: MediaType[] = [...MEDIA_TYPES, "Otros"];

const MEDIA_TYPE_EN: Record<MediaType, string> = {
  "Medios masivos": "Mass media",
  "Social y digital pagado": "Paid social & digital",
  "Social orgánico": "Organic social",
  "Búsqueda y web": "Search & web",
  Comercio: "Commerce",
  "Personas y eventos": "People & events",
  Otros: "Other",
};

/** Nombre visible del tipo de medio. La clave interna (en español) no cambia: otras partes la comparan. */
export function mediaTypeLabel(type: MediaType, lang: Lang): string {
  return lang === "en" ? MEDIA_TYPE_EN[type] : type;
}
