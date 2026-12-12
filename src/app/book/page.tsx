/* eslint-disable @next/next/no-img-element -- small photos inside drawn covers */
import { redirect } from "next/navigation";
import { BOOK_DAYS, bookStats } from "@/features/book/book";
import { BookProgress, BookSpread } from "@/features/book/BookSpread";
import { Heading } from "@/features/brand/Type";
import { listDocuments } from "@/features/documents/store";
import { pieceTitle } from "@/features/documents/WritingList";
import { formatGameDay, getPhoto, PHOTOS, thumbSrc, type GamePhoto } from "@/features/game/daily";
import { getToday } from "@/features/game/today";
import { countries } from "@/features/lulu/countries";
import { QuoteForm } from "@/features/lulu/QuoteForm";
import { SiteShell } from "@/features/site/SiteNav";
import { getCurrentUser, getSession } from "@/server/current-user";
import { LULU_READY, LULU_SANDBOX, MIN_PAGES, SHIPPING_LEVELS } from "@/server/lulu";

export const metadata = { title: "Book builder · critiq" };

export default function BookPage() {
  return (
    <SiteShell current="book">
      <BookBuilder />
    </SiteShell>
  );
}

/**
 * The book builder: how far along the writer's book is, how its pages will
 * look, and the covers it can have. With Lulu's keys set (src/server/lulu.ts) it prices
 * a printed copy; paying for one, and so ordering, is not built yet.
 */
async function BookBuilder() {
  const session = await getSession();
  if (!session) redirect("/account");
  const [docs, today] = await Promise.all([getCurrentUser().then((writer) => listDocuments(writer.id)), getToday()]);
  const written = docs.filter((d) => d.gameDay && d.words > 0);
  const stats = bookStats(written.map((d) => ({ gameDay: d.gameDay!, words: d.words, chars: d.chars, pastedPct: d.pastedPct })));
  const latest = written.find((d) => getPhoto(d.photoId));
  // The writer's own photos, newest first, filled out with others from the game until there are enough to draw a cover with.
  const own = written.map((d) => getPhoto(d.photoId)).filter((p): p is GamePhoto => Boolean(p));
  const photos = [...own, ...PHOTOS.filter((p) => !own.includes(p))].slice(0, 12);
  const ready = stats.days >= BOOK_DAYS;

  return (
    <>
      <p className="label">Book builder</p>
      <Heading as="h1" size="xl" className="mt-2">
        {ready ? "Enough for your book" : `${Math.min(stats.days, BOOK_DAYS)} of ${BOOK_DAYS} entries`}
      </Heading>
      <span className="rule rule-heavy mt-4" aria-hidden />
      <div className="mt-7">
        <BookProgress stats={stats} />
      </div>

      <section className="mt-16" aria-labelledby="pages-heading">
        <Heading id="pages-heading" size="lg">
          The pages
        </Heading>
        <span className="rule mt-3" aria-hidden />
        <div className="mt-7">
          {latest ? (
            <BookSpread photo={getPhoto(latest.photoId)!} folio={formatGameDay(latest.gameDay!)} title={pieceTitle(latest)} text={latest.opening} />
          ) : (
            <BookSpread
              photo={today.photo}
              folio={formatGameDay(today.key)}
              title="Your first piece"
              text="Whatever today’s photo brings up goes here, in your words."
              muted
            />
          )}
        </div>
        <p className="fine mt-3">
          {latest ? "Your latest spread, as it will be printed." : "Your first spread will look like this."}{" "}
          <a href="/api/book/pdf?part=interior" target="_blank" rel="noopener" className="link">
            Open every page as the print file
          </a>
          .
        </p>
      </section>

      <section className="mt-16" aria-labelledby="covers-heading">
        <Heading id="covers-heading" size="lg">
          The cover
        </Heading>
        <span className="rule mt-3" aria-hidden />
        <ul className="book-covers mt-7">
          <li>
            <div className="book-cover book-cover-photo" aria-hidden>
              <img src={thumbSrc(photos[0])} alt="" />
              <p className="book-cover-title">{session.user.name}</p>
              <p className="book-cover-sub">Thirty photographs, thirty pieces</p>
            </div>
            <p className="fine mt-2">
              Photograph &middot;{" "}
              <a href="/api/book/pdf?part=cover&design=photo" target="_blank" rel="noopener" className="link">
                print file
              </a>
            </p>
          </li>
          <li>
            <div className="book-cover book-cover-type" aria-hidden>
              <p className="book-cover-title">
                Thirty
                <br />
                days,
                <br />
                by hand.
              </p>
              <p className="book-cover-sub">{session.user.name}</p>
            </div>
            <p className="fine mt-2">
              Type only &middot;{" "}
              <a href="/api/book/pdf?part=cover&design=type" target="_blank" rel="noopener" className="link">
                print file
              </a>
            </p>
          </li>
          <li>
            <div className="book-cover book-cover-grid" aria-hidden>
              <div>
                {photos.map((photo) => (
                  <img key={photo.id} src={thumbSrc(photo)} alt="" />
                ))}
              </div>
              <p className="book-cover-title">{session.user.name}</p>
            </div>
            <p className="fine mt-2">
              Every photo &middot;{" "}
              <a href="/api/book/pdf?part=cover&design=grid" target="_blank" rel="noopener" className="link">
                print file
              </a>
            </p>
          </li>
        </ul>
        <p className="fine mt-4">
          Three covers to choose between{own.length < 12 ? ", drawn here with photos from the game until you have written about enough of your own" : ""}.
        </p>
      </section>

      <section className="mt-16" aria-labelledby="order-heading">
        <Heading id="order-heading" size="lg">
          Order a copy
        </Heading>
        <span className="rule mt-3" aria-hidden />
        <p className="mt-6 text-ink-soft">
          {ready
            ? "You have enough entries. Ordering a printed copy, bound and delivered to your door, is not open yet."
            : `Ordering opens once you have ${BOOK_DAYS} entries: a physical copy, printed, bound and delivered to your door.`}
          {LULU_READY ? " Until then, you can see what a copy of your book as it stands would cost, delivered." : ""}
        </p>
        {LULU_READY ? (
          <QuoteForm levels={SHIPPING_LEVELS} countries={countries()} minPages={MIN_PAGES} sandbox={LULU_SANDBOX} />
        ) : (
          <button type="button" className="btn mt-5" disabled>
            Order your book
          </button>
        )}
      </section>
    </>
  );
}
