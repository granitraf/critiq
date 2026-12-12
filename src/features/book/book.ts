/**
 * The book: once someone has written on enough days, their pieces can be
 * printed and bound as a book of their own, A5, through a print-on-demand
 * service such as Lulu (not set up yet). Pure: the home page and the account
 * page count toward it, and tests/book.test.ts checks the sums.
 */

/** How many days of writing make a book. */
export const BOOK_DAYS = 30;

/** The page size: A5. */
export const BOOK_FORMAT = { name: "A5", widthMm: 148, heightMm: 210 };

/** About how many words fit on an A5 page of text. */
export const WORDS_PER_PAGE = 280;

/** Title page, a page about how it was written, contents, and the photographers' page at the back. */
export const FRONT_PAGES = 4;

export type BookPiece = { gameDay: string; words: number; chars: number; pastedPct: number };

export type BookStats = {
  /** Days written on (one piece each). */
  days: number;
  words: number;
  /** Share of the characters typed by hand, or null with nothing written. */
  typedPct: number | null;
  /** Printed pages so far, front matter included. Always even. */
  pages: number;
};

/**
 * How the book stands. Each piece takes a spread: its photo on a left-hand
 * page and its text facing it, running on over more pages if it is long, with
 * a blank page added where needed so the next photo also starts on the left.
 */
export function bookStats(pieces: BookPiece[]): BookStats {
  const counted = pieces.filter((p) => p.words > 0);
  let pages = FRONT_PAGES;
  let words = 0;
  let chars = 0;
  let typed = 0;
  for (const piece of counted) {
    const textPages = Math.max(1, Math.ceil(piece.words / WORDS_PER_PAGE));
    pages += 1 + textPages + (textPages % 2 === 0 ? 1 : 0);
    words += piece.words;
    chars += piece.chars;
    typed += piece.chars * (1 - piece.pastedPct / 100);
  }
  return {
    days: new Set(counted.map((p) => p.gameDay)).size,
    words,
    typedPct: chars ? (typed / chars) * 100 : null,
    pages,
  };
}

/**
 * Which pieces go in the book. It holds BOOK_DAYS of them. With no more than
 * that written, all go in. With more, the earliest BOOK_DAYS do unless the
 * writer has said otherwise: `included` is their word on a piece (true: put
 * it in, false: leave it out, null: no word). `pieces` is oldest first; the
 * ids come back in the same order.
 */
export function chooseForBook(pieces: { id: string; included: boolean | null }[]): string[] {
  if (pieces.length <= BOOK_DAYS) return pieces.map((p) => p.id);
  return pieces
    .filter((p, index) => p.included ?? index < BOOK_DAYS)
    .slice(0, BOOK_DAYS)
    .map((p) => p.id);
}

/** The three covers a book can have: a photograph, type only, or every photo in a grid. */
export const COVER_DESIGNS = ["photo", "type", "grid"] as const;
export type CoverDesign = (typeof COVER_DESIGNS)[number];
export const COVER_NAMES: Record<CoverDesign, string> = { photo: "Photograph", type: "Type only", grid: "Every photo" };
export const toCoverDesign = (value: unknown): CoverDesign => COVER_DESIGNS.find((d) => d === value) ?? "photo";
