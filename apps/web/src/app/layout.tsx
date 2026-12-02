import "./globals.css";
import { League_Spartan, Source_Serif_4 } from "next/font/google";
import { cookies } from "next/headers";
import { Suspense } from "react";
import AppShell from "../components/layout/AppShell";
import { LanguageProvider } from "../lib/i18n";
import { LANG_COOKIE, normalizeLang } from "../lib/i18n-shared";

// League Spartan: UI y cifras. Source Serif 4: descripciones, hallazgos y fuentes.
const sans = League_Spartan({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-league-spartan",
  display: "swap",
});

const serif = Source_Serif_4({
  subsets: ["latin"],
  weight: ["300", "400", "600"],
  style: ["normal", "italic"],
  variable: "--font-source-serif",
  display: "swap",
});

export const metadata = {
  title: "BBS | Brand Benchmark Suite",
  description: "Brand Benchmark Suite",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  // El idioma se lee aquí (servidor) para que la página llegue ya traducida, sin parpadeo.
  const lang = normalizeLang(cookies().get(LANG_COOKIE)?.value);
  return (
    <html lang={lang} className={`${sans.variable} ${serif.variable}`}>
      <body className="min-h-screen bg-papel font-sans text-tinta">
        <LanguageProvider initialLang={lang}>
          <Suspense fallback={<div className="min-h-screen bg-app" />}>
            <AppShell>{children}</AppShell>
          </Suspense>
        </LanguageProvider>
      </body>
    </html>
  );
}
