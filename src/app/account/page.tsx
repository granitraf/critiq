import Link from "next/link";
import { Suspense } from "react";
import { googleAction, signOutAction } from "@/features/account/actions";
import { EmailForm } from "@/features/account/EmailForm";
import { Logo } from "@/features/brand/Brand";
import { Heading } from "@/features/brand/Type";
import { PAGES } from "@/features/site/SiteNav";
import { GOOGLE_SIGN_IN, MIN_PASSWORD } from "@/server/auth";
import { getCurrentUser, getSession } from "@/server/current-user";

export const metadata = { title: "Your account · critiq" };

type Search = Promise<{ welcome?: string; mode?: string }>;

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

  // Asking for the writer links this browser's pieces to the account the first time it is seen.
  await getCurrentUser();
  const search = await searchParams;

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
      <ul className="rail-nav mt-14">
        {PAGES.filter((page) => page.id !== "home").map((page) => (
          <li key={page.id}>
            <Link href={page.href}>{page.label}</Link>
          </li>
        ))}
      </ul>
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
