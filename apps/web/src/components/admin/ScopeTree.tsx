"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useLang } from "../../lib/i18n";
import {
  type ScopeNodeState,
  type ScopeSelection,
  type ScopeTree as Tree,
  categoryState,
  filterScopeTree,
  isEverythingSelected,
  sectorState,
  selectAllScopes,
  selectionCount,
  subsectorState,
  toggleScopeNode,
  EMPTY_SELECTION,
} from "../../lib/scope-tree";

// Árbol de alcances (B-020): Sector → Subsector → Categoría, con búsqueda y «Seleccionar todo».
// Marcar un nivel da todo lo que contiene; sus hijos se ven marcados y bloqueados («incluido»).

function Check({ state, onChange, label }: { state: ScopeNodeState; onChange: () => void; label: string }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = state === "partial";
  }, [state]);
  return (
    <input
      ref={ref}
      type="checkbox"
      aria-label={label}
      className="h-4 w-4 shrink-0 accent-[#455F51]"
      checked={state === "on" || state === "inherited"}
      disabled={state === "inherited"}
      onChange={onChange}
    />
  );
}

export default function ScopeTree({
  tree,
  value,
  onChange,
  disabled,
}: {
  tree: Tree;
  value: ScopeSelection;
  onChange: (next: ScopeSelection) => void;
  disabled?: boolean;
}) {
  const { t } = useLang();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<Set<string>>(new Set());
  const visible = useMemo(() => filterScopeTree(tree, query), [tree, query]);
  const searching = query.trim().length > 0;
  const all = isEverythingSelected(tree, value);
  const included = t("incluido", "included");

  const toggleOpen = (key: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  return (
    <fieldset disabled={disabled} className="space-y-3 disabled:opacity-60">
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t("Buscar sector, subsector o categoría", "Search sector, subsector or category")}
          className="h-10 min-w-[220px] flex-1 border border-borde bg-white px-3 text-sm outline-none focus-visible:border-marca"
        />
        <button
          type="button"
          onClick={() => onChange(all ? EMPTY_SELECTION : selectAllScopes(tree))}
          className="h-10 border border-borde bg-white px-3 text-sm font-medium text-marca hover:border-marca"
        >
          {all ? t("Quitar todo", "Clear all") : t("Seleccionar todo", "Select all")}
        </button>
        {!all && selectionCount(value) > 0 ? (
          <button
            type="button"
            onClick={() => onChange(EMPTY_SELECTION)}
            className="h-10 px-2 text-sm text-gris underline-offset-2 hover:underline"
          >
            {t("Quitar todo", "Clear all")}
          </button>
        ) : null}
      </div>
      <p className="m-0 text-xs text-gris">
        {t(
          "Marcar un sector o subsector da acceso a todo lo que contiene, también a estudios que se carguen después.",
          "Checking a sector or subsector grants everything inside it, including studies loaded later."
        )}
      </p>

      <ul className="m-0 max-h-[360px] list-none overflow-auto border border-filete p-2">
        {visible.map((sector) => {
          const full = tree.find((node) => node.name === sector.name) ?? sector;
          const sectorOpen = searching || open.has(sector.name);
          const sState = sectorState(value, full);
          return (
            <li key={sector.name} className="py-0.5">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => toggleOpen(sector.name)}
                  aria-expanded={sectorOpen}
                  aria-label={sectorOpen ? t("Contraer", "Collapse") : t("Expandir", "Expand")}
                  className="w-5 text-gris hover:text-tinta"
                >
                  {sectorOpen ? "▾" : "▸"}
                </button>
                <Check
                  state={sState}
                  label={sector.name}
                  onChange={() => onChange(toggleScopeNode(tree, value, "market_sector", sector.name, { sector: sector.name }))}
                />
                <span className="text-sm font-medium text-tinta">{sector.name}</span>
                {sState === "on" ? <span className="text-xs text-marca">{t("· todo el sector", "· whole sector")}</span> : null}
              </div>
              {sectorOpen ? (
                <ul className="m-0 list-none pl-7">
                  {sector.subsectors.map((sub) => {
                    const fullSub = full.subsectors.find((node) => node.name === sub.name) ?? sub;
                    const key = `${sector.name}/${sub.name}`;
                    const subOpen = searching || open.has(key);
                    const subState = subsectorState(value, full, fullSub);
                    return (
                      <li key={key} className="py-0.5">
                        <div className="flex items-center gap-2">
                          {sub.categories.length ? (
                            <button
                              type="button"
                              onClick={() => toggleOpen(key)}
                              aria-expanded={subOpen}
                              aria-label={subOpen ? t("Contraer", "Collapse") : t("Expandir", "Expand")}
                              className="w-5 text-gris hover:text-tinta"
                            >
                              {subOpen ? "▾" : "▸"}
                            </button>
                          ) : (
                            <span className="w-5" />
                          )}
                          <Check
                            state={subState}
                            label={sub.name}
                            onChange={() =>
                              onChange(
                                toggleScopeNode(tree, value, "market_subsector", sub.name, { sector: sector.name, subsector: sub.name })
                              )
                            }
                          />
                          <span className="text-sm text-tinta">{sub.name}</span>
                          {subState === "inherited" ? <span className="text-xs text-gris">· {included}</span> : null}
                        </div>
                        {subOpen ? (
                          <ul className="m-0 list-none pl-7">
                            {sub.categories.map((cat) => {
                              const cState = categoryState(value, full, fullSub, cat);
                              return (
                                <li key={`${key}/${cat}`} className="flex items-center gap-2 py-0.5 pl-5">
                                  <Check
                                    state={cState}
                                    label={cat}
                                    onChange={() =>
                                      onChange(
                                        toggleScopeNode(tree, value, "market_category", cat, {
                                          sector: sector.name,
                                          subsector: sub.name,
                                        })
                                      )
                                    }
                                  />
                                  <span className="text-xs text-tinta">{cat}</span>
                                  {cState === "inherited" ? <span className="text-xs text-gris">· {included}</span> : null}
                                </li>
                              );
                            })}
                          </ul>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              ) : null}
            </li>
          );
        })}
        {!visible.length ? (
          <li className="p-2 text-sm text-gris">
            {tree.length ? t("Sin coincidencias.", "No matches.") : t("No hay taxonomía disponible.", "No taxonomy available.")}
          </li>
        ) : null}
      </ul>
    </fieldset>
  );
}
