import { describe, expect, it } from "vitest";
import { brandsModeParamsFromStorage, resolveBrandsMode } from "./brands-mode";

const q = (query: string) => new URLSearchParams(query);

describe("modo marcas compartido", () => {
  it("brands_mode en la URL manda en las dos páginas, por encima de todo", () => {
    for (const page of ["journey", "network"] as const) {
      expect(resolveBrandsMode(q("brands_mode=enable&network_brands=disable"), page, "disable")).toBe("enable");
      expect(resolveBrandsMode(q("brands_mode=disable&journey_brands=1"), page, "enable")).toBe("disable");
    }
  });

  it("los parámetros heredados aplican solo a su página", () => {
    expect(resolveBrandsMode(q("journey_brands=1"), "journey", null)).toBe("enable");
    expect(resolveBrandsMode(q("journey_brands=1"), "network", null)).toBe("disable");
    expect(resolveBrandsMode(q("network_brands=enable"), "network", null)).toBe("enable");
    expect(resolveBrandsMode(q("network_brands=disable"), "network", "enable")).toBe("disable");
  });

  it("sin nada en la URL usa la preferencia guardada; si no hay, apagado", () => {
    expect(resolveBrandsMode(q(""), "journey", "enable")).toBe("enable");
    expect(resolveBrandsMode(q(""), "network", "enable")).toBe("enable");
    expect(resolveBrandsMode(q(""), "journey", null)).toBe("disable");
    expect(resolveBrandsMode(q("brands_mode=raro"), "journey", "basura")).toBe("disable");
  });

  it("escribe la preferencia guardada en la URL solo si la URL no dice nada", () => {
    expect(brandsModeParamsFromStorage(q("brands_mode=disable"), "enable")).toBeNull();
    expect(brandsModeParamsFromStorage(q("journey_brands=1"), "disable")).toBeNull();
    expect(brandsModeParamsFromStorage(q("sector=X"), null)).toBeNull();

    const on = brandsModeParamsFromStorage(q("sector=X"), "enable")!;
    expect(Object.fromEntries(on)).toEqual({ sector: "X", brands_mode: "enable", network_brands: "enable", journey_brands: "1" });
    const off = brandsModeParamsFromStorage(q(""), "disable")!;
    expect(Object.fromEntries(off)).toEqual({ brands_mode: "disable", network_brands: "disable" });
  });

  it("lo que se escribe se vuelve a leer igual en ambas páginas", () => {
    for (const stored of ["enable", "disable"] as const) {
      const params = brandsModeParamsFromStorage(q(""), stored)!;
      expect(resolveBrandsMode(params, "journey", null)).toBe(stored);
      expect(resolveBrandsMode(params, "network", null)).toBe(stored);
    }
  });
});
