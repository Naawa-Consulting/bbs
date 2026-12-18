import { describe, expect, it } from "vitest";
import {
  EMPTY_SELECTION,
  buildScopeTree,
  categoryState,
  filterScopeTree,
  isEverythingSelected,
  normalizeSelection,
  sectorState,
  selectAllScopes,
  subsectorState,
  toggleScopeNode,
} from "./scope-tree";

const tree = buildScopeTree([
  { sector: "Retail", subsector: "Mass Retail", category: "Discount Retail" },
  { sector: "Retail", subsector: "Mass Retail", category: "Hypermarkets" },
  { sector: "Retail", subsector: "Pharma Retail", category: "Pharmacies" },
  { sector: "Food", subsector: "Beverages", category: "Beer" },
  { sector: " Food ", subsector: "Beverages", category: "Beer" },
  { sector: "", subsector: "Orphan", category: "Lost" },
]);

const retail = tree[1];
const mass = retail.subsectors[0];

describe("buildScopeTree", () => {
  it("agrupa, recorta, quita duplicados y ordena", () => {
    expect(tree.map((s) => s.name)).toEqual(["Food", "Retail"]);
    expect(tree[0].subsectors).toEqual([{ name: "Beverages", categories: ["Beer"] }]);
    expect(mass.categories).toEqual(["Discount Retail", "Hypermarkets"]);
  });
});

describe("toggleScopeNode", () => {
  it("marcar un sector quita sus hijos ya marcados", () => {
    const start = { ...EMPTY_SELECTION, market_subsector: ["Mass Retail"], market_category: ["Pharmacies", "Beer"] };
    const next = toggleScopeNode(tree, start, "market_sector", "Retail", { sector: "Retail" });
    expect(next).toEqual({ market_sector: ["Retail"], market_subsector: [], market_category: ["Beer"] });
  });

  it("un nodo heredado no se puede desmarcar por separado", () => {
    const start = { ...EMPTY_SELECTION, market_sector: ["Retail"] };
    const next = toggleScopeNode(tree, start, "market_category", "Pharmacies", {
      sector: "Retail",
      subsector: "Pharma Retail",
    });
    expect(next).toBe(start);
  });

  it("marca y desmarca una categoría", () => {
    const on = toggleScopeNode(tree, EMPTY_SELECTION, "market_category", "Hypermarkets", {
      sector: "Retail",
      subsector: "Mass Retail",
    });
    expect(on.market_category).toEqual(["Hypermarkets"]);
    const off = toggleScopeNode(tree, on, "market_category", "Hypermarkets", {
      sector: "Retail",
      subsector: "Mass Retail",
    });
    expect(off.market_category).toEqual([]);
  });
});

describe("estados", () => {
  it("parcial, heredado y directo", () => {
    const sel = { ...EMPTY_SELECTION, market_subsector: ["Mass Retail"] };
    expect(sectorState(sel, retail)).toBe("partial");
    expect(subsectorState(sel, retail, mass)).toBe("on");
    expect(categoryState(sel, retail, mass, "Hypermarkets")).toBe("inherited");
    expect(sectorState(EMPTY_SELECTION, retail)).toBe("off");
  });
});

describe("seleccionar todo", () => {
  it("marca todos los sectores", () => {
    const all = selectAllScopes(tree);
    expect(all.market_sector).toEqual(["Food", "Retail"]);
    expect(isEverythingSelected(tree, all)).toBe(true);
    expect(isEverythingSelected(tree, EMPTY_SELECTION)).toBe(false);
  });
});

describe("normalizeSelection", () => {
  it("conserva valores que no están en el árbol", () => {
    const sel = { ...EMPTY_SELECTION, market_category: ["Legacy Cat"] };
    expect(normalizeSelection(tree, sel).market_category).toEqual(["Legacy Cat"]);
  });
});

describe("filterScopeTree", () => {
  it("un sector que coincide se queda entero; si no, solo ramas que coinciden", () => {
    expect(filterScopeTree(tree, "retail")).toHaveLength(1);
    expect(filterScopeTree(tree, "retail")[0].subsectors).toHaveLength(2);
    const pharm = filterScopeTree(tree, "pharmac");
    expect(pharm).toEqual([{ name: "Retail", subsectors: [{ name: "Pharma Retail", categories: ["Pharmacies"] }] }]);
    expect(filterScopeTree(tree, "  ")).toBe(tree);
  });
});
