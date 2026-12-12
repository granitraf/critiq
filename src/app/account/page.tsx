import Link from "next/link";
import { Suspense } from "react";
import { googleAction, signOutAction } from "@/features/account/actions";
import { EmailForm } from "@/features/account/EmailForm";
import { Logo } from "@/features/brand/Brand";
import { Heading } from "@/features/brand/Type";
import { Archive, toView, ViewTabs } from "@/features/archive/Archive";
import { BOOK_DAYS, bookStats } from "@/features/book/book";
import { BookProgress, BookSpread } from "@/features/book/BookSpread";
import { listDocuments } from "@/features/documents/store";
import { pieceTitle } from "@/features/documents/WritingList";
import { formatGameDay, getPhoto } from "@/features/game/daily";
import { getToday } from "@/features/game/today";
import { GOOGLE_SIGN_IN, MIN_PASSWORD } from "@/server/auth";
import { getCurrentUser, getSession } from "@/server/current-user";

export const metadata = { title: "Your account · critiq" };

type Search = Promise<{ welcome?: string; view?: string; mode?: string }>;

export default function AccountPage({ searchParams }: { searchParams: Search }) {
  return (
    <main className="mx-auto max-w-[44rem] px-5 pt-8 pb-28 text-[1.2rem] leading-[1.4] sm:pt-14">
      <Link href="/" aria-label="critiq, the front page">
        <Logo size="lg" />
      </Link>
      <Suspense fallback={<div className="mt-12 h-40 bg-paper-deep" aria-busy="true" />}>
        <Account searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Account({ searchParams }: { searchParams: Search }) {
  const session = await getSession();
  if (!session) return <SignUp logIn={(await searchParams).mode === "sign-in"} />;

  const writer = await getCurrentUser();
  const [docs, today, search] = await Promise.all([listDocuments(writer.id), getToday(), searchParams]);
  const written = docs.filter((d) => d.gameDay && d.words > 0);
  const stats = bookStats(written.map((d) => ({ gameDay: d.gameDay!, words: d.words, chars: d.chars, pastedPct: d.pastedPct })));
  const latest = written.find((d) => getPhoto(d.photoId));
  const view = toView(search.view);

  return (
    <>
      <Heading as="h1" size="xl" className="mt-12">
        {search.welcome === "1" ? "You’re in. Your writing is saved." : "Your account"}
      </Heading>
      <p className="lift mt-6 text-ink">
        Signed in as <strong className="font-medium">{session.user.name}</strong> ({session.user.email}). Everything you write is kept with your account, so it
        is there on any device you sign in on.
      </p>
      <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3">
        <Link href="/" className="btn btn-go">
          Back to writing
        </Link>
        <form action={signOutAction}>
          <button type="submit" className="link">
            Sign out
          </button>
        </form>
      </div>

      <section id="book" className="mt-20 scroll-mt-8" aria-labelledby="book-heading">
        <p className="label">Your book</p>
        <Heading id="book-heading" size="lg" className="mt-2">
          {stats.days >= BOOK_DAYS ? "Enough for your book" : `${Math.min(stats.days, BOOK_DAYS)} of ${BOOK_DAYS} entries`}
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
        <p className="fine mt-3">{latest ? "Your latest spread, as it will be printed." : "Your first spread will look like this."}</p>
        <div className="mt-6">
          <BookProgress stats={stats} />
        </div>
      </section>

      <section id="archive" className="mt-20 scroll-mt-8" aria-labelledby="archive-heading">
        <p className="label">Archive</p>
        <Heading id="archive-heading" size="lg" className="mt-2">
          Everything you have written
        </Heading>
        <span className="rule rule-heavy mt-3" aria-hidden />
        <ViewTabs current={view} />
        <Archive docs={docs} view={view} />
      </section>
    </>
  );
}

/** Signed out: make an account, or (from "Log in", `?mode=sign-in`) sign back in to one. */
function SignUp({ logIn }: { logIn: boolean }) {
  return (
    <div className="max-w-[36rem]">
      <Heading as="h1" size="xl" className="mt-12">
        {logIn ? "Welcome back." : "Save your progress."}
      </Heading>
      <p className="lift mt-6 text-ink">
        {logIn
          ? "Log in to pick up where you left off: your writing, your archive and your book, on whatever device you are on. Anything you have written in this browser since comes with you."
          : "Right now your pieces live in this browser only. Make an account and they are kept with you: on your phone, on another computer, and toward your book. Everything you have written here so far comes with you."}
      </p>
      {GOOGLE_SIGN_IN ? (
        <>
          <form action={googleAction} className="mt-8">
            <button type="submit" className="btn w-full">
              Continue with Google
            </button>
          </form>
          <p className="label mt-8">Or with your email</p>
        </>
      ) : null}
      <div className={GOOGLE_SIGN_IN ? "mt-3" : "mt-9"}>
        <EmailForm minPassword={MIN_PASSWORD} start={logIn ? "sign-in" : "sign-up"} />
      </div>
    </div>
  );
}
