// Aviso de muestra chica (B-003). Decisión: avisar, nunca ocultar. Una cifra cuya base es menor a
// SMALL_BASE_N personas se muestra igual, con una marca y una nota que lo dice.
// Umbral elegido por el usuario el 2026-12-16: un solo nivel, n < 30.

import { localeOf, pick, type Lang } from "./i18n-shared";

export const SMALL_BASE_N = 30;

/** Marca que acompaña a la cifra (en tablas y gráficas). */
export const SMALL_BASE_MARK = "†";

/** true si hay base medida y es menor al umbral. Sin base (null/0) no se marca: no se sabe. */
export function isSmallBase(n: number | null | undefined): boolean {
  return typeof n === "number" && Number.isFinite(n) && n > 0 && n < SMALL_BASE_N;
}

export function formatBase(n: number, lang: Lang): string {
  return Math.round(n).toLocaleString(localeOf(lang));
}

/** Nota al pie para cualquier vista que marque cifras. */
export function smallBaseNote(lang: Lang): string {
  return pick(
    lang,
    `${SMALL_BASE_MARK} Base menor a ${SMALL_BASE_N} personas: la cifra se muestra, pero puede moverse mucho con pocas respuestas. Léela con cuidado.`,
    `${SMALL_BASE_MARK} Base under ${SMALL_BASE_N} people: the figure is shown, but a few answers can move it a lot. Read it with care.`
  );
}

/** Línea para un tooltip: «Base: 24 personas (menos de 30)». */
export function baseLine(n: number, lang: Lang): string {
  const value = formatBase(n, lang);
  return isSmallBase(n)
    ? pick(lang, `Base: ${value} personas (menos de ${SMALL_BASE_N}) ${SMALL_BASE_MARK}`, `Base: ${value} people (under ${SMALL_BASE_N}) ${SMALL_BASE_MARK}`)
    : pick(lang, `Base: ${value} personas`, `Base: ${value} people`);
}
