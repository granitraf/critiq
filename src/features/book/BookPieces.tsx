import Link from "next/link";
import { pieceDay, pieceHref, pieceTitle } from "@/features/documents/WritingList";
import { plural } from "@/lib/format";
import { includeAction, polishAction, polishAllAction, restoreAction } from "./actions";
import { BOOK_DAYS } from "./book";
import type { BookEntry } from "./entries.server";
import { PendingButton } from "./PendingButton";
import { changes, NOTE_LABELS } from "./polish";

/**
 * Every piece the writer has, in the order it will be printed, with what
 * could be tidied before it goes to print and a button that tidies it. The
 * writer cannot type here: the fixes are worked out on the server
 * (polish.ts), shown word by word, and taken or left. With more pieces than
 * a book holds, each row also says whether the piece is in, and can change it.
 */
export function BookPieces({ entries, choosing }: { entries: BookEntry[]; choosing: boolean }) {
  const untidy = entries.filter((e) => e.notes.length).length;
  const chosen = entries.filter((e) => e.inBook).length;
  const full = chosen >= BOOK_DAYS;

  return (
    <>
      <p className="mt-6 text-ink-soft">
        {untidy ? `${plural(untidy, "piece has", "pieces have")} slips that can be tidied before printing.` : "Nothing to tidy: every piece reads clean."}{" "}
        Tidying fixes slips only, such as a missing capital or apostrophe, a word typed twice, or a last sentence the clock cut off. It never rewrites you, and
        it changes the book&rsquo;s copy only: the piece itself stays exactly as you typed it.
      </p>
      {choosing ? (
        <p className="mt-3 text-ink-soft" data-chosen={chosen}>
          A book holds {BOOK_DAYS} pieces and you have written {entries.length}, so you choose which go in.{" "}
          <span className="text-ink">
            {chosen} of {BOOK_DAYS} chosen.
          </span>
          {full ? " To put another in, take one out first." : ""}
        </p>
      ) : null}
      {untidy > 1 ? (
        <form action={polishAllAction} className="mt-5">
          <PendingButton busy="Tidying…">Tidy all {untidy}</PendingButton>
        </form>
      ) : null}

      <ol className="book-pieces mt-6">
        {entries.map((entry) => (
          <li key={entry.id} className="book-piece" data-out={entry.inBook ? undefined : "true"}>
            <div className="book-piece-text">
              <p>
                <Link href={pieceHref(entry)} className="book-piece-title">
                  {pieceTitle(entry)}
                </Link>{" "}
                <span className="book-piece-meta">
                  {pieceDay(entry)} &middot; {plural(entry.words, "word")}
                  {choosing && !entry.inBook ? " · not in the book" : ""}
                </span>
              </p>
              <p className="book-piece-state" data-state={entry.polished ? "polished" : entry.notes.length ? "untidy" : "clean"}>
                {entry.polished
                  ? "Tidied for the book."
                  : entry.notes.length
                    ? `To tidy: ${entry.notes.map((note) => NOTE_LABELS[note]).join(", ")}.`
                    : "Reads clean."}
              </p>
              {entry.polished || entry.notes.length ? (
                <details className="book-piece-changes">
                  <summary>{entry.polished ? "See what was changed" : "See what would change"}</summary>
                  <p>
                    {changes(entry.text, entry.polished ? entry.bookText : entry.suggestion).map((part, index) =>
                      part.kind === "cut" ? <del key={index}>{part.text}</del> : part.kind === "added" ? <ins key={index}>{part.text}</ins> : part.text,
                    )}
                  </p>
                </details>
              ) : null}
            </div>
            <div className="book-piece-actions">
              {entry.polished ? (
                <form action={restoreAction.bind(null, entry.id)}>
                  <PendingButton busy="Putting back…" className="quiet-btn">
                    Use the original
                  </PendingButton>
                </form>
              ) : entry.notes.length ? (
                <form action={polishAction.bind(null, entry.id)}>
                  <PendingButton busy="Tidying…">Tidy</PendingButton>
                </form>
              ) : null}
              {choosing ? (
                <form action={includeAction.bind(null, entry.id, !entry.inBook)}>
                  <PendingButton busy="…" className="quiet-btn" disabled={!entry.inBook && full}>
                    {entry.inBook ? "Take out" : "Put in"}
                  </PendingButton>
                </form>
              ) : null}
            </div>
          </li>
        ))}
      </ol>
    </>
  );
}
