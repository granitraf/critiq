import { describe, expect, it } from "vitest";
import { spread, standing } from "@/features/ranking/ranking";

describe("standing", () => {
  it("puts the highest average first and counts who is behind", () => {
    expect(standing(80, [80, 60, 40, 20])).toEqual({ place: 1, writers: 4, aheadOfPct: 100 });
    expect(standing(40, [80, 60, 40, 20])).toEqual({ place: 3, writers: 4, aheadOfPct: (1 / 3) * 100 });
  });
  it("lets equal averages share a place", () => {
    expect(standing(60, [80, 60, 60, 20]).place).toBe(2);
  });
  it("has nobody to be ahead of when there is one writer", () => {
    expect(standing(55, [55])).toEqual({ place: 1, writers: 1, aheadOfPct: null });
  });
});

describe("spread", () => {
  it("counts averages into bars from 0 to 100, with 100 in the last", () => {
    const bars = spread([0, 4.9, 5, 99, 100], 20);
    expect(bars[0]).toBe(2);
    expect(bars[1]).toBe(1);
    expect(bars[19]).toBe(2);
    expect(bars.reduce((a, b) => a + b, 0)).toBe(5);
  });
});
