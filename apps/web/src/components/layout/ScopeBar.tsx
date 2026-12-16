"use client";

import { useEffect, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import * as Popover from "@radix-ui/react-popover";
import { useScope } from "./ScopeProvider";
import { useLang, pick, type Lang } from "../../lib/i18n";
import { genderLabel } from "../../lib/demographic-labels";

type PanelKey = "brands" | "gender" | "nse" | "age" | "years";

function summaryLabel(values: string[], fallback: string, lang: Lang, labelOf?: (value: string) => string) {
  if (!values.length) return fallback;
  if (values.length === 1) return labelOf ? labelOf(values[0]) : values[0];
  return pick(lang, `${values.length} seleccionados`, `${values.length} selected`);
}

function extractYear(value: string | null | undefined): string | null {
  if (!value) return null;
  const match = String(value).match(/(19|20)\d{2}/);
  return match ? match[0] : null;
}

function yearsLabel(selected: string[], available: string[], lang: Lang) {
  const span = (list: string[]) => (list.length === 1 ? list[0] : `${list[0]}–${list[list.length - 1]}`);
  if (!selected.length) return available.length ? span(available) : pick(lang, "Todos", "All");
  const sorted = [...selected].sort((a, b) => Number(a) - Number(b));
  const consecutive = sorted.every((year, index) => index === 0 || Number(year) === Number(sorted[index - 1]) + 1);
  return consecutive ? span(sorted) : pick(lang, `${sorted.length} años`, `${sorted.length} years`);
}

function ageLabel(min: number | null, max: number | null, lang: Lang) {
  if (min != null && max != null) return `${min}–${max}`;
  if (min != null) return `${min}+`;
  if (max != null) return pick(lang, `Hasta ${max}`, `Up to ${max}`);
  return pick(lang, "Todas", "All");
}

// Campo de la Scope Bar (lámina Sistema): etiqueta en versalitas sobre el valor, filete de 1 px, sin radio.
const FIELD_CLASS =
  "flex min-w-[150px] flex-col gap-0.5 border border-borde bg-white px-3 py-1.5 text-left transition-colors hover:border-gris";
const FIELD_DISABLED_CLASS = "cursor-not-allowed bg-humo hover:border-borde";
const PANEL_CLASS = "z-[80] border border-borde bg-white p-3 text-sm text-tinta focus:outline-none";
const CHECK_ROW_CLASS = "flex cursor-pointer items-center gap-2 px-2 py-1.5 hover:bg-niebla";
const LINK_BUTTON_CLASS = "font-medium text-marca underline decoration-liquen underline-offset-4 hover:text-tinta";
const CLEAR_BUTTON_CLASS = "text-gris hover:text-tinta";

function FieldValue({ children, muted }: { children: React.ReactNode; muted?: boolean }) {
  return (
    <span className={`flex items-center justify-between gap-3 text-sm font-medium ${muted ? "text-gris" : "text-tinta"}`}>
      <span className="truncate">{children}</span>
      <span aria-hidden="true" className="text-xs text-gris">
        ▾
      </span>
    </span>
  );
}

function SelectField({
  label,
  value,
  allLabel,
  options,
  isEnabled,
  onChange,
  disabled,
  disabledHint,
}: {
  label: string;
  value: string | null;
  allLabel: string;
  options: string[];
  isEnabled: (option: string) => boolean;
  onChange: (next: string | null) => void;
  disabled?: boolean;
  disabledHint?: string;
}) {
  // El <select> nativo va encima, transparente: conserva teclado y lector de pantalla con la piel del sistema.
  return (
    <label
      className={`${FIELD_CLASS} relative focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-marca ${
        disabled ? FIELD_DISABLED_CLASS : "cursor-pointer"
      }`}
      title={disabled ? disabledHint : undefined}
    >
      <span className="etiqueta-campo">{label}</span>
      <FieldValue muted={disabled || !value}>{value || allLabel}</FieldValue>
      <select
        className="absolute inset-0 h-full w-full cursor-pointer appearance-none opacity-0 focus:outline-none disabled:cursor-not-allowed"
        value={value || ""}
        onChange={(event) => onChange(event.target.value || null)}
        disabled={disabled}
        aria-label={label}
      >
        <option value="">{allLabel}</option>
        {options.map((option) => (
          <option key={option} value={option} disabled={!isEnabled(option)}>
            {option}
          </option>
        ))}
      </select>
    </label>
  );
}

function PopoverField({
  label,
  value,
  muted,
  open,
  onOpenChange,
  disabled,
  disabledHint,
  panelClassName,
  children,
}: {
  label: string;
  value: string;
  muted?: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  disabled?: boolean;
  disabledHint?: string;
  panelClassName: string;
  children: React.ReactNode;
}) {
  return (
    <Popover.Root open={open} onOpenChange={onOpenChange}>
      <Popover.Trigger asChild>
        <button
          type="button"
          className={`${FIELD_CLASS} ${disabled ? FIELD_DISABLED_CLASS : ""}`}
          disabled={disabled}
          title={disabled ? disabledHint : undefined}
          aria-label={`${label}: ${value}`}
        >
          <span className="etiqueta-campo">{label}</span>
          <FieldValue muted={muted || disabled}>{value}</FieldValue>
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        {/* Portal + Popper keeps the dropdown anchored under the trigger across scroll/stacking contexts. */}
        <Popover.Content
          side="bottom"
          align="start"
          sideOffset={6}
          avoidCollisions
          collisionPadding={8}
          className={`${PANEL_CLASS} ${panelClassName}`}
        >
          {children}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

function PanelHeader({ title, actions }: { title: string; actions?: React.ReactNode }) {
  return (
    <div className="mb-2 flex items-center justify-between gap-3 border-b border-filete pb-2">
      <p className="etiqueta">{title}</p>
      {actions ? <div className="flex gap-3 text-xs">{actions}</div> : null}
    </div>
  );
}

function CheckList({
  values,
  selected,
  onToggle,
  labelOf,
}: {
  values: string[];
  selected: string[];
  onToggle: (value: string) => void;
  labelOf?: (value: string) => string;
}) {
  return (
    <div className="max-h-[320px] overflow-auto pr-1">
      {values.map((value) => (
        <label key={value} className={CHECK_ROW_CLASS}>
          <input
            type="checkbox"
            className="accent-marca"
            checked={selected.includes(value)}
            onChange={() => onToggle(value)}
          />
          <span className="tabular-nums">{labelOf ? labelOf(value) : value}</span>
        </label>
      ))}
    </div>
  );
}

export default function ScopeBar() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { t, lang } = useLang();
  const { scope, setScope, resetScope, studies, taxonomyItems, demographics, dateOptions, optionsLoading, brands } =
    useScope();

  const advancedOpen = searchParams.get("scope_advanced") === "1";
  const [openPanel, setOpenPanel] = useState<PanelKey | null>(null);
  const [brandSearch, setBrandSearch] = useState("");
  const [brandsPrunedHint, setBrandsPrunedHint] = useState(false);

  const isAgentPage = pathname?.startsWith("/agent");
  const sharedBrandsMode = searchParams.get("brands_mode");
  const legacyJourneyBrandsEnabled = searchParams.get("journey_brands") === "1";
  const legacyNetworkBrandsEnabled = searchParams.get("network_brands") === "enable";
  const isJourneyBrandsEnabled =
    pathname !== "/journey" ||
    sharedBrandsMode === "enable" ||
    (sharedBrandsMode !== "disable" && legacyJourneyBrandsEnabled);
  const isNetworkBrandsEnabled =
    pathname !== "/demand-network" ||
    sharedBrandsMode === "enable" ||
    (sharedBrandsMode !== "disable" && legacyNetworkBrandsEnabled);
  const isTrackingBrandsEnabled = pathname !== "/tracking" || Boolean(scope.category);
  const areBrandsEnabled = isJourneyBrandsEnabled && isNetworkBrandsEnabled && isTrackingBrandsEnabled;

  const setAdvancedOpen = (nextOpen: boolean) => {
    const params = new URLSearchParams(searchParams.toString());
    if (nextOpen) {
      params.set("scope_advanced", "1");
    } else {
      params.delete("scope_advanced");
    }
    router.replace(`${pathname}${params.toString() ? `?${params.toString()}` : ""}`, { scroll: false });
  };

  // Solo un panel abierto a la vez; abrir uno cierra el bloque avanzado.
  const panelProps = (key: PanelKey) => ({
    open: openPanel === key,
    onOpenChange: (nextOpen: boolean) => {
      setOpenPanel(nextOpen ? key : null);
      if (nextOpen && advancedOpen) setAdvancedOpen(false);
    },
  });

  const scopedStudies = useMemo(
    () =>
      scope.studyIds.length
        ? studies.filter((study) => scope.studyIds.includes(study.study_id))
        : studies,
    [scope.studyIds, studies]
  );

  const sectorOptions = useMemo(
    () => Array.from(new Set(taxonomyItems.map((item) => item.sector))).sort(),
    [taxonomyItems]
  );

  const subsectorOptions = useMemo(() => {
    if (!scope.sector) return [];
    return Array.from(
      new Set(taxonomyItems.filter((item) => item.sector === scope.sector).map((item) => item.subsector))
    ).sort();
  }, [scope.sector, taxonomyItems]);

  const categoryOptions = useMemo(() => {
    if (!scope.sector || !scope.subsector) return [];
    return Array.from(
      new Set(
        taxonomyItems
          .filter((item) => item.sector === scope.sector)
          .filter((item) => item.subsector === scope.subsector)
          .map((item) => item.category)
      )
    ).sort();
  }, [scope.sector, scope.subsector, taxonomyItems]);

  const enabledSectors = useMemo(
    () =>
      new Set(
        scopedStudies
          .map((study) =>
            typeof study.market_sector === "string" ? study.market_sector.trim() : ""
          )
          .filter(Boolean)
      ),
    [scopedStudies]
  );

  const enabledSubsectors = useMemo(() => {
    if (!scope.sector) return new Set<string>();
    return new Set(
      scopedStudies
        .filter((study) => study.market_sector === scope.sector)
        .map((study) =>
          typeof study.market_subsector === "string" ? study.market_subsector.trim() : ""
        )
        .filter(Boolean)
    );
  }, [scope.sector, scopedStudies]);

  const enabledCategories = useMemo(() => {
    if (!scope.sector || !scope.subsector) return new Set<string>();
    return new Set(
      scopedStudies
        .filter((study) =>
          study.market_sector === scope.sector && study.market_subsector === scope.subsector
        )
        .map((study) =>
          typeof study.market_category === "string" ? study.market_category.trim() : ""
        )
        .filter(Boolean)
    );
  }, [scope.sector, scope.subsector, scopedStudies]);

  const filteredBrands = useMemo(() => {
    const needle = brandSearch.trim().toLowerCase();
    if (!needle) return brands;
    return brands.filter((brand) => brand.toLowerCase().includes(needle));
  }, [brandSearch, brands]);

  const years = useMemo(() => {
    const set = new Set<string>();
    for (const value of dateOptions.quarters) {
      const year = extractYear(value);
      if (year) set.add(year);
    }
    return Array.from(set).sort((a, b) => Number(a) - Number(b));
  }, [dateOptions.quarters]);

  const toggleYearValue = (year: string) => {
    const next = scope.years.includes(year) ? scope.years.filter((item) => item !== year) : [...scope.years, year];
    setScope({ years: next.sort((a, b) => Number(a) - Number(b)) });
  };

  useEffect(() => {
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setAdvancedOpen(false);
        setOpenPanel(null);
      }
    };
    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, []);

  const toggleListValue = (key: "brands" | "gender" | "nse" | "state", value: string) => {
    const current = scope[key];
    const next = current.includes(value) ? current.filter((item) => item !== value) : [...current, value];
    setScope({ [key]: next } as Partial<typeof scope>);
  };

  useEffect(() => {
    if (scope.state.length === 0) return;
    setScope({ state: [] });
  }, [scope.state, setScope]);

  useEffect(() => {
    if (!scope.brands.length) return;
    const availableSet = new Set(brands);
    const valid = scope.brands.filter((brand) => availableSet.has(brand));
    if (valid.length === scope.brands.length) return;
    setScope({ brands: valid });
    setBrandsPrunedHint(true);
    const timer = window.setTimeout(() => setBrandsPrunedHint(false), 3200);
    return () => window.clearTimeout(timer);
  }, [brands, scope.brands, setScope]);

  useEffect(() => {
    if (pathname !== "/tracking") return;
    if (scope.category || !scope.brands.length) return;
    setScope({ brands: [] });
  }, [pathname, scope.brands, scope.category, setScope]);

  useEffect(() => {
    if (scope.sector && enabledSectors.size > 0 && !enabledSectors.has(scope.sector)) {
      setScope({ sector: null, subsector: null, category: null, brands: [] });
      return;
    }
    if (scope.subsector && enabledSubsectors.size > 0 && !enabledSubsectors.has(scope.subsector)) {
      setScope({ subsector: null, category: null, brands: [] });
      return;
    }
    if (scope.category && enabledCategories.size > 0 && !enabledCategories.has(scope.category)) {
      setScope({ category: null, brands: [] });
    }
  }, [
    enabledCategories,
    enabledSectors,
    enabledSubsectors,
    scope.category,
    scope.sector,
    scope.subsector,
    setScope,
  ]);

  if (isAgentPage) {
    return null;
  }

  const allFeminine = t("Todas", "All");
  const allMasculine = t("Todos", "All");
  const brandsValue =
    scope.brands.length === 0 || scope.brands.length === brands.length
      ? allFeminine
      : summaryLabel(scope.brands, allFeminine, lang);
  const clearLabel = t("Limpiar", "Clear");

  return (
    <section aria-label={t("Alcance", "Scope")} className="sticky top-16 z-30 border-b border-filete bg-white">
      <div className="mx-auto w-full max-w-[1440px] px-4 py-3 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-center gap-2">
          <SelectField
            label="Sector"
            value={scope.sector}
            allLabel={allMasculine}
            options={sectorOptions}
            isEnabled={(value) => enabledSectors.size === 0 || enabledSectors.has(value)}
            onChange={(next) => setScope({ sector: next })}
          />
          <SelectField
            label="Subsector"
            value={scope.subsector}
            allLabel={allMasculine}
            options={subsectorOptions}
            isEnabled={(value) => enabledSubsectors.size === 0 || enabledSubsectors.has(value)}
            onChange={(next) => setScope({ subsector: next })}
            disabled={!scope.sector}
            disabledHint={t("Elige primero un sector", "Choose a sector first")}
          />
          <SelectField
            label={t("Categoría", "Category")}
            value={scope.category}
            allLabel={allFeminine}
            options={categoryOptions}
            isEnabled={(value) => enabledCategories.size === 0 || enabledCategories.has(value)}
            onChange={(next) => setScope({ category: next })}
            disabled={!scope.subsector}
            disabledHint={t("Elige primero un subsector", "Choose a subsector first")}
          />

          {areBrandsEnabled && (
            <PopoverField
              label={t("Marcas", "Brands")}
              value={brandsValue}
              muted={brandsValue === allFeminine}
              {...panelProps("brands")}
              disabled={!scope.category || !brands.length}
              disabledHint={
                !scope.category
                  ? t("Elige primero una categoría", "Choose a category first")
                  : t("Sin marcas en el alcance", "No brands in scope")
              }
              panelClassName="w-[var(--radix-popover-trigger-width)] min-w-[280px] max-w-[420px]"
            >
              <PanelHeader
                title={t("Marcas", "Brands")}
                actions={
                  <>
                    <button type="button" className={LINK_BUTTON_CLASS} onClick={() => setScope({ brands: filteredBrands })}>
                      {t("Seleccionar todas", "Select all")}
                    </button>
                    <button type="button" className={CLEAR_BUTTON_CLASS} onClick={() => setScope({ brands: [] })}>
                      {clearLabel}
                    </button>
                  </>
                }
              />
              <input
                type="text"
                value={brandSearch}
                onChange={(event) => setBrandSearch(event.target.value)}
                placeholder={t("Buscar marca", "Search brand")}
                aria-label={t("Buscar marca", "Search brand")}
                className="mb-2 w-full border border-borde bg-white px-3 py-2 text-sm placeholder:text-gris focus:border-marca focus:outline-none"
              />
              <CheckList
                values={filteredBrands}
                selected={scope.brands}
                onToggle={(value) => toggleListValue("brands", value)}
              />
              {!filteredBrands.length && <p className="px-2 py-3 text-gris">{t("Ninguna marca coincide con la búsqueda.", "No brands match your search.")}</p>}
            </PopoverField>
          )}

          <span className="mx-1.5 hidden h-8 w-px bg-filete sm:block" aria-hidden="true" />

          <PopoverField
            label={t("Género", "Gender")}
            value={summaryLabel(scope.gender, allMasculine, lang, (value) => genderLabel(value, lang))}
            muted={!scope.gender.length}
            {...panelProps("gender")}
            panelClassName="w-[240px]"
          >
            <PanelHeader
              title={t("Género", "Gender")}
              actions={
                <button type="button" className={CLEAR_BUTTON_CLASS} onClick={() => setScope({ gender: [] })}>
                  {clearLabel}
                </button>
              }
            />
            <CheckList
              values={demographics.gender}
              selected={scope.gender}
              onToggle={(value) => toggleListValue("gender", value)}
              labelOf={(value) => genderLabel(value, lang)}
            />
          </PopoverField>

          <PopoverField
            label="NSE"
            value={summaryLabel(scope.nse, allMasculine, lang)}
            muted={!scope.nse.length}
            {...panelProps("nse")}
            panelClassName="w-[240px]"
          >
            <PanelHeader
              title="NSE"
              actions={
                <button type="button" className={CLEAR_BUTTON_CLASS} onClick={() => setScope({ nse: [] })}>
                  {clearLabel}
                </button>
              }
            />
            <CheckList
              values={demographics.nse}
              selected={scope.nse}
              onToggle={(value) => toggleListValue("nse", value)}
            />
          </PopoverField>

          <PopoverField
            label={t("Edad", "Age")}
            value={ageLabel(scope.ageMin, scope.ageMax, lang)}
            muted={scope.ageMin == null && scope.ageMax == null}
            {...panelProps("age")}
            panelClassName="w-[260px]"
          >
            <PanelHeader
              title={t("Rango de edad", "Age range")}
              actions={
                <button
                  type="button"
                  className={CLEAR_BUTTON_CLASS}
                  onClick={() => setScope({ ageMin: null, ageMax: null })}
                >
                  {clearLabel}
                </button>
              }
            />
            <div className="flex gap-2">
              <label className="flex flex-1 flex-col gap-1">
                <span className="etiqueta">{t("Desde", "From")}</span>
                <input
                  type="number"
                  className="w-full border border-borde px-3 py-2 focus:border-marca focus:outline-none"
                  placeholder={demographics.age.min != null ? `${demographics.age.min}` : t("Mín.", "Min.")}
                  value={scope.ageMin ?? ""}
                  onChange={(event) => setScope({ ageMin: event.target.value ? Number(event.target.value) : null })}
                />
              </label>
              <label className="flex flex-1 flex-col gap-1">
                <span className="etiqueta">{t("Hasta", "To")}</span>
                <input
                  type="number"
                  className="w-full border border-borde px-3 py-2 focus:border-marca focus:outline-none"
                  placeholder={demographics.age.max != null ? `${demographics.age.max}` : t("Máx.", "Max.")}
                  value={scope.ageMax ?? ""}
                  onChange={(event) => setScope({ ageMax: event.target.value ? Number(event.target.value) : null })}
                />
              </label>
            </div>
          </PopoverField>

          <PopoverField
            label={t("Años", "Years")}
            value={yearsLabel(scope.years, years, lang)}
            muted={!scope.years.length}
            {...panelProps("years")}
            panelClassName="w-[240px]"
          >
            <PanelHeader
              title={t("Años", "Years")}
              actions={
                <button type="button" className={CLEAR_BUTTON_CLASS} onClick={() => setScope({ years: [] })}>
                  {clearLabel}
                </button>
              }
            />
            <CheckList values={years} selected={scope.years} onToggle={toggleYearValue} />
          </PopoverField>

          <div className="ml-auto flex items-center gap-1">
            <button type="button" className={`h-11 px-4 text-sm ${LINK_BUTTON_CLASS}`} onClick={resetScope}>
              {t("Restablecer", "Reset")}
            </button>
            <button
              type="button"
              className="h-11 border border-borde bg-white px-4 text-sm font-medium text-marca transition-colors hover:border-marca"
              onClick={() => setAdvancedOpen(!advancedOpen)}
              aria-expanded={advancedOpen}
              aria-controls="scope-advanced-submenu"
            >
              {t("Avanzado", "Advanced")} <span aria-hidden="true">{advancedOpen ? "▴" : "▾"}</span>
            </button>
          </div>
        </div>

        {optionsLoading && <p className="mt-2 font-serif text-xs text-gris">{t("Cargando opciones de alcance…", "Loading scope options…")}</p>}
        {brandsPrunedHint && (
          <p className="mt-2 font-serif text-xs text-gris">
            {t("Se quitaron marcas que ya no están en el alcance.", "Brands no longer in scope were removed.")}
          </p>
        )}

        {advancedOpen && (
          <div id="scope-advanced-submenu" className="mt-3 w-full border border-filete bg-papel p-3">
            <div className="grid gap-3 text-xs text-gris md:grid-cols-2">
              <div className="md:col-span-2">
                <p className="etiqueta">
                  {pathname === "/journey"
                    ? t("Controles de Journey", "Journey controls")
                    : pathname === "/tracking"
                      ? t("Controles de Tendencias", "Trends controls")
                      : t("Controles de Network", "Network controls")}
                </p>
              </div>
              {pathname === "/demand-network" && (
                <div className="md:col-span-2">
                  <div id="dn-advanced-controls-slot" />
                </div>
              )}
              {pathname === "/journey" && (
                <div className="md:col-span-2">
                  <div id="journey-advanced-controls-slot" />
                </div>
              )}
              {pathname === "/tracking" && (
                <div className="md:col-span-2">
                  <div id="tracking-advanced-controls-slot" />
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
