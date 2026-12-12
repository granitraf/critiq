/**
 * What a reader pays for a printed book: everything the printer charges for
 * that copy (printing, delivery, handling and tax) with a margin on top.
 * Pure, so tests/price.test.ts can check the sums.
 */

/** The margin over cost: 1.5 is 150%, so a book that costs 18 is sold for 45. */
export const BOOK_MARGIN = 1.5;

/** The price for a copy that costs `cost` to print and deliver, to the cent. */
export function bookPrice(cost: number | string): string {
  return (Math.round(Number(cost) * (1 + BOOK_MARGIN) * 100) / 100).toFixed(2);
}
