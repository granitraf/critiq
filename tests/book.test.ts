import { describe, expect, it } from "vitest";
import { bookStats, FRONT_PAGES, WORDS_PER_PAGE } from "@/features/book/book";

const piece = (gameDay: string, words: number, chars = words * 5, pastedPct = 0) => ({ gameDay, words, chars, pastedPct });

describe("the book", () => {
  it("starts with only its front pages", () => {
    expect(bookStats([])).toEqual({ days: 0, words: 0, typedPct: null, pages: FRONT_PAGES });
  });

  it("gives each piece a spread: photo on the left, text facing it", () => {
    const stats = bookStats([piece("2026-12-01", 120), piece("2026-12-02", 200)]);
    expect(stats.days).toBe(2);
    expect(stats.words).toBe(320);
    expect(stats.pages).toBe(FRONT_PAGES + 4);
  });

  it("runs long text on, keeping the next photo on a left-hand page", () => {
    // Two pages of text: photo + 2 + a blank, so the next photo is on the left.
    expect(bookStats([piece("2026-12-01", WORDS_PER_PAGE + 1)]).pages).toBe(FRONT_PAGES + 4);
    // Three pages of text: photo + 3 is already even.
    expect(bookStats([piece("2026-12-01", WORDS_PER_PAGE * 2 + 1)]).pages).toBe(FRONT_PAGES + 4);
    for (const words of [1, 300, 700, 2000]) expect(bookStats([piece("2026-12-01", words)]).pages % 2).toBe(0);
  });

  it("leaves out empty pieces, and weighs typing by length", () => {
    const stats = bookStats([piece("2026-12-01", 0), piece("2026-12-02", 100, 300, 0), piece("2026-12-03", 100, 100, 100)]);
    expect(stats.days).toBe(2);
    expect(stats.typedPct).toBeCloseTo(75);
  });
});
