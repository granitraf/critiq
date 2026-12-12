import { describe, expect, it } from "vitest";
import { BOOK_MARGIN, bookPrice } from "@/features/lulu/price";

describe("the price of a book", () => {
  it("is the cost with a 150% margin on top", () => {
    expect(BOOK_MARGIN).toBe(1.5);
    expect(bookPrice("18.17")).toBe("45.43");
    expect(bookPrice(18)).toBe("45.00");
  });
  it("is rounded to the cent", () => {
    expect(bookPrice("16.02")).toBe("40.05");
    expect(bookPrice("22.40")).toBe("56.00");
  });
});
