"use client";

// Selector de foco / comparación de Journey (sustituye al FocusBar del panel avanzado).
// Mismo lenguaje que los campos de la Scope Bar: etiqueta en versalitas sobre el valor, filete de 1 px.
// Elegir aquí NO cambia el alcance: solo decide qué entidad se lee y contra qué se compara.

import { useMemo, useState } from "react";
import * as Popover from "@radix-ui/react-popover";

import { useLang } from "../../../lib/i18n";

export type FocusPickerOption = {
  key: string;
  name: string;
  group: string;
  rank?: number;
  /** Texto a la derecha (Journey Index). */
  detail?: string;
  duplicate?: boolean;
};

type FocusPickerProps = {
  label: string;
  value: string | null;
  options: FocusPickerOption[];
  onChange: (key: string) => void;
  onReset?: () => void;
  emptyLabel?: string;
  /** El selector de foco va en Verde Marca; el de comparación, en blanco. */
  emphasis?: boolean;
};

const SEARCH_THRESHOLD = 10;

export default function FocusPicker({
  label,
  value,
  options,
  onChange,
  onReset,
  emptyLabel = "—",
  emphasis = false,
}: FocusPickerProps) {
  const { t } = useLang();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const selected = options.find((option) => option.key === value) ?? null;

  const groups = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const map = new Map<string, FocusPickerOption[]>();
    for (const option of options) {
      if (needle && !option.name.toLowerCase().includes(needle)) continue;
      const list = map.get(option.group) ?? [];
      list.push(option);
      map.set(option.group, list);
    }
    return Array.from(map.entries());
  }, [options, query]);

  const pick = (key: string) => {
    onChange(key);
    setOpen(false);
    setQuery("");
  };

  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setQuery("");
      }}
    >
      <Popover.Trigger asChild>
        <button
          type="button"
          aria-label={`${label}: ${selected?.name ?? emptyLabel}`}
          className={`flex min-w-[150px] max-w-[240px] flex-col gap-0.5 px-3 py-1.5 text-left transition-colors ${
            emphasis
              ? "border border-marca bg-marca text-white hover:bg-tinta"
              : "border border-borde bg-white text-tinta hover:border-gris"
          }`}
        >
          <span
            className={`text-[10px] font-medium uppercase tracking-etiqueta ${emphasis ? "text-liquen-claro" : "text-gris"}`}
          >
            {label}
          </span>
          <span className={`flex items-center justify-between gap-3 text-sm ${emphasis ? "font-semibold" : "font-medium"}`}>
            <span className="truncate">{selected?.name ?? emptyLabel}</span>
            <span aria-hidden="true" className={`text-xs ${emphasis ? "text-liquen-claro" : "text-gris"}`}>
              ▾
            </span>
          </span>
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="bottom"
          align="end"
          sideOffset={6}
          avoidCollisions
          collisionPadding={8}
          className="z-[80] w-[300px] max-w-[92vw] border border-borde bg-white text-sm text-tinta focus:outline-none"
        >
          <div className="flex items-center justify-between gap-3 border-b border-filete px-3 py-2.5">
            <span className="text-[10px] font-medium uppercase tracking-etiqueta text-gris">{label}</span>
            {onReset ? (
              <button
                type="button"
                className="text-xs font-medium text-marca underline decoration-liquen underline-offset-4 hover:text-tinta"
                onClick={() => {
                  onReset();
                  setOpen(false);
                }}
              >
                {t("Usar el predeterminado", "Use the default")}
              </button>
            ) : null}
          </div>
          {options.length > SEARCH_THRESHOLD ? (
            <div className="border-b border-filete p-2">
              <input
                type="text"
                value={query}
                autoFocus
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t("Buscar", "Search")}
                aria-label={t(`Buscar ${label.toLowerCase()}`, `Search ${label.toLowerCase()}`)}
                className="w-full border border-borde px-3 py-2 placeholder:text-gris focus:border-marca focus:outline-none"
              />
            </div>
          ) : null}
          <div className="max-h-[320px] overflow-auto py-1">
            {groups.map(([group, items]) => (
              <div key={group} className="py-1">
                <p className="px-3 pb-1 pt-2 text-[10px] font-medium uppercase tracking-etiqueta text-gris">{group}</p>
                {items.map((option) => {
                  const isSelected = option.key === value;
                  return (
                    <button
                      key={option.key}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => pick(option.key)}
                      className={`flex w-full items-baseline gap-2.5 px-3 py-1.5 text-left transition-colors ${
                        isSelected ? "bg-niebla font-semibold" : "hover:bg-humo"
                      }`}
                    >
                      <span className="w-5 shrink-0 font-semibold text-xs tabular-nums text-marca">
                        {option.rank ? String(option.rank).padStart(2, "0") : ""}
                      </span>
                      <span className="min-w-0 flex-1 truncate">
                        {option.name}
                        {option.duplicate ? <span className="ml-1 text-xs text-gris">(#{option.rank})</span> : null}
                      </span>
                      {option.detail ? (
                        <span className="shrink-0 text-xs tabular-nums text-gris" title="Journey Index">
                          {option.detail}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            ))}
            {!groups.length ? <p className="px-3 py-3 font-serif text-gris">{t("Nada coincide con la búsqueda.", "Nothing matches your search.")}</p> : null}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
