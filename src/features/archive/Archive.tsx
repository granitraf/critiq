import Image from "next/image";
import Link from "next/link";
import type { DocumentSummary } from "@/features/documents/store";
import { pieceDay, pieceHref, pieceTitle, WritingList } from "@/features/documents/WritingList";
import { getPhoto, thumbSrc } from "@/features/game/daily";
import { layoutWeb, linkByTerms } from "@/features/web/graph";
import { plural } from "@/lib/format";
import { pieceTerms } from "./terms";
import type { ViewId } from "./views";

/**
 * A writer's archive, to be looked at several ways: as rows, as a square of
 * photos, as a web of pieces joined by the words they share, or as a calendar.
 * Each view is drawn here, on the server; src/features/archive/ArchiveViews.tsx
 * shows one at a time. With nothing written yet each view still shows its own
 * shape, empty, so the tabs can be tried from the first day.
 *
 * `today` is the game day ("2026-12-12"): the month an empty calendar shows.
 */
export function archiveViews(docs: DocumentSummary[], today: string): Record<ViewId, React.ReactNode> {
  return {
    list: docs.length ? (
      <WritingList docs={docs} className="mt-3" />
    ) : (
      <p className="py-9 text-ink-soft">Nothing here yet. Your pieces will be listed here, newest first, as you write them.</p>
    ),
    square: docs.length ? <SquareView docs={docs} /> : <EmptySquare />,
    web: docs.length ? <WebView docs={docs} /> : <EmptyWeb />,
    calendar: <CalendarView docs={docs} today={today} />,
  };
}

function EmptySquare() {
  return (
    <>
      <ul className="archive-square mt-5" aria-hidden>
        {Array.from({ length: 8 }, (_, i) => (
          <li key={i} className="p-[0.6rem]">
            <div className="aspect-square bg-paper-deep" />
          </li>
        ))}
      </ul>
      <p className="mt-2 text-ink-soft">Nothing here yet. Each piece you write takes a square, with its photo.</p>
    </>
  );
}

function EmptyWeb() {
  return (
    <div className="mt-5 grid h-[22rem] place-items-center bg-paper-deep px-6 text-center text-ink-soft">
      <p>Nothing here yet. Your pieces will be joined here by the words they share.</p>
    </div>
  );
}

/* ---- Square: every piece as a square photo, in a grid ------------------------------ */

function SquareView({ docs }: { docs: DocumentSummary[] }) {
  return (
    <ul className="archive-square mt-5">
      {docs.map((doc) => {
        const photo = getPhoto(doc.photoId);
        return (
          <li key={doc.id}>
            <Link href={pieceHref(doc)} className="square-tile">
              {photo ? (
                <Image src={thumbSrc(photo)} alt="" width={360} height={240} unoptimized className="square-picture" />
              ) : (
                <span className="square-picture square-blank">{doc.opening.trim() || "Blank page"}</span>
              )}
              <span className="square-title">{pieceTitle(doc)}</span>
              <span className="square-meta">
                {pieceDay(doc)}
                {doc.words > 0 ? ` · ${plural(doc.words, "word")}` : ""}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/* ---- Web: pieces joined by the words they share ------------------------------------- */

/** The canvas, in its own units; the drawing scales to the column. */
const WEB_WIDTH = 960;
const CARD = { w: 144, header: 22, pad: 4, picture: 90 };
const CARD_H = CARD.header + CARD.picture + CARD.pad * 2;
/** Room under each card for its day. */
const CARD_FOOT = 20;
/** Past this many, the web is drawn from the latest pieces only. */
const WEB_MAX = 80;

function WebView({ docs }: { docs: DocumentSummary[] }) {
  const pieces = docs.slice(0, WEB_MAX);
  const terms = pieces.map(pieceTerms);
  const edges = linkByTerms(
    terms.map((t) => [...t.keys()]),
    2,
  );
  const height = pieces.length <= 3 ? 360 : pieces.length <= 8 ? 520 : pieces.length <= 24 ? 680 : 860;
  const centres = layoutWeb(
    pieces.map(() => ({ w: CARD.w, h: CARD_H + CARD_FOOT })),
    edges,
    { width: WEB_WIDTH, height, margin: 12, gap: 44, seed: 3 },
  );
  // A link is named with the word as one of its two pieces wrote it.
  const label = (a: number, b: number, key: string) => terms[a].get(key) ?? terms[b].get(key) ?? key;

  return (
    <div className="archive-web mt-5">
      <svg viewBox={`0 0 ${WEB_WIDTH} ${height}`} role="img" aria-label={`Your ${plural(pieces.length, "piece")}, joined by the words they share`}>
        <g className="web-links">
          {edges.map(({ a, b }) => (
            <line key={`${a}-${b}`} x1={centres[a].x} y1={centres[a].y} x2={centres[b].x} y2={centres[b].y} />
          ))}
        </g>
        <g className="web-link-labels">
          {edges.map(({ a, b, label: key }) => {
            const word = label(a, b, key);
            const x = (centres[a].x + centres[b].x) / 2;
            const y = (centres[a].y + centres[b].y) / 2;
            const w = word.length * 7 + 10;
            return (
              <g key={`${a}-${b}`}>
                <rect x={x - w / 2} y={y - 9} width={w} height={18} />
                <text x={x} y={y + 4.5}>
                  {word}
                </text>
              </g>
            );
          })}
        </g>
        {pieces.map((doc, i) => {
          const photo = getPhoto(doc.photoId);
          const x = centres[i].x - CARD.w / 2;
          const y = centres[i].y - (CARD_H + CARD_FOOT) / 2;
          const title = pieceTitle(doc);
          return (
            <a key={doc.id} href={pieceHref(doc)} className="web-card">
              <title>{`${title}, ${pieceDay(doc)}`}</title>
              <g transform={`translate(${x} ${y})`}>
                <g className="web-card-body">
                  <rect className="web-card-frame" width={CARD.w} height={CARD_H} />
                  <rect className="web-card-header" width={CARD.w} height={CARD.header} />
                  <rect className="web-card-icon" x={6} y={7} width={8} height={8} />
                  <text className="web-card-title" x={19} y={15}>
                    {title.length > 18 ? `${title.slice(0, 17)}…` : title}
                  </text>
                  {photo ? (
                    <image
                      href={thumbSrc(photo)}
                      x={CARD.pad}
                      y={CARD.header + CARD.pad}
                      width={CARD.w - CARD.pad * 2}
                      height={CARD.picture}
                      preserveAspectRatio="xMidYMid slice"
                    />
                  ) : (
                    <>
                      <rect className="web-card-blank" x={CARD.pad} y={CARD.header + CARD.pad} width={CARD.w - CARD.pad * 2} height={CARD.picture} />
                      <text className="web-card-blank-text" x={CARD.w / 2} y={CARD.header + CARD.pad + CARD.picture / 2 + 5}>
                        blank page
                      </text>
                    </>
                  )}
                  <rect
                    className="web-card-day-ground"
                    x={CARD.w / 2 - (pieceDay(doc).length * 6.4 + 10) / 2}
                    y={CARD_H + 2}
                    width={pieceDay(doc).length * 6.4 + 10}
                    height={17}
                  />
                  <text className="web-card-day" x={CARD.w / 2} y={CARD_H + 15}>
                    {pieceDay(doc)}
                  </text>
                </g>
              </g>
            </a>
          );
        })}
      </svg>
      {docs.length > WEB_MAX ? <p className="fine mt-2">Your latest {WEB_MAX} pieces. The list and the calendar have all of them.</p> : null}
    </div>
  );
}

/* ---- Calendar: a month at a time, each written day showing its photo ------------------- */

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** "2026-12-12": the day a piece belongs to. */
const dateOf = (doc: DocumentSummary) => doc.gameDay ?? doc.updatedAt.toISOString().slice(0, 10);

function CalendarView({ docs, today }: { docs: DocumentSummary[]; today: string }) {
  // One piece per day: the photo piece if there is one.
  const byDay = new Map<string, DocumentSummary[]>();
  for (const doc of docs) byDay.set(dateOf(doc), [...(byDay.get(dateOf(doc)) ?? []), doc]);
  for (const list of byDay.values()) list.sort((a, b) => Number(Boolean(b.photoId)) - Number(Boolean(a.photoId)));
  // With nothing written, this month, empty.
  const months = [...new Set([...byDay.keys(), ...(docs.length ? [] : [today])].map((d) => d.slice(0, 7)))].sort().reverse();

  return (
    <div className="mt-5 space-y-10">
      {docs.length === 0 ? <p className="text-ink-soft">Nothing here yet. Each day you write on shows its photo.</p> : null}
      {months.map((month) => {
        const [year, m] = month.split("-").map(Number);
        const first = new Date(Date.UTC(year, m - 1, 1));
        const days = new Date(Date.UTC(year, m, 0)).getUTCDate();
        const offset = (first.getUTCDay() + 6) % 7; // Monday first
        const name = first.toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
        return (
          <section key={month} aria-label={name}>
            <h3 className="head head-sm">{name}</h3>
            <ol className="archive-calendar mt-3">
              {WEEKDAYS.map((d) => (
                <li key={d} className="calendar-weekday" aria-hidden>
                  {d}
                </li>
              ))}
              {Array.from({ length: offset }, (_, i) => (
                <li key={`gap-${i}`} aria-hidden />
              ))}
              {Array.from({ length: days }, (_, i) => {
                const key = `${month}-${String(i + 1).padStart(2, "0")}`;
                const [doc, ...more] = byDay.get(key) ?? [];
                if (!doc) {
                  return (
                    <li key={key} className="calendar-day">
                      <span className="calendar-date">{i + 1}</span>
                    </li>
                  );
                }
                const photo = getPhoto(doc.photoId);
                return (
                  <li key={key} className="calendar-day" data-written="true">
                    <Link
                      href={pieceHref(doc)}
                      className="calendar-piece"
                      title={`${pieceTitle(doc)}${more.length ? ` (and ${plural(more.length, "more piece")})` : ""}`}
                    >
                      {photo ? <Image src={thumbSrc(photo)} alt="" width={360} height={240} unoptimized className="calendar-picture" /> : null}
                      <span className="calendar-date">{i + 1}</span>
                      {more.length ? <span className="calendar-more">+{more.length}</span> : null}
                      <span className="sr-only">{pieceTitle(doc)}</span>
                    </Link>
                  </li>
                );
              })}
            </ol>
          </section>
        );
      })}
    </div>
  );
}
