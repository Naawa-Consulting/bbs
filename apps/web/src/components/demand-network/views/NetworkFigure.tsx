"use client";

// Marco común de las vistas de Network (lienzo «Network-*»): etiqueta «GRÁFICA 1 · UNIDAD», título
// que nombra la vista, nota de lectura en serif, contenido y fuente al pie.

import type { ReactNode } from "react";

import type { Lang } from "../../../lib/i18n-shared";

import type { DNMetric } from "./types";

// Consideración y compra por touchpoint son condicionales: de quienes recuerdan la marca en ese
// touchpoint, qué % la considera o la compra (supabase/sql/038). No son % de la base total.
// Por idioma: `METRIC_UNIT[lang][metric]`.
export const METRIC_UNIT: Record<Lang, Record<DNMetric, string>> = {
  es: {
    recall: "recall, % de la base",
    consideration: "consideración, % de quienes la recuerdan ahí",
    purchase: "compra, % de quienes la recuerdan ahí",
  },
  en: {
    recall: "recall, % of base",
    consideration: "consideration, % of those who recall it there",
    purchase: "purchase, % of those who recall it there",
  },
};

export const METRIC_NOUN: Record<Lang, Record<DNMetric, string>> = {
  es: { recall: "recall", consideration: "consideración", purchase: "compra" },
  en: { recall: "recall", consideration: "consideration", purchase: "purchase" },
};

export const SEQ = ["#E6EDE8", "#BACEBF", "#8FAF98", "#5E7A69", "#455F51"];

export default function NetworkFigure({
  label,
  title,
  note,
  actions,
  legend,
  source,
  children,
}: {
  label: string;
  title: string;
  note?: ReactNode;
  actions?: ReactNode;
  legend?: ReactNode;
  source: string;
  children: ReactNode;
}) {
  return (
    <figure className="m-0 flex flex-col gap-2 border border-filete bg-white px-6 py-8 sm:px-10">
      <div className="flex flex-wrap items-start justify-between gap-6">
        <div className="flex min-w-0 flex-col gap-2">
          <span className="etiqueta text-[11px]">{label}</span>
          <h2 className="m-0 text-[28px] font-medium leading-tight tracking-[-0.01em]">{title}</h2>
        </div>
        {actions}
      </div>
      {note ? <p className="m-0 mb-3 max-w-[900px] font-serif text-sm text-gris">{note}</p> : null}
      {children}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-4 border-t border-filete pt-2.5">
        <p className="m-0 font-serif text-[13px] text-gris">{source}</p>
        {legend}
      </div>
    </figure>
  );
}

export function SequentialLegend({ from, to }: { from: string; to: string }) {
  return (
    <div className="flex items-center gap-0.5" aria-hidden="true">
      <span className="mr-1.5 text-xs text-gris">{from}</span>
      {SEQ.map((color) => (
        <span key={color} className="h-3 w-7" style={{ background: color }} />
      ))}
      <span className="ml-1.5 text-xs text-gris">{to}</span>
    </div>
  );
}

export function Segmented<T extends string | number>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (value: T) => void;
}) {
  return (
    <div className="flex items-center gap-2.5">
      <span className="etiqueta text-[11px]">{label}</span>
      <div role="group" aria-label={label} className="flex divide-x divide-filete border border-borde">
        {options.map((option) => (
          <button
            key={String(option.value)}
            type="button"
            aria-pressed={option.value === value}
            onClick={() => onChange(option.value)}
            className={`min-h-[44px] px-4 text-sm font-medium transition-colors ${
              option.value === value ? "bg-marca text-white" : "bg-white text-tinta hover:bg-niebla"
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}
