import { Photo } from "@/features/game/Photo";
import type { GamePhoto } from "@/features/game/daily";
import { formatNumber, formatPercent, plural } from "@/lib/format";
import { BOOK_DAYS, BOOK_FORMAT, type BookStats } from "./book";

/**
 * An open A5 book: a photo on the left-hand page and the words it brought
 * out facing it. The home page shows an example; the account page shows the
 * writer's latest piece.
 */
export function BookSpread({ photo, folio, title, text, muted = false }: { photo: GamePhoto; folio: string; title: string; text: string; muted?: boolean }) {
  return (
    <div className="book-spread" aria-hidden>
      <div className="book-page book-page-left">
        <Photo photo={photo} alt="" size="thumb" />
        <p className="book-folio">{folio}</p>
      </div>
      <div className="book-page book-page-right">
        <p className={muted ? "book-title text-ink-faint" : "book-title"}>{title}</p>
        <p className={muted ? "book-text text-ink-faint" : "book-text"}>{text}</p>
      </div>
    </div>
  );
}

/**
 * How far along one writer's book is: its numbers, like the specification on
 * the back of a print order, then a square for each of its days. Shown on the
 * account page only; the home page explains the book with an example.
 */
export function BookProgress({ stats }: { stats: BookStats }) {
  const days = stats.days;
  return (
    <>
      <dl className="book-stats">
        <div>
          <dt>Format</dt>
          <dd>{BOOK_FORMAT.name}</dd>
          <dd className="book-stats-note">
            {BOOK_FORMAT.widthMm} &times; {BOOK_FORMAT.heightMm} mm
          </dd>
        </div>
        <div>
          <dt>Pages so far</dt>
          <dd>{stats.pages}</dd>
        </div>
        <div>
          <dt>Days</dt>
          <dd>
            {Math.min(days, BOOK_DAYS)}
            <span className="book-stats-of"> / {BOOK_DAYS}</span>
          </dd>
        </div>
        <div>
          <dt>Words</dt>
          <dd>{formatNumber(stats.words)}</dd>
        </div>
        <div>
          <dt>Typed by hand</dt>
          <dd>{stats.typedPct === null ? "–" : formatPercent(stats.typedPct)}</dd>
        </div>
      </dl>
      <BookDays days={days} className="mt-6" />
    </>
  );
}

/**
 * How close the writer is to their book: a line saying how many entries are
 * made and how many to go, over a square for each of the BOOK_DAYS entries,
 * filled in as they are written. On the home page and the account page.
 */
export function BookDays({ days, className = "" }: { days: number; className?: string }) {
  const made = Math.min(days, BOOK_DAYS);
  const left = BOOK_DAYS - made;
  return (
    <div className={className}>
      <p className="text-ink">
        {made === 0 ? "No entries yet." : `${plural(made, "entry", "entries")} made.`}{" "}
        {left === 0 ? "That is enough for your book." : `${plural(left, "more", "more")} to go.`}
      </p>
      <ol className="book-days mt-3" aria-label={`${made} of ${BOOK_DAYS} entries made`}>
        {Array.from({ length: BOOK_DAYS }, (_, i) => (
          <li key={i} data-done={i < made ? "true" : undefined} />
        ))}
      </ol>
    </div>
  );
}
