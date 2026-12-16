import { describe, expect, it } from "vitest";
import { coherentBrandTriple } from "./network-taxonomy";

const waldos = { market_sector: "Retail & Commerce", market_subsector: "Mass Retail", market_category: "Discount Retail" };
const allyfarma = { market_sector: "Health & Wellness", market_subsector: "Pharma Retail", market_category: "Pharmacies" };
const walmart = [waldos, waldos, waldos, allyfarma];

describe("terna de taxonomía de una marca en Network (B-008)", () => {
  it("toma la terna completa más frecuente, nunca mezcla niveles", () => {
    expect(coherentBrandTriple(walmart, null)).toEqual(waldos);
  });

  it("respeta la selección activa", () => {
    expect(coherentBrandTriple(walmart, { sector: null, subsector: "Pharma Retail", category: null })).toEqual(allyfarma);
    expect(coherentBrandTriple(walmart, { sector: "Health & Wellness", subsector: null, category: null })).toEqual(allyfarma);
  });

  it("sin fuentes válidas en la selección devuelve null (se usa el respaldo)", () => {
    expect(coherentBrandTriple(walmart, { sector: "Technology", subsector: null, category: null })).toBeNull();
    expect(coherentBrandTriple([{ market_sector: "X", market_subsector: "", market_category: "Y" }], null)).toBeNull();
  });
});
