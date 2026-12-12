import Link from "next/link";
import { cache, Suspense } from "react";
import { LogoWithMark } from "@/features/brand/Brand";
import { BrainRegions } from "@/features/brand/BrainRegions";
import { Pronounced } from "@/features/brand/Pronounced";
import { BOOK_DAYS, BOOK_FORMAT, bookStats } from "@/features/book/book";
import { BookDays, BookSpread } from "@/features/book/BookSpread";
import { Heading } from "@/features/brand/Type";
import { createDocumentAction } from "@/features/documents/actions";
import { getDailyDocument, getReport, listDocuments, wordsInContent } from "@/features/documents/store";
import { WritingList } from "@/features/documents/WritingList";
import { startDailyAction } from "@/features/game/actions";
import { challengeDurationMs, challengeState, countPlayers, settleChallenge } from "@/features/game/challenge";
import { Countdown } from "@/features/game/Countdown";
import { Demo, type DemoScene } from "@/features/demo/Demo";
import { formatFolio, formatGameDay, getPhoto, PHOTOS, thumbSrc } from "@/features/game/daily";
import { Photo } from "@/features/game/Photo";
import { RailNav, type RailItem } from "@/features/game/RailNav";
import { getToday } from "@/features/game/today";
import { PageNav } from "@/features/site/PageNav";
import { AccountChipFallback, HomeNavFallback, RailAccountFallback, SessionHint } from "@/features/site/SessionHint";
import { formatPercent, plural, spellLength } from "@/lib/format";
import { getCurrentUser, getSession } from "@/server/current-user";

/**
 * What sits blurred behind the page: every photo in a square (live), or
 * every photo as a web (kept as a backup). Both are baked images, made by
 * scripts/photos/make-web.mjs and make-mosaic.mjs.
 */
const BACKGROUNDS = { web: "home-web", square: "home-mosaic" } as const;
const HOME_BACKGROUND: keyof typeof BACKGROUNDS = "square";

/**
 * The book section shows how a printed spread looks, with a made-up piece
 * facing a real photo. A writer's own book, and how far along it is, is on
 * the account page.
 */
const EXAMPLE = {
  photo: getPhoto("12") ?? PHOTOS[0],
  title: "Low tide",
  text: "We went at low tide because my brother said you could walk to the island. You couldn\u2019t. We got as far as the third rock before the sand went soft and cold round our ankles, and he stood there pretending it had been the plan all along. I remember the smell more than anything, salt and something rotting sweetly in the weed. Mum was a small shape up on the dunes, waving us back.",
};

/** The sections of the page, as listed down the left. */
const SECTIONS: RailItem[] = [
  { id: "today", label: "Today’s photo" },
  { id: "why", label: "Why write" },
  { id: "how", label: "How it works" },
  { id: "writing", label: "Your writing" },
  { id: "book", label: "Your book" },
];

/** What critiq does, in the order a writer meets it. */
/** How long a challenge lasts, in words. The one number lives in game/clock.ts. */
const LENGTH = spellLength(challengeDurationMs());
/** The same, as a figure for the headline ("3 minutes"), when it is a whole number of minutes. */
const LENGTH_FIGURE = ((ms) => (ms % 60_000 === 0 ? `${ms / 60_000} ${ms === 60_000 ? "minute" : "minutes"}` : LENGTH))(challengeDurationMs());

/** Photos for the moving pictures under each step: a few to spin past, and one (the last) to land on. */
const DEMO_THUMBS = PHOTOS.slice(0, 9).map(thumbSrc);
/** The photos in the archive's moving picture. Their made-up titles are in Demo.tsx, in the same order. */
const ARCHIVE_THUMBS = PHOTOS.slice(0, 12).map(thumbSrc);
/** How many of their pieces someone without an account sees on this page. */
const GUEST_PIECES = 2;

const WHAT_IT_DOES: { title: string; body: React.ReactNode; demo: DemoScene }[] = [
  {
    title: `It puts up one photo a day, and gives you ${LENGTH}.`,
    demo: "photo",
    body: `A new photograph goes up every day at midnight Eastern Time, the same one for everybody. You get one go at it: ${LENGTH}, starting from your first keystroke, and you can finish early. Write whatever it brings up: a story, a memory, something that happened to you, or just the thing in the picture.`,
  },
  {
    title: "It records the writing, not just the result.",
    demo: "record",
    body: "Every keystroke, deletion, undo and jump of the cursor is timestamped and saved to the record as you write. You are free to fix typos and rewrite as much as you like, and every fix is recorded too. What cannot change is the record itself: once something is in it, nobody, not even you, can edit it or delete it.",
  },
  {
    title: "It marks anything pasted, for good.",
    demo: "paste",
    body: (
      <>
        Text that arrives by paste or by drag is <span className="pasted-swatch">highlighted like this</span>, and no formatting, shortcut or cut-and-paste will
        take the highlight off. Only the letters you type yourself come out clean.
      </>
    ),
  },
  {
    title: "It notices when you leave.",
    demo: "leave",
    body: `Switching to another tab or window is recorded, along with how long you were away. In the daily challenge that breaks the rules and costs you points, so stay on the page for your ${LENGTH}. On a blank page, it is only noted.`,
  },
  {
    title: "It scores the piece, out of 100.",
    demo: "score",
    body: (
      <>
        Points come from how steadily you wrote, whether you went back and reworked things, whether you reached an ending, the range of your words, whether the
        photo made it into the writing, and how different your piece is from everyone else&rsquo;s on the same photo.{" "}
        <strong className="font-bold text-ink">Nothing is graded by AI:</strong> every part is counted from your text and from the record of you writing it.
        Pasting anything, or leaving the page, cuts the score in half or worse.
      </>
    ),
  },
  {
    title: "It plays the whole thing back.",
    demo: "wrapped",
    body: `When the clock stops, your results unfold one screen at a time, like a Spotify Wrapped for a single piece: your opening line, your words, your rhythm across the ${LENGTH}, the rarest word you used, how different you were from everyone else, and last of all your score. Then you can watch your piece being written all over again, at up to 16 times the speed, and send the link to anyone.`,
  },
];

export default function HomePage() {
  return (
    <>
      {/* Every photo in the game, blurred, behind the page. */}
      <div className={BACKGROUNDS[HOME_BACKGROUND]} aria-hidden />

      {/* On wide screens: the logo, the sections and the two ways to start, stacked large down the left. */}
      <aside className="fixed top-7 left-8 z-10 hidden min-[1120px]:block">
        <a href="#top" className="block" aria-label="critiq, back to the top">
          <LogoWithMark />
        </a>
        <Pronounced />
        <Suspense fallback={<HomeNavFallback className="mt-8" guest={<RailNav items={SECTIONS} className="mt-8" />} />}>
          <HomeNav className="mt-8" />
        </Suspense>
        <div className="rail-nav rail-actions mt-9">
          <form action={startDailyAction}>
            <button type="submit">Write today&rsquo;s photo</button>
          </form>
          <Suspense fallback={<RailAccountFallback />}>
            <RailAccount />
          </Suspense>
        </div>
      </aside>
      <div className="day-stamp fixed top-7 right-8 z-10 hidden text-right min-[1120px]:block">
        <Suspense fallback={null}>
          <DayStamp />
        </Suspense>
      </div>

      <Suspense fallback={<AccountChipFallback />}>
        <AccountNudge />
      </Suspense>

      <main
        id="top"
        className="relative z-[1] mx-auto max-w-[44rem] px-5 pt-8 pb-28 text-[1.2rem] leading-[1.4] sm:pt-14 min-[1120px]:mr-auto min-[1120px]:ml-[max(22rem,calc(50vw_-_22rem))] min-[1120px]:max-w-[min(44rem,calc(100vw_-_33rem))] min-[1120px]:pt-[4.6rem]"
      >
        <header>
          <div className="min-[1120px]:hidden">
            <LogoWithMark />
            <Pronounced />
            <Suspense fallback={<HomeNavFallback row className="mt-5" guest={<RailNav items={SECTIONS} row className="mt-5" />} />}>
              <HomeNav row className="mt-5" />
            </Suspense>
          </div>
          <Heading as="h1" size="xl" className="mt-10 min-[1120px]:mt-0">
            Everyone gets the same photo & you get {LENGTH_FIGURE} to write what you feel.
          </Heading>
          <div className="lift mt-6">
            <p className="text-[1.3rem] leading-[1.22] tracking-[-0.055em] text-ink sm:text-[1.55rem]">
              <span className="wordmark">critiq</span> is a daily creative writing game. Every 24 hours a new photograph goes up, the same one for everybody,
              and you get {LENGTH} to write about it in your own words: a story, a memory, a feeling it gives you, or anything else at all; your creativity is
              the only ceiling.
            </p>
            <p className="mt-5 text-[1.3rem] leading-[1.22] tracking-[-0.055em] text-ink sm:text-[1.55rem]">
              From your first keystroke, everything is on the record: every letter, every deletion, every pause and second thought, timestamped and locked into
              a log that nothing can be edited out of. Paste a single word and it is marked for good. Leave the page and the record shows when, and for how
              long. Then the piece is scored out of 100, and anyone you share it with can replay it being written. No prompts, no shortcuts, no machine to
              finish your sentences. This is writing the way it was before AI, when all you had to go on was your own critical thinking.
            </p>
          </div>
        </header>

        <section id="today" className="mt-14 scroll-mt-8" aria-labelledby="today-heading">
          <Suspense fallback={<TodaySkeleton />}>
            <Today />
          </Suspense>
        </section>

        <section id="why" className="mt-20 scroll-mt-8" aria-labelledby="why-heading">
          <p className="label">Why write</p>
          <Heading id="why-heading" size="lg" className="mt-2">
            A full-brain workout
          </Heading>
          <span className="rule mt-3" aria-hidden />
          <BrainRegions
            intro={
              <p className="leading-[1.4] text-ink">
                Creative writing acts like a full-brain workout that builds neural connections, sharpens memory, and helps regulate stress and emotions, often
                starting with just 3 to 5 minutes of daily practice.
              </p>
            }
          />
          <p className="fine mt-5">
            Each region is drawn where it sits in the brain, as if the brain were glass. A new one lights up every 5 seconds; choose a name to jump to it.
          </p>
        </section>

        <section id="how" className="mt-20 scroll-mt-8" aria-labelledby="how-heading">
          <p className="label">How it works</p>
          <Heading id="how-heading" size="lg" className="mt-2">
            What <span className="wordmark">critiq</span> does
          </Heading>
          <span className="rule mt-3" aria-hidden />
          <ol className="how-list mt-2">
            {WHAT_IT_DOES.map((item, i) => (
              <li key={item.title}>
                <div className="how-item">
                  <span className="head head-sm text-ink-faint" aria-hidden>
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <div>
                    <Heading as="h3" size="sm">
                      {item.title}
                    </Heading>
                    <p className="mt-1 leading-[1.4] text-ink-soft">{item.body}</p>
                  </div>
                </div>
                {/* The step acted out, under its paragraph. Outside the block that lifts, so pointing at the step never moves it. */}
                <div className="how-demo">
                  <Demo scene={item.demo} thumbs={DEMO_THUMBS} />
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section id="writing" className="mt-20 scroll-mt-8" aria-labelledby="writing-heading">
          <Heading id="writing-heading" size="lg">
            Your writing
          </Heading>
          <span className="rule rule-heavy mt-3" aria-hidden />
          <Suspense fallback={<ListSkeleton />}>
            <DocumentList />
          </Suspense>
        </section>

        <section id="book" className="mt-20 scroll-mt-8" aria-labelledby="book-heading">
          <p className="label">Your book</p>
          <Heading id="book-heading" size="lg" className="mt-2">
            {BOOK_DAYS} entries, one book
          </Heading>
          <span className="rule mt-3" aria-hidden />
          <div className="lift mt-6">
            <p className="text-ink">
              <span className="wordmark">critiq</span> gives you the ability to bring your stories to life in a book authored by you: a physical copy, printed,
              bound and delivered to your door.
            </p>
            <p className="mt-4 text-ink-soft">Unlocks after {BOOK_DAYS} entries are made.</p>
          </div>
          <Suspense fallback={<div className="mt-7 h-16" aria-busy="true" />}>
            <BookCount />
          </Suspense>
          <figure className="mt-9">
            <Suspense fallback={<BookSpread photo={EXAMPLE.photo} folio="" title={EXAMPLE.title} text={EXAMPLE.text} />}>
              <ExampleSpread />
            </Suspense>
            <figcaption className="fine mt-3 flex flex-wrap justify-between gap-x-4 gap-y-1">
              <span>An example spread, at {BOOK_FORMAT.name}. In yours, the photos are the ones you wrote about, and every word is yours.</span>
              <Suspense fallback={null}>
                <BookLink />
              </Suspense>
            </figcaption>
          </figure>
        </section>

        <footer className="fine mt-20 border-t-2 border-line pt-4">
          <p>
            {PHOTOS.length} photographs, all from{" "}
            <a href="https://unsplash.com" target="_blank" rel="noopener noreferrer" className="link">
              Unsplash
            </a>
            .
          </p>
          <div className="mt-3 flex justify-between gap-4 min-[1120px]:hidden">
            <form action={createDocumentAction}>
              <button type="submit" className="link">
                ← a blank page
              </button>
            </form>
            <form action={startDailyAction}>
              <button type="submit" className="link">
                → write today&rsquo;s photo
              </button>
            </form>
          </div>
        </footer>
      </main>
    </>
  );
}

/**
 * Down the left: with an account, the pages (Home, Archive, Book builder,
 * Ranking); without one, this page's own sections.
 */
async function HomeNav({ row = false, className }: { row?: boolean; className?: string }) {
  return (await getSession()) ? <PageNav current="home" row={row} className={className} /> : <RailNav items={SECTIONS} row={row} className={className} />;
}

/** Top-right corner: which day it is, which photo, and how long until the next. */
async function DayStamp() {
  const today = await getToday();
  return (
    <>
      <p>{formatGameDay(today.key)}</p>
      <p>
        photo no. {today.number} of {today.total}
      </p>
      <p>
        next in <Countdown initialMs={today.msLeft} />
      </p>
    </>
  );
}

/** Today's photo, and the way into today's piece. */
async function Today() {
  const today = await getToday();
  const user = await getCurrentUser();
  const [piece, players] = await Promise.all([getDailyDocument(user.id, today.key), countPlayers(today.key)]);
  const challenge = piece?.challenge ? await settleChallenge(piece.challenge) : null;
  const state = challenge ? challengeState(challenge, today.now) : null;
  // A piece from before the timed challenge existed: untimed, as it always was.
  const untimed = piece && !challenge ? await getReport(piece) : null;
  // Until today's piece is begun the photo is kept blurred, and the way in sits on top of it.
  const veiled = !piece || (!!state && !state.started);
  const go = (
    <form action={startDailyAction}>
      <button type="submit" className="btn btn-go">
        {state?.overdue ? "See how you did" : state?.started ? "Back to your piece" : untimed && untimed.chars.total > 0 ? "Keep writing" : "Start writing"}
      </button>
    </form>
  );

  return (
    <>
      <div className="flex flex-col gap-x-4 gap-y-1 sm:flex-row sm:items-end sm:justify-between">
        <Heading id="today-heading" size="lg" className="min-w-0 flex-1">
          Today&rsquo;s photo
        </Heading>
        <p className="fine shrink-0 sm:pb-1.5 sm:text-right">
          no. {today.number} of {today.total}
          <span className="min-[1120px]:hidden">
            {" "}
            · next in <Countdown initialMs={today.msLeft} />
          </span>
        </p>
      </div>
      <span className="rule rule-heavy mt-3" aria-hidden />

      {veiled ? (
        <div className="photo-veil mt-7">
          <Photo photo={today.photo} alt="Today's photograph, blurred until you start writing" priority />
          <div className="photo-veil-go">{go}</div>
        </div>
      ) : (
        <Photo photo={today.photo} alt="Today's photograph to write about" priority className="mt-7" />
      )}
      <p className="fine mt-3 flex flex-wrap justify-between gap-x-4 gap-y-1">
        <span>
          {players === 0
            ? "Nobody has played today yet. Be the first."
            : players === 1
              ? "1 person has played today."
              : `${players.toLocaleString("en-US")} people have played today.`}
        </span>
        <span>
          next photo in <Countdown initialMs={today.msLeft} />
        </span>
      </p>

      {state?.completed && piece ? (
        <>
          <p className="mt-5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[1rem] text-ink">
            <span className="font-bold">Your piece today</span>
            <span aria-hidden>·</span>
            {plural(wordsInContent(piece.content), "word")}
            <span aria-hidden>·</span>
            score {state.score ?? 0} / 100
          </p>
          <p className="mt-2 leading-[1.4] text-ink-soft">
            That was today&rsquo;s go. Each photo gets one try, and the next one arrives at midnight Eastern Time.
          </p>
          <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-3">
            <Link href={`/d/${piece.id}/results`} className="btn btn-go">
              See your results
            </Link>
            <Link href={`/v/${piece.shareId}`} className="link text-[1rem]">
              → read the piece
            </Link>
          </div>
        </>
      ) : (
        <>
          {untimed ? (
            <p className="lift mt-5 leading-[1.4] text-ink-soft">
              This piece was begun before the timed challenge existed, so it stays open, untimed and unscored. The challenge starts with the next photo.
            </p>
          ) : null}
          {untimed && piece && untimed.chars.total > 0 ? (
            <p className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-[1rem] text-ink">
              <span className="font-bold">Your piece today</span>
              <span aria-hidden>·</span>
              {plural(wordsInContent(piece.content), "word")}
              <span aria-hidden>·</span>
              {formatPercent(untimed.chars.typedPct)} typed
            </p>
          ) : null}
          <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-3">
            {veiled ? null : go}
            {state?.started && !state.overdue ? <p className="fine">The clock is running.</p> : null}
            {untimed && piece && untimed.chars.total > 0 ? (
              <Link href={`/v/${piece.shareId}`} className="link text-[1rem]">
                → see the record
              </Link>
            ) : null}
          </div>
        </>
      )}
    </>
  );
}

function TodaySkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading today's photo">
      <div className="h-9 w-1/2 bg-paper-deep" />
      <div className="mt-10 aspect-[3/2] border border-frame bg-paper-deep" />
    </div>
  );
}

/** This writer's pieces, fetched once per request for every part of the page that lists them. */
const myDocuments = cache(async () => listDocuments((await getCurrentUser()).id));

/**
 * With an account: every piece. Without one: the three latest and a way to
 * the rest, then the archive acted out, and what an account adds.
 */
async function DocumentList() {
  const [docs, session] = await Promise.all([myDocuments(), getSession()]);
  const empty = <p className="py-9 text-ink-soft">Nothing here yet. Start with today&rsquo;s photo and the piece will be kept here, with its record.</p>;

  if (session) return docs.length === 0 ? empty : <WritingList docs={docs} className="mt-3" />;

  return (
    <>
      {docs.length === 0 ? empty : <WritingList docs={docs.slice(0, GUEST_PIECES)} className="mt-3" />}
      {docs.length > GUEST_PIECES ? (
        <Link href="/account" className="writing-more" aria-label={`See all ${docs.length} of your pieces: make an account`}>
          &hellip;more
        </Link>
      ) : null}
      <div className="writing-demo">
        <Heading as="h3" size="sm">
          Organize your writing archive
        </Heading>
        <div className="mt-3">
          <Demo scene="archive" thumbs={ARCHIVE_THUMBS} />
        </div>
      </div>
      <div className="lift mt-6">
        <p className="text-ink">
          To access every way of organizing your writing, and to make sure all your progress is saved,{" "}
          <Link href="/account" className="link">
            create an account
          </Link>
          .
        </p>
        <p className="mt-4 text-ink-soft">
          An account opens up the rest of critiq: your full archive as a grid, a mind map, a list or a calendar, your worldwide ranking from your average score
          over your last 10 pieces, your writing kept safe on any device, and your progress toward your book.
        </p>
      </div>
    </>
  );
}

function ListSkeleton() {
  return (
    <div className="mt-3 space-y-2" aria-busy="true" aria-label="Loading your writing">
      {[0, 1].map((i) => (
        <div key={i} className="h-14 bg-paper-deep" />
      ))}
    </div>
  );
}

/**
 * Bottom left: until there is an account, a prompt to make one that gives a
 * little shake every few seconds. Once signed in, just who you are.
 */
async function AccountNudge() {
  const session = await getSession();
  return (
    <>
      <SessionHint signedIn={Boolean(session)} name={session?.user.name} />
      {session ? (
        <Link href="/account" className="account-chip">
          Signed in as {session.user.name}
        </Link>
      ) : (
        <Link href="/account" className="account-nudge">
          Create an account to save your progress!
        </Link>
      )}
    </>
  );
}

/**
 * Down the left, under "Write today's photo": "Log in" (straight to the
 * sign-in form) until there is an account, then the way to it.
 */
async function RailAccount() {
  const session = await getSession();
  return session ? <Link href="/account">Your account</Link> : <Link href="/account?mode=sign-in">Log in</Link>;
}

/** This writer's entries so far, as the line and the 30 squares, the same as on the account page. */
async function BookCount() {
  const written = (await myDocuments()).filter((d) => d.gameDay && d.words > 0);
  const { days } = bookStats(written.map((d) => ({ gameDay: d.gameDay!, words: d.words, chars: d.chars, pastedPct: d.pastedPct })));
  return <BookDays days={days} className="mt-7" />;
}

/** The example spread, dated today at the foot of its page, so it always reads as a page written today. */
async function ExampleSpread() {
  const today = await getToday();
  return <BookSpread photo={EXAMPLE.photo} folio={formatFolio(today.key)} title={EXAMPLE.title} text={EXAMPLE.text} />;
}

/** Under the example: where to see your own book's progress, or how to start one. */
async function BookLink() {
  const session = await getSession();
  return session ? (
    <Link href="/book" className="link">
      &rarr; see how far along yours is
    </Link>
  ) : (
    <Link href="/account" className="link">
      &rarr; make an account to start yours
    </Link>
  );
}
