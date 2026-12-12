/* eslint-disable @next/next/no-img-element -- small photos inside drawn covers */
import { redirect } from "next/navigation";
import { coverAction } from "@/features/book/actions";
import { BOOK_DAYS, bookStats, COVER_DESIGNS, COVER_NAMES, type CoverDesign } from "@/features/book/book";
import { BookPieces } from "@/features/book/BookPieces";
import { BookProgress, BookSpread } from "@/features/book/BookSpread";
import { bookEntries, chosenCover } from "@/features/book/entries.server";
import { PendingButton } from "@/features/book/PendingButton";
import { Step, StepIndex } from "@/features/book/Steps";
import { Heading } from "@/features/brand/Type";
import { pieceTitle } from "@/features/documents/WritingList";
import { formatGameDay, getPhoto, PHOTOS, thumbSrc, type GamePhoto } from "@/features/game/daily";
import { getToday } from "@/features/game/today";
import { countries } from "@/features/lulu/countries";
import { DeliveryForm } from "@/features/lulu/DeliveryForm";
import { SiteShell } from "@/features/site/SiteNav";
import { getCurrentUser, getSession } from "@/server/current-user";
import { LULU_READY, LULU_SANDBOX, MIN_PAGES } from "@/server/lulu";

export const metadata = { title: "Book builder · critiq" };

export default function BookPage() {
  return (
    <SiteShell current="book">
      <BookBuilder />
    </SiteShell>
  );
}

/**
 * The book builder, as one path down the page: tidy and choose the pieces,
 * pick a cover, look the pages over, say where it goes and see the price,
 * then pay. With Lulu's keys set (src/server/lulu.ts) it prices a printed
 * copy; paying for one, and so ordering, is not built yet.
 */
async function BookBuilder() {
  const session = await getSession();
  if (!session) redirect("/account");
  const writer = await getCurrentUser();
  const [{ entries, choosing }, picked, today] = await Promise.all([bookEntries(writer.id), chosenCover(writer.id), getToday()]);
  // The pieces that will be printed, newest first.
  const written = entries.filter((e) => e.inBook).reverse();
  const stats = bookStats(written.map((d) => ({ gameDay: d.gameDay, words: d.words, chars: d.chars, pastedPct: d.pastedPct })));
  const latest = written.find((d) => getPhoto(d.photoId));
  // The writer's own photos, newest first, filled out with others from the game until there are enough to draw a cover with.
  const own = written.map((d) => getPhoto(d.photoId)).filter((p): p is GamePhoto => Boolean(p));
  const photos = [...new Set([...own, ...PHOTOS])].slice(0, 12);
  const ready = stats.days >= BOOK_DAYS;
  const cover = picked ?? "photo";
  const untidy = entries.filter((e) => e.notes.length).length;

  const steps = [
    {
      id: "pieces",
      name: "Pieces",
      status: !entries.length ? "None yet" : untidy ? `${untidy} to tidy` : choosing ? `${written.length} of ${BOOK_DAYS} chosen` : "All clean",
      done: entries.length > 0 && untidy === 0,
    },
    { id: "cover", name: "Cover", status: picked ? COVER_NAMES[cover] : "Pick one", done: Boolean(picked) },
    { id: "pages", name: "Pages", status: `${Math.max(stats.pages, MIN_PAGES)} pages`, done: ready },
    { id: "delivery", name: "Delivery", status: LULU_READY ? "See the price" : "Not open yet", done: false },
    { id: "pay", name: "Pay", status: "Not open yet", done: false },
  ];

  const covers: Record<CoverDesign, React.ReactNode> = {
    photo: (
      <div className="book-cover book-cover-photo" aria-hidden>
        <img src={thumbSrc(photos[0])} alt="" />
        <p className="book-cover-title">{session.user.name}</p>
        <p className="book-cover-sub">Thirty photographs, thirty pieces</p>
      </div>
    ),
    type: (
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
    ),
    grid: (
      <div className="book-cover book-cover-grid" aria-hidden>
        <div>
          {photos.map((photo) => (
            <img key={photo.id} src={thumbSrc(photo)} alt="" />
          ))}
        </div>
        <p className="book-cover-title">{session.user.name}</p>
      </div>
    ),
  };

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
      <div className="mt-10">
        <StepIndex steps={steps} />
      </div>

      <Step n={1} id="pieces" title="Your pieces">
        {entries.length ? (
          <BookPieces entries={entries} choosing={choosing} />
        ) : (
          <p className="mt-6 text-ink-soft">Nothing written yet. Each piece you write is listed here, ready to be tidied for print.</p>
        )}
      </Step>

      <Step n={2} id="cover" title="Your cover">
        <ul className="book-covers mt-7">
          {COVER_DESIGNS.map((design) => (
            <li key={design} data-chosen={picked === design ? "true" : undefined}>
              {covers[design]}
              <div className="book-cover-pick">
                <span>{COVER_NAMES[design]}</span>
                {picked === design ? (
                  <span className="book-cover-chosen">Your cover</span>
                ) : (
                  <form action={coverAction.bind(null, design)}>
                    <PendingButton busy="Choosing…" className="quiet-btn">
                      Choose
                    </PendingButton>
                  </form>
                )}
              </div>
            </li>
          ))}
        </ul>
        {own.length < 12 ? <p className="fine mt-4">Drawn here with photos from the game until you have written about enough of your own.</p> : null}
      </Step>

      <Step n={3} id="pages" title="Look it over">
        <div className="mt-7">
          {latest ? (
            <BookSpread
              photo={getPhoto(latest.photoId)!}
              folio={formatGameDay(latest.gameDay)}
              title={pieceTitle(latest)}
              text={latest.bookText.slice(0, 420)}
            />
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
          {latest ? "Your latest spread, as it will be printed." : "Your first spread will look like this."} The whole book, exactly as the printer gets it:{" "}
          <a href="/api/book/pdf?part=interior" target="_blank" rel="noopener" className="link">
            every page
          </a>{" "}
          and{" "}
          <a href={`/api/book/pdf?part=cover&design=${cover}`} target="_blank" rel="noopener" className="link">
            the cover
          </a>
          .
        </p>
      </Step>

      <Step n={4} id="delivery" title="Shipping address">
        <p className="mt-6 text-ink-soft">
          {LULU_READY
            ? "Say where the book should be sent to see how it can get there and what one copy costs, printed, bound and delivered."
            : "Here you will say where the book should be sent, and see what one copy costs delivered."}
        </p>
        {LULU_READY ? <DeliveryForm countries={countries()} minPages={MIN_PAGES} sandbox={LULU_SANDBOX} /> : null}
      </Step>

      <Step n={5} id="pay" title="Pay">
        <p className="mt-6 text-ink-soft">
          {ready
            ? "You have enough entries. Paying is not open yet; when it is, you pay here and the book is printed and sent to the address above."
            : `Ordering opens once you have ${BOOK_DAYS} entries. You pay here, and the book is printed and sent to the address above.`}
        </p>
        <button type="button" className="btn mt-5" disabled>
          Pay and order
        </button>
      </Step>
    </>
  );
}
