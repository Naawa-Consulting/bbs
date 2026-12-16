// Etiquetas visibles de los valores demográficos estandarizados. El valor (Male, Female…) es el que
// guarda la base y el que viaja en filtros y URLs; aquí solo cambia lo que se muestra.

import { pick, type Lang } from "./i18n-shared";

const GENDER_LABELS: Record<string, { es: string; en: string }> = {
  male: { es: "Hombre", en: "Male" },
  female: { es: "Mujer", en: "Female" },
  "non-binary": { es: "No binario", en: "Non-binary" },
  "prefer not to say": { es: "Prefiere no decir", en: "Prefer not to say" },
  unknown: { es: "Sin dato", en: "Unknown" },
};

export function genderLabel(value: string, lang: Lang): string {
  const entry = GENDER_LABELS[value.trim().toLowerCase()];
  return entry ? pick(lang, entry.es, entry.en) : value;
}
