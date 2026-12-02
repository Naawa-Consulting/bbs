"use client";

// Pie de página del rediseño naawa: el logo de naawa solo aparece aquí, como respaldo
// («un producto naawa»), nunca junto al de BBS en el header (lámina «Logo BBS» del lienzo).
//
// «Datos actualizados» sale de NEXT_PUBLIC_BBS_DATA_UPDATED_AT (fecha ISO, p. ej. 2026-09-02) para no
// fijar en código una fecha que se vuelve falsa con cada carga de datos. Sin la variable, no se muestra.

import { useLang } from "../../lib/i18n";

const formatDataDate = (raw: string | undefined, locale: string) => {
  if (!raw) return null;
  const match = raw.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(date);
};

export default function SiteFooter() {
  const { t, locale } = useLang();
  const updated = formatDataDate(process.env.NEXT_PUBLIC_BBS_DATA_UPDATED_AT, locale);
  return (
    <footer className="border-t border-filete bg-humo">
      <div className="mx-auto flex w-full max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-5 sm:px-6 lg:px-8">
        <div className="flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element -- SVG estático de marca, sin optimización */}
          <img src="/brand/naawa-logo.svg" alt="naawa" width={73} height={24} className="block h-6 w-auto" />
          <span className="text-[13px] text-gris">Brand Benchmark Suite · {t("un producto naawa", "a naawa product")}</span>
        </div>
        {updated ? <span className="text-[13px] text-gris">{t("Datos actualizados", "Data updated")}: {updated}</span> : null}
      </div>
    </footer>
  );
}
