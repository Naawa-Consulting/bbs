// Alcance global (Scope Bar) ↔ parámetros de la URL. Lógica pura, sin React, para poder probarla (B-018).
// Semántica de los filtros demográficos: valores de una dimensión con OR, dimensiones entre sí con AND
// (se aplica en el backend; aquí solo se preserva cada dimensión como lista separada).

export type ScopeState = {
  studyIds: string[];
  brands: string[];
  taxonomyView: "market" | "standard";
  sector: string | null;
  subsector: string | null;
  category: string | null;
  years: string[];
  gender: string[];
  nse: string[];
  state: string[];
  ageMin: number | null;
  ageMax: number | null;
  timeGranularity: "Q";
};

export const DEFAULT_SCOPE: ScopeState = {
  studyIds: [],
  brands: [],
  taxonomyView: "market",
  sector: null,
  subsector: null,
  category: null,
  years: [],
  gender: [],
  nse: [],
  state: [],
  ageMin: null,
  ageMax: null,
  timeGranularity: "Q",
};

/** Parámetros de la URL que administra el alcance global. */
export const MANAGED_KEYS = [
  "studies",
  "brands",
  "taxonomy_view",
  "sector",
  "subsector",
  "category",
  "gender",
  "nse",
  "state",
  "age",
  "time",
  "years",
] as const;

export function parseCsv(value: string | null): string[] {
  if (!value) return [];
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

/** Extremo de un rango de edad: vacío o no numérico = abierto (null). */
function parseAgeBound(value: string | undefined): number | null {
  if (value === undefined || value.trim() === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function parseScopeFromQuery(searchParams: URLSearchParams): Partial<ScopeState> {
  const ageRaw = searchParams.get("age");
  let ageMin: number | null = null;
  let ageMax: number | null = null;
  if (ageRaw && ageRaw.includes("-")) {
    const [min, max] = ageRaw.split("-");
    ageMin = parseAgeBound(min);
    ageMax = parseAgeBound(max);
  }

  return {
    studyIds: parseCsv(searchParams.get("studies")),
    brands: parseCsv(searchParams.get("brands")),
    taxonomyView: "market",
    sector: searchParams.get("sector"),
    subsector: searchParams.get("subsector"),
    category: searchParams.get("category"),
    years: parseCsv(searchParams.get("years")),
    gender: parseCsv(searchParams.get("gender")),
    nse: parseCsv(searchParams.get("nse")),
    state: [],
    ageMin,
    ageMax,
    timeGranularity: "Q",
  };
}

export function createManagedQuery(scope: ScopeState): URLSearchParams {
  const params = new URLSearchParams();
  if (scope.studyIds.length) params.set("studies", scope.studyIds.join(","));
  if (scope.brands.length) params.set("brands", scope.brands.join(","));
  if (scope.sector) params.set("sector", scope.sector);
  if (scope.subsector) params.set("subsector", scope.subsector);
  if (scope.category) params.set("category", scope.category);
  if (scope.years.length) params.set("years", scope.years.join(","));
  if (scope.gender.length) params.set("gender", scope.gender.join(","));
  if (scope.nse.length) params.set("nse", scope.nse.join(","));
  if (scope.ageMin !== null || scope.ageMax !== null) {
    params.set("age", `${scope.ageMin ?? ""}-${scope.ageMax ?? ""}`);
  }
  return params;
}
