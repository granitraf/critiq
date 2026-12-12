/**
 * What a reader pays for a printed book: everything the printer charges for
 * that copy (printing, delivery, handling and tax) plus a fixed amount.
 * Fixed, not a share, so a far-off address or a faster carrier costs the
 * reader only what it costs us, and every book earns the same.
 * Pure, so tests/price.test.ts can check the sums.
 */

/** What is added to the printer's charge, in the currency the printer quotes in (Canadian dollars, the Lulu account's). */
export const BOOK_MARGIN = 15;

/** The price for a copy that costs `cost` to print and deliver, to the cent. */
export function bookPrice(cost: number | string): string {
  return (Math.round((Number(cost) + BOOK_MARGIN) * 100) / 100).toFixed(2);
}
