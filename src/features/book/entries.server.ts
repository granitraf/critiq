/**
 * A writer's pieces as the book sees them: which are in it, and whether each
 * is printed as written or tidied (polish.ts). Server only. The book page
 * lists them; the print files (files.server.ts) are made from the ones in.
 */
import { listDocuments, type DocumentSummary } from "@/features/documents/store";
import { db } from "@/server/db";
import { BOOK_DAYS, chooseForBook, toCoverDesign, type CoverDesign } from "./book";
import { polish, type PolishNote } from "./polish";

export type BookEntry = DocumentSummary & {
  gameDay: string;
  /** Whether it is printed. */
  inBook: boolean;
  /** The words that are printed: the piece as written, or tidied if the writer chose that. */
  bookText: string;
  /** True once the writer has taken the tidied text. */
  polished: boolean;
  /** What tidying would change, for a piece not yet tidied. Empty if it reads clean. */
  notes: PolishNote[];
  /** The tidied text on offer (when `notes` has anything in it). */
  suggestion: string;
};

/** Every piece with words in it, oldest first, and how many of them the book has room for. */
export async function bookEntries(writerId: string): Promise<{ entries: BookEntry[]; choosing: boolean }> {
  const [docs, rows] = await Promise.all([listDocuments(writerId), db.bookEntry.findMany({ where: { document: { ownerId: writerId } } })]);
  const kept = new Map(rows.map((row) => [row.documentId, row]));
  const written = docs.filter((d) => d.gameDay && d.words > 0).sort((a, b) => a.gameDay!.localeCompare(b.gameDay!));
  const chosen = new Set(chooseForBook(written.map((d) => ({ id: d.id, included: kept.get(d.id)?.included ?? null }))));
  const entries = written.map((doc) => {
    const row = kept.get(doc.id);
    // A tidied text counts only while the piece still reads as it did when it was made.
    const polished = typeof row?.polished === "string" && row.polishedFrom === doc.text;
    const offer = polished ? { text: row.polished!, notes: [] } : polish(doc.text);
    return {
      ...doc,
      gameDay: doc.gameDay!,
      inBook: chosen.has(doc.id),
      bookText: polished ? row.polished! : doc.text,
      polished,
      notes: offer.text === doc.text ? [] : offer.notes,
      suggestion: offer.text,
    };
  });
  return { entries, choosing: written.length > BOOK_DAYS };
}

/** Keeps the tidied text of a piece for the book, or (null) goes back to the piece as written. */
export async function keepPolish(documentId: string, polished: { text: string; from: string } | null) {
  const data = { polished: polished?.text ?? null, polishedFrom: polished?.from ?? null };
  await db.bookEntry.upsert({ where: { documentId }, create: { documentId, ...data }, update: data });
}

/** Records the writer's word on whether a piece goes in the book. */
export async function keepChoice(documentId: string, included: boolean) {
  await db.bookEntry.upsert({ where: { documentId }, create: { documentId, included }, update: { included } });
}

/** The cover the writer chose, or null if they have not chosen one yet. */
export async function chosenCover(writerId: string): Promise<CoverDesign | null> {
  const book = await db.book.findUnique({ where: { writerId }, select: { cover: true } });
  return book ? toCoverDesign(book.cover) : null;
}

/** Records the cover the writer chose. */
export async function keepCover(writerId: string, cover: CoverDesign) {
  await db.book.upsert({ where: { writerId }, create: { writerId, cover }, update: { cover } });
}
