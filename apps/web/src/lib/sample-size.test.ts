import { describe, expect, it } from "vitest";
import { isSmallBase, SMALL_BASE_N } from "./sample-size";

describe("aviso de muestra chica (B-003)", () => {
  it("marca solo bases conocidas menores al umbral", () => {
    expect(SMALL_BASE_N).toBe(30);
    expect(isSmallBase(29)).toBe(true);
    expect(isSmallBase(29.6)).toBe(true);
    expect(isSmallBase(30)).toBe(false);
    expect(isSmallBase(0)).toBe(false);
    expect(isSmallBase(null)).toBe(false);
    expect(isSmallBase(undefined)).toBe(false);
  });
});
