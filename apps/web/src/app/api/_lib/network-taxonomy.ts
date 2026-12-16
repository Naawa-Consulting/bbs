// Taxonomía de los nodos de marca de Network (B-008). Lógica pura, probada en network-taxonomy.test.ts.

export type TaxonomySelection = { sector: string | null; subsector: string | null; category: string | null };
export type MarketTriple = { market_sector: string; market_subsector: string; market_category: string };

/**
 * Terna sector–subsector–categoría de una marca, tomada completa de sus estudios (B-008). `bbs_network`
 * resuelve cada nivel con `max()` por separado, así que una marca medida en varios estudios podía quedar en
 * una combinación que no existe (Walmart: Retail & Commerce · Pharma Retail · Pharmacies). Se toma la terna
 * más frecuente entre los estudios que caen en la selección activa.
 */
export function coherentBrandTriple(
  sources: Array<Record<string, unknown>>,
  selection: TaxonomySelection | null
): MarketTriple | null {
  const text = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : null);
  const counts = new Map<string, { triple: MarketTriple; count: number }>();
  for (const source of sources) {
    const sector = text(source.market_sector);
    const subsector = text(source.market_subsector);
    const category = text(source.market_category);
    if (!sector || !subsector || !category) continue;
    if (selection?.sector && sector !== selection.sector) continue;
    if (selection?.subsector && subsector !== selection.subsector) continue;
    if (selection?.category && category !== selection.category) continue;
    const key = `${sector}||${subsector}||${category}`;
    const entry = counts.get(key) ?? {
      triple: { market_sector: sector, market_subsector: subsector, market_category: category },
      count: 0,
    };
    entry.count += 1;
    counts.set(key, entry);
  }
  let best: { triple: MarketTriple; count: number } | null = null;
  for (const entry of counts.values()) if (!best || entry.count > best.count) best = entry;
  return best?.triple ?? null;
}
