// Árbol de alcances de acceso (Sector → Subsector → Categoría) para el centro de usuarios (B-020).
//
// Semántica, la misma que aplica `access-scope.ts`: un estudio es visible si su sector, su subsector o
// su categoría está en el alcance del usuario (OR). Por eso marcar un sector ya da todo lo que contiene,
// también estudios que se carguen después; guardar además sus hijos sería redundante. La selección se
// guarda mínima: `normalizeSelection` quita lo que un nivel superior ya cubre.

export type ScopeLevel = "market_sector" | "market_subsector" | "market_category";

export type ScopeSelection = Record<ScopeLevel, string[]>;

export type ScopeTaxonomyRow = {
  sector?: string | null;
  subsector?: string | null;
  category?: string | null;
};

export type ScopeSubsectorNode = { name: string; categories: string[] };
export type ScopeSectorNode = { name: string; subsectors: ScopeSubsectorNode[] };
export type ScopeTree = ScopeSectorNode[];

/** on: marcado directamente · inherited: lo cubre un nivel superior · partial: algún hijo marcado · off */
export type ScopeNodeState = "on" | "inherited" | "partial" | "off";

export const EMPTY_SELECTION: ScopeSelection = { market_sector: [], market_subsector: [], market_category: [] };

const clean = (value: unknown) => (typeof value === "string" ? value.trim() : "");
const byName = (a: string, b: string) => a.localeCompare(b);

export function buildScopeTree(rows: ScopeTaxonomyRow[]): ScopeTree {
  const sectors = new Map<string, Map<string, Set<string>>>();
  for (const row of rows) {
    const sector = clean(row.sector);
    if (!sector) continue;
    const subsectors = sectors.get(sector) ?? new Map<string, Set<string>>();
    sectors.set(sector, subsectors);
    const subsector = clean(row.subsector);
    if (!subsector) continue;
    const categories = subsectors.get(subsector) ?? new Set<string>();
    subsectors.set(subsector, categories);
    const category = clean(row.category);
    if (category) categories.add(category);
  }
  return [...sectors.entries()]
    .sort(([a], [b]) => byName(a, b))
    .map(([name, subsectors]) => ({
      name,
      subsectors: [...subsectors.entries()]
        .sort(([a], [b]) => byName(a, b))
        .map(([subName, categories]) => ({ name: subName, categories: [...categories].sort(byName) })),
    }));
}

function sets(selection: ScopeSelection) {
  return {
    sector: new Set(selection.market_sector),
    subsector: new Set(selection.market_subsector),
    category: new Set(selection.market_category),
  };
}

export function sectorState(selection: ScopeSelection, sector: ScopeSectorNode): ScopeNodeState {
  const s = sets(selection);
  if (s.sector.has(sector.name)) return "on";
  const anyChild = sector.subsectors.some(
    (sub) => s.subsector.has(sub.name) || sub.categories.some((cat) => s.category.has(cat))
  );
  return anyChild ? "partial" : "off";
}

export function subsectorState(
  selection: ScopeSelection,
  sector: ScopeSectorNode,
  subsector: ScopeSubsectorNode
): ScopeNodeState {
  const s = sets(selection);
  if (s.sector.has(sector.name)) return "inherited";
  if (s.subsector.has(subsector.name)) return "on";
  return subsector.categories.some((cat) => s.category.has(cat)) ? "partial" : "off";
}

export function categoryState(
  selection: ScopeSelection,
  sector: ScopeSectorNode,
  subsector: ScopeSubsectorNode,
  category: string
): ScopeNodeState {
  const s = sets(selection);
  if (s.sector.has(sector.name) || s.subsector.has(subsector.name)) return "inherited";
  return s.category.has(category) ? "on" : "off";
}

function sorted(values: Iterable<string>) {
  return [...new Set(values)].sort(byName);
}

/** Quita lo que ya cubre un nivel superior. Los valores que no están en el árbol se conservan. */
export function normalizeSelection(tree: ScopeTree, selection: ScopeSelection): ScopeSelection {
  const s = sets(selection);
  const coveredSub = new Set<string>();
  const coveredCat = new Set<string>();
  for (const sector of tree) {
    for (const sub of sector.subsectors) {
      if (s.sector.has(sector.name)) coveredSub.add(sub.name);
      if (s.sector.has(sector.name) || s.subsector.has(sub.name)) {
        for (const cat of sub.categories) coveredCat.add(cat);
      }
    }
  }
  return {
    market_sector: sorted(selection.market_sector),
    market_subsector: sorted(selection.market_subsector.filter((v) => !coveredSub.has(v))),
    market_category: sorted(selection.market_category.filter((v) => !coveredCat.has(v))),
  };
}

function toggleIn(values: string[], value: string, on: boolean) {
  return on ? [...values, value] : values.filter((v) => v !== value);
}

/** Marca o desmarca un nodo. Un nodo heredado no cambia (se desmarca su ancestro). */
export function toggleScopeNode(
  tree: ScopeTree,
  selection: ScopeSelection,
  level: ScopeLevel,
  name: string,
  path: { sector: string; subsector?: string }
): ScopeSelection {
  const sector = tree.find((node) => node.name === path.sector);
  const subsector = sector?.subsectors.find((node) => node.name === path.subsector);
  if (level === "market_sector" && sector) {
    const on = sectorState(selection, sector) !== "on";
    return normalizeSelection(tree, { ...selection, market_sector: toggleIn(selection.market_sector, name, on) });
  }
  if (level === "market_subsector" && sector && subsector) {
    const state = subsectorState(selection, sector, subsector);
    if (state === "inherited") return selection;
    return normalizeSelection(tree, {
      ...selection,
      market_subsector: toggleIn(selection.market_subsector, name, state !== "on"),
    });
  }
  if (level === "market_category" && sector && subsector) {
    const state = categoryState(selection, sector, subsector, name);
    if (state === "inherited") return selection;
    return normalizeSelection(tree, {
      ...selection,
      market_category: toggleIn(selection.market_category, name, state !== "on"),
    });
  }
  return selection;
}

/** «Seleccionar todo»: todos los sectores (cubre todo, incluso lo que se cargue después). */
export function selectAllScopes(tree: ScopeTree): ScopeSelection {
  return { market_sector: tree.map((sector) => sector.name), market_subsector: [], market_category: [] };
}

export function isEverythingSelected(tree: ScopeTree, selection: ScopeSelection) {
  const s = new Set(selection.market_sector);
  return tree.length > 0 && tree.every((sector) => s.has(sector.name));
}

/** Filtra por texto: un sector o subsector que coincide se queda entero; si no, solo las ramas que coinciden. */
export function filterScopeTree(tree: ScopeTree, query: string): ScopeTree {
  const q = query.trim().toLocaleLowerCase();
  if (!q) return tree;
  const hit = (value: string) => value.toLocaleLowerCase().includes(q);
  const out: ScopeTree = [];
  for (const sector of tree) {
    if (hit(sector.name)) {
      out.push(sector);
      continue;
    }
    const subsectors: ScopeSubsectorNode[] = [];
    for (const sub of sector.subsectors) {
      if (hit(sub.name)) {
        subsectors.push(sub);
        continue;
      }
      const categories = sub.categories.filter(hit);
      if (categories.length) subsectors.push({ name: sub.name, categories });
    }
    if (subsectors.length) out.push({ name: sector.name, subsectors });
  }
  return out;
}

export function selectionCount(selection: ScopeSelection) {
  return selection.market_sector.length + selection.market_subsector.length + selection.market_category.length;
}
