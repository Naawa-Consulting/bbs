import { describe, expect, it } from "vitest";
import { collapseNseOptions, expandNseFilterValues, expandNseInPayload, expandNseInQuery } from "./demographics";

describe("grupos de NSE", () => {
  it("expande cada grupo a sus valores crudos (OR dentro de la dimensión)", () => {
    expect(expandNseFilterValues(["C"])).toEqual(["C+", "C", "C-"]);
    expect(expandNseFilterValues("AB,DE")).toEqual(["AB", "A", "B", "D+", "D", "DE", "E"]);
  });

  it("no duplica y respeta valores sueltos", () => {
    expect(expandNseFilterValues(["C", "C+", "X"])).toEqual(["C+", "C", "C-", "X"]);
    expect(expandNseFilterValues([" c "])).toEqual(["C+", "C", "C-"]);
  });

  it("colapsa las opciones crudas a grupos", () => {
    expect(collapseNseOptions(["A", "C-", "E"])).toEqual(["AB", "C", "DE"]);
    expect(collapseNseOptions(["C+"])).toEqual(["C"]);
  });

  it("solo toca nse; las otras dimensiones quedan intactas", () => {
    const payload = { gender: ["Female", "Male"], nse: ["C"], years: [2024] };
    expect(expandNseInPayload(payload)).toEqual({ gender: ["Female", "Male"], nse: ["C+", "C", "C-"], years: [2024] });
    expect(expandNseInPayload({ gender: ["Female"] })).toEqual({ gender: ["Female"] });
    expect(expandNseInQuery({ nse: "AB", gender: "Female" })).toEqual({ nse: "AB,A,B", gender: "Female" });
    expect(expandNseInQuery({ gender: "Female" })).toEqual({ gender: "Female" });
  });
});
