import Link from "next/link";

/**
 * The pages a signed-in writer moves between, as listed down the left.
 * Without an account the home page lists its own sections there instead.
 */
export const PAGES = [
  { id: "home", href: "/", label: "Home" },
  { id: "archive", href: "/archive", label: "Archive" },
  { id: "book", href: "/book", label: "Book builder" },
  { id: "ranking", href: "/ranking", label: "Ranking" },
] as const;

export type PageId = (typeof PAGES)[number]["id"];

/** The list of pages, in the same large type as the home page's list of sections. The page being read is in ink. */
export function PageNav({ current, row = false, className = "" }: { current: PageId; row?: boolean; className?: string }) {
  return (
    <nav aria-label="Pages" className={className}>
      <ul className={`rail-nav ${row ? "rail-nav-row" : ""}`}>
        {PAGES.map((page) => (
          <li key={page.id}>
            <Link href={page.href} aria-current={current === page.id ? "true" : undefined}>
              {page.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
