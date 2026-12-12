import Link from "next/link";
import { Suspense } from "react";
import { LogoWithMark } from "@/features/brand/Brand";
import { Pronounced } from "@/features/brand/Pronounced";
import { startDailyAction } from "@/features/game/actions";
import { PageNav, type PageId } from "./PageNav";
import { SessionHint } from "./SessionHint";

export { PAGES, PageNav, type PageId } from "./PageNav";

/**
 * The frame of a signed-in page (archive, book builder, ranking): the logo,
 * the pages and the two ways onward down the left, and the page itself in the
 * same column as the home page. On a narrow screen the list sits in a row
 * under the logo.
 */
export function SiteShell({ current, children }: { current: PageId; children: React.ReactNode }) {
  return (
    <>
      {/* These pages are for accounts only, so whoever is reading one is signed in. */}
      <SessionHint signedIn />
      <aside className="fixed top-7 left-8 z-10 hidden min-[1120px]:block">
        <Link href="/" className="block" aria-label="critiq, the front page">
          <LogoWithMark />
        </Link>
        <Pronounced />
        <PageNav current={current} className="mt-8" />
        <div className="rail-nav rail-actions mt-9">
          <form action={startDailyAction}>
            <button type="submit">Write today&rsquo;s photo</button>
          </form>
          <Link href="/account">Your account</Link>
        </div>
      </aside>
      <main className="relative z-[1] mx-auto max-w-[44rem] px-5 pt-8 pb-28 text-[1.2rem] leading-[1.4] sm:pt-14 min-[1120px]:mr-auto min-[1120px]:ml-[max(22rem,calc(50vw_-_22rem))] min-[1120px]:max-w-[min(44rem,calc(100vw_-_33rem))] min-[1120px]:pt-[4.6rem]">
        <div className="mb-10 min-[1120px]:hidden">
          <Link href="/" aria-label="critiq, the front page">
            <LogoWithMark />
          </Link>
          <PageNav current={current} row className="mt-5" />
        </div>
        <Suspense fallback={<div className="h-40 bg-paper-deep" aria-busy="true" />}>{children}</Suspense>
      </main>
    </>
  );
}
