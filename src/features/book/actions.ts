"use server";

import { refresh } from "next/cache";
import { getCurrentUser, getSession } from "@/server/current-user";
import { BOOK_DAYS, COVER_DESIGNS, type CoverDesign } from "./book";
import { bookEntries, keepChoice, keepCover, keepPolish } from "./entries.server";

/**
 * What the book page's buttons do. None of them takes text from the browser:
 * the tidied words are worked out here, from the piece as it is stored, so
 * the page cannot be used to rewrite a piece. Each acts only on the signed-in
 * writer's own pieces.
 */
async function mine() {
  if (!(await getSession())) return null;
  return bookEntries((await getCurrentUser()).id);
}

/** Tidies one piece for the book. */
export async function polishAction(documentId: string) {
  const entry = (await mine())?.entries.find((e) => e.id === documentId);
  if (entry && entry.notes.length) await keepPolish(entry.id, { text: entry.suggestion, from: entry.text });
  refresh();
}

/** Tidies every piece that has something to tidy. */
export async function polishAllAction() {
  const entries = (await mine())?.entries ?? [];
  await Promise.all(entries.filter((e) => e.notes.length).map((e) => keepPolish(e.id, { text: e.suggestion, from: e.text })));
  refresh();
}

/** Goes back to printing a piece as it was written. */
export async function restoreAction(documentId: string) {
  const entry = (await mine())?.entries.find((e) => e.id === documentId);
  if (entry?.polished) await keepPolish(entry.id, null);
  refresh();
}

/** Puts a piece in the book or takes it out. A full book takes no more until one comes out. */
export async function includeAction(documentId: string, include: boolean) {
  const book = await mine();
  const entry = book?.entries.find((e) => e.id === documentId);
  if (book?.choosing && entry && entry.inBook !== include) {
    const room = book.entries.filter((e) => e.inBook).length < BOOK_DAYS;
    if (!include || room) await keepChoice(entry.id, include === true);
  }
  refresh();
}

/** Chooses one of the three covers. */
export async function coverAction(design: CoverDesign) {
  if ((await getSession()) && COVER_DESIGNS.includes(design)) await keepCover((await getCurrentUser()).id, design);
  refresh();
}
