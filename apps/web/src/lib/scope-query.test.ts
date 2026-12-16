import { describe, expect, it } from "vitest";
import { createManagedQuery, DEFAULT_SCOPE, parseScopeFromQuery, type ScopeState } from "./scope-query";

const scopeFrom = (query: string): ScopeState => ({ ...DEFAULT_SCOPE, ...parseScopeFromQuery(new URLSearchParams(query)) });

describe("alcance global en la URL", () => {
  it("cada dimensión demográfica es una lista propia (OR dentro, AND entre dimensiones en el backend)", () => {
    const scope = scopeFrom("gender=Female,Male&nse=C,AB&years=2024,2025");
    expect(scope.gender).toEqual(["Female", "Male"]);
    expect(scope.nse).toEqual(["C", "AB"]);
    expect(scope.years).toEqual(["2024", "2025"]);
  });

  it("ignora vacíos y espacios en las listas", () => {
    expect(scopeFrom("gender= Female ,,Male,").gender).toEqual(["Female", "Male"]);
  });

  it("años es multiselección y sin parámetro queda vacío (todos)", () => {
    expect(scopeFrom("").years).toEqual([]);
    expect(scopeFrom("years=2019").years).toEqual(["2019"]);
  });

  it("lee rangos de edad cerrados y abiertos", () => {
    expect(scopeFrom("age=18-24")).toMatchObject({ ageMin: 18, ageMax: 24 });
    expect(scopeFrom("age=45-")).toMatchObject({ ageMin: 45, ageMax: null });
    expect(scopeFrom("age=-24")).toMatchObject({ ageMin: null, ageMax: 24 });
    expect(scopeFrom("age=x-y")).toMatchObject({ ageMin: null, ageMax: null });
  });

  it("la jerarquía sector → subsector → categoría viaja tal cual", () => {
    expect(scopeFrom("sector=Retail%20%26%20Commerce&subsector=Mass%20Retail")).toMatchObject({
      sector: "Retail & Commerce",
      subsector: "Mass Retail",
      category: null,
    });
  });

  it("ida y vuelta: escribir y volver a leer da el mismo alcance", () => {
    const scope: ScopeState = {
      ...DEFAULT_SCOPE,
      studyIds: ["a", "b"],
      brands: ["Walmart"],
      sector: "Health & Wellness",
      subsector: "Pharma Retail",
      category: "Pharmacies",
      years: ["2024", "2025"],
      gender: ["Female"],
      nse: ["C"],
      ageMin: 18,
      ageMax: null,
    };
    expect(scopeFrom(createManagedQuery(scope).toString())).toEqual(scope);
  });

  it("un alcance vacío no escribe parámetros", () => {
    expect(createManagedQuery(DEFAULT_SCOPE).toString()).toBe("");
  });
});
