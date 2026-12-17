import "./globals.css";
import localFont from "next/font/local";
import { cookies } from "next/headers";
import { Suspense } from "react";
import AppShell from "../components/layout/AppShell";
import { LanguageProvider } from "../lib/i18n";
import { LANG_COOKIE, normalizeLang } from "../lib/i18n-shared";

// League Spartan: UI y cifras. Source Serif 4: descripciones, hallazgos y fuentes.
//
// Se sirven desde el proyecto (paquetes @fontsource-variable, versión variable con todos los pesos) y
// no con next/font/google: en Vercel, el cargador de Google Fonts de Next 14.2 fallaba al compilar
// («Cannot read properties of null (reading '1')») porque Google devolvía URLs de fuente sin extensión.
const sans = localFont({
  src: "../../node_modules/@fontsource-variable/league-spartan/files/league-spartan-latin-wght-normal.woff2",
  weight: "100 900",
  variable: "--font-league-spartan",
  display: "swap",
  fallback: ["Arial", "sans-serif"],
});

const serif = localFont({
  src: [
    {
      path: "../../node_modules/@fontsource-variable/source-serif-4/files/source-serif-4-latin-wght-normal.woff2",
      weight: "200 900",
      style: "normal",
    },
    {
      path: "../../node_modules/@fontsource-variable/source-serif-4/files/source-serif-4-latin-wght-italic.woff2",
      weight: "200 900",
      style: "italic",
    },
  ],
  variable: "--font-source-serif",
  display: "swap",
  fallback: ["Georgia", "serif"],
});

export const metadata = {
  title: "BBS | Brand Benchmark Suite",
  description: "Brand Benchmark Suite",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // El idioma se lee aquí (servidor) para que la página llegue ya traducida, sin parpadeo.
  const lang = normalizeLang((await cookies()).get(LANG_COOKIE)?.value);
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
