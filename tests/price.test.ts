import { describe, expect, it } from "vitest";
import { BOOK_MARGIN, bookPrice } from "@/features/lulu/price";

describe("the price of a book", () => {
  it("is the cost with a fixed 15 on top", () => {
    expect(BOOK_MARGIN).toBe(15);
    expect(bookPrice("27.09")).toBe("42.09");
    expect(bookPrice(18)).toBe("33.00");
  });
  it("adds the same to a dear delivery as to a cheap one", () => {
    expect(Number(bookPrice("108.01")) - 108.01).toBeCloseTo(Number(bookPrice("16.15")) - 16.15);
  });
  it("is rounded to the cent", () => {
    expect(bookPrice("16.024")).toBe("31.02");
    expect(bookPrice("22.4")).toBe("37.40");
  });
});
