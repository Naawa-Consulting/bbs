// Parte del idioma que sirve en servidor y en cliente (sin "use client"): el layout la usa para leer la
// cookie. El proveedor y el hook viven en ./i18n.tsx, que reexporta todo esto.

export type Lang = "es" | "en";
export const LANG_COOKIE = "bbs_lang";
// Inglés por defecto (decisión del usuario, 2026-12-02): sin cookie o con un valor desconocido, la
// plataforma abre en inglés. Quien elija español en el selector lo conserva por la cookie.
export const DEFAULT_LANG: Lang = "en";

export function normalizeLang(value: unknown): Lang {
  return value === "es" ? "es" : value === "en" ? "en" : DEFAULT_LANG;
}

/** Elige el texto del idioma dado. Para código que no es un componente. */
export function pick<T = string>(lang: Lang, es: T, en: T): T {
  return lang === "en" ? en : es;
}

/** Locale para números y fechas: es-MX o en-US. */
export function localeOf(lang: Lang) {
  return lang === "en" ? "en-US" : "es-MX";
}
