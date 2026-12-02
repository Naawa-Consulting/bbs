"use client";

// Idioma de la interfaz (es / en).
//
// Diseño: cada texto se escribe en su sitio con sus dos versiones, `t("Texto", "Text")`, en lugar de un
// diccionario de claves. Así el texto queda junto al código que lo usa y no hay claves huérfanas.
// El idioma vive en la cookie `bbs_lang`: el layout (servidor) la lee para renderizar ya en el idioma
// correcto, sin parpadeo, y el selector del header la actualiza.
//
// Para código fuera de componentes (constructores de hallazgos, exportaciones), recibir `lang` como
// argumento y usar `pick(lang, es, en)`.
//
// Lo que NO se traduce: nombres que vienen de los datos (sectores, marcas, touchpoints) y las
// respuestas del Agente, que ya contestan en el idioma de cada pregunta (ver app/api/agent/AGENTE.md).

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

import { DEFAULT_LANG, LANG_COOKIE, localeOf, type Lang } from "./i18n-shared";

export * from "./i18n-shared";

type LangContextValue = { lang: Lang; setLang: (lang: Lang) => void };
const LangContext = createContext<LangContextValue>({ lang: DEFAULT_LANG, setLang: () => undefined });

export function LanguageProvider({ initialLang, children }: { initialLang: Lang; children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(initialLang);
  const setLang = useCallback((next: Lang) => {
    setLangState(next);
    try {
      document.cookie = `${LANG_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
      document.documentElement.lang = next;
    } catch {
      // Sin cookies el cambio sigue funcionando en esta pestaña.
    }
  }, []);
  const value = useMemo(() => ({ lang, setLang }), [lang, setLang]);
  return <LangContext.Provider value={value}>{children}</LangContext.Provider>;
}

/**
 * `const { t, lang, locale } = useLang();` y luego `t("Cargando…", "Loading…")`.
 * `locale` sirve para `toLocaleString(locale)` y `toLocaleDateString(locale, …)`.
 */
export function useLang() {
  const { lang, setLang } = useContext(LangContext);
  const t = useCallback((es: string, en: string) => (lang === "en" ? en : es), [lang]);
  return { lang, setLang, t, locale: localeOf(lang) };
}
