// Parte del idioma que sirve en servidor y en cliente (sin "use client"): el layout la usa para leer la
// cookie. El proveedor y el hook viven en ./i18n.tsx, que reexporta todo esto.

export type Lang = "es" | "en";
export const LANG_COOKIE = "bbs_lang";
export const DEFAULT_LANG: Lang = "es";

export function normalizeLang(value: unknown): Lang {
  return value === "en" ? "en" : "es";
}

/** Elige el texto del idioma dado. Para código que no es un componente. */
export function pick<T = string>(lang: Lang, es: T, en: T): T {
  return lang === "en" ? en : es;
}

/** Locale para números y fechas: es-MX o en-US. */
export function localeOf(lang: Lang) {
  return lang === "en" ? "en-US" : "es-MX";
}
