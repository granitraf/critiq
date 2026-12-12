"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Logo } from "@/features/brand/Brand";
import { Heading } from "@/features/brand/Type";
import { formatClock, formatDuration, formatNumber, spellLength } from "@/lib/format";
import type { ChallengeResult } from "./challenge";
import { Countdown } from "./Countdown";
import { formatGameDay, type GamePhoto } from "./daily";
import { Photo } from "./Photo";
import { GAME_SCORING, PART_LABELS, type Offence, type PartId, type ScoreBreakdown } from "./scoring";
import { firstLine } from "./text";

const clock = (ms: number) => {
  const total = Math.round(ms / 1000);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
};
const pct = (share: number) => `${Math.round(share * 100)}%`;
const list = (words: string[]) => (words.length <= 1 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`);

const prefersStill = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** A number that counts up to its value in a few steps. */
function CountUp({ to, suffix = "" }: { to: number; suffix?: string }) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (prefersStill() || to === 0) return;
    const steps = 9;
    let step = 0;
    const timer = setInterval(() => {
      step++;
      setShown(Math.round((to * step) / steps));
      if (step >= steps) clearInterval(timer);
    }, 55);
    return () => clearInterval(timer);
  }, [to]);
  const value = prefersStill() || to === 0 ? to : shown;
  return (
    <span className="tabular-nums">
      {formatNumber(value)}
      {suffix}
    </span>
  );
}

/** The one big thing on a screen: a number, or a short line. */
function Big({ children, small = false }: { children: ReactNode; small?: boolean }) {
  return <p className={`big-figure ${small ? "big-figure-line" : ""} rise d1`}>{children}</p>;
}

function Line({ children, delay = "d2" }: { children: ReactNode; delay?: "d2" | "d3" }) {
  return <p className={`results-line rise ${delay}`}>{children}</p>;
}

/** How a broken rule is announced: plainly, as a rule of the game. */
function RuleNote({ offence, penalty }: { offence: Offence; penalty: ScoreBreakdown["penalty"] }) {
  const p = GAME_SCORING.penalties;
  const what = offence.kind === "paste" ? "No pasting" : "Stay on the page";
  const cost = penalty === "capped" ? `the score cannot go above ${p.cap}` : `the score is cut to ${Math.round(p.halve * 100)}%`;
  return (
    <p className="rule-note rise d3">
      <strong>Rule of the game: {what.toLowerCase()}.</strong> {offence.size === "small" ? "A small slip, but it counts" : "This one counts in full"}: {cost}.
    </p>
  );
}

/** The rhythm of the challenge: one bar for each ten seconds. */
function Rhythm({ buckets, spanBuckets, compact = false }: { buckets: number[]; spanBuckets: number; compact?: boolean }) {
  const max = Math.max(1, ...buckets);
  return (
    <div className={`rhythm ${compact ? "rhythm-compact" : "rise d1"}`} role="img" aria-label="Characters typed in each ten seconds">
      {buckets.map((n, i) => (
        <span key={i} className="rhythm-slot" data-used={i < spanBuckets}>
          <span className="rhythm-bar" style={{ height: n > 0 ? `${Math.max(6, (n / max) * 100)}%` : undefined, animationDelay: `${i * 28}ms` }} />
        </span>
      ))}
    </div>
  );
}

function describeFinish(m: ChallengeResult["metrics"]): { big: string; line: string } {
  const { completeSentence, pressedComplete, msToSpare } = m.finish;
  if (completeSentence && pressedComplete) return { big: "Finished.", line: `Ended on a full sentence, with ${clock(msToSpare)} to spare.` };
  if (completeSentence) return { big: "Just in time.", line: "The clock ran out on a full sentence." };
  if (pressedComplete) return { big: "Stopped early.", line: `Complete was pressed mid-sentence, with ${clock(msToSpare)} to spare.` };
  return { big: "Cut off.", line: "The clock ran out mid-sentence. It happens to everyone." };
}

function describeFlow(m: ChallengeResult["metrics"]): string {
  if (m.flow.activeShare >= GAME_SCORING.flow.fullActiveShare) return "Steady the whole way.";
  if (stoppedEarly(m) && m.flow.activeBuckets >= Math.ceil(m.usedMs / m.flow.bucketMs) - 1) return "Steady, but over quickly.";
  if (m.flow.activeShare >= 0.6) return "Mostly steady, with a few stops to think.";
  return "In bursts, with long stops between.";
}

/** Finished before the shortest stretch that flow is judged over. */
function stoppedEarly(m: ChallengeResult["metrics"]): boolean {
  return Math.ceil(m.usedMs / m.flow.bucketMs) < m.flow.spanBuckets;
}

const OFFENCE_TEXT: Record<Offence["kind"], string> = { paste: "pasting", away: "leaving the page" };
const PROSE_TEXT: Record<ScoreBreakdown["proseReasons"][number], string> = {
  short: "the piece is very short",
  "not-words": "much of it is not real words",
  "not-sentences": "it does not read as sentences",
};

/** One line for each thing that changed the score after the parts were added up. */
function adjustments(b: ScoreBreakdown): string[] {
  const out: string[] = [];
  if (b.proseScale < 1)
    out.push(`Scaled to ${pct(b.proseScale)} because ${list(b.proseReasons.map((r) => PROSE_TEXT[r]))}: ${b.subtotal} → ${b.beforePenalty}.`);
  const why = list(b.offences.map((o) => OFFENCE_TEXT[o.kind]));
  if (b.penalty === "halved") out.push(`Halved for ${why}: ${b.beforePenalty} → ${b.total}.`);
  if (b.penalty === "capped") out.push(`Capped at ${GAME_SCORING.penalties.cap} for ${why}: ${b.beforePenalty} → ${b.total}.`);
  return out;
}

type Screen = { id: string; label: string; body: ReactNode };

function buildScreens(result: ChallengeResult, photo: GamePhoto | null): Screen[] {
  const { metrics: m, breakdown: b } = result;
  const offence = (kind: Offence["kind"]) => b.offences.find((o) => o.kind === kind);
  const paste = offence("paste");
  const away = offence("away");
  const opening = result.title.trim() || firstLine(result.text);
  const revisions = m.revision.deletions + m.revision.returns;
  const finish = describeFinish(m);

  return [
    {
      id: "photo",
      label: `Photo of ${formatGameDay(result.gameDay)}`,
      body: (
        <>
          {photo ? (
            <div className="rise d1 mx-auto w-full max-w-[21rem]">
              <Photo photo={photo} alt="The photograph you wrote about" priority />
            </div>
          ) : null}
          <p className="label rise d2 mt-7">You wrote</p>
          <p className="head head-lg rise d2 mt-2">{opening ? (result.title.trim() ? opening : `“${opening}”`) : "Nothing, this time."}</p>
        </>
      ),
    },
    {
      id: "words",
      label: "Words",
      body: (
        <>
          <Big>
            <CountUp to={m.words} />
          </Big>
          <Line>
            {m.words === 1 ? "word" : "words"}, in {clock(m.usedMs)} of your {clock(m.durationMs)}.{m.usedMs >= m.durationMs ? " You used every second." : ""}
          </Line>
        </>
      ),
    },
    {
      id: "typed",
      label: "By hand",
      body: (
        <>
          <Big>
            <CountUp to={m.typed.chars + m.paste.finalChars > 0 ? Math.round(m.typed.pct) : 0} suffix="%" />
          </Big>
          <Line>
            {m.paste.chars === 0
              ? "typed by hand. Every character."
              : m.paste.finalChars > 0
                ? `typed by hand. The other ${Math.max(1, Math.round(m.paste.finalPct))}% was pasted in.`
                : `typed by hand in the end, but ${formatNumber(m.paste.chars)} characters were pasted in along the way.`}
          </Line>
          <div className="bar rise d2 mx-auto mt-6 w-full max-w-[20rem]" aria-hidden>
            <div className="bar-typed" style={{ width: `${m.typed.pct}%` }} />
            <div className="bar-pasted" style={{ width: `${m.paste.finalPct}%` }} />
          </div>
          {paste ? <RuleNote offence={paste} penalty={b.penalty} /> : null}
        </>
      ),
    },
    {
      id: "focus",
      label: "Focus",
      body:
        m.focus.leaves === 0 && m.focus.awayMs === 0 ? (
          <>
            <Big small>Never left the page.</Big>
            <Line>Here for all {formatClock(m.usedMs)} of it.</Line>
          </>
        ) : (
          <>
            <Big>
              <CountUp to={Math.max(1, m.focus.leaves)} />
            </Big>
            <Line>
              {Math.max(1, m.focus.leaves) === 1 ? "time" : "times"} you left the page, {formatDuration(m.focus.awayMs)} away in all.
            </Line>
            {away ? <RuleNote offence={away} penalty={b.penalty} /> : null}
          </>
        ),
    },
    {
      id: "flow",
      label: "Flow",
      body: (
        <>
          <Rhythm buckets={m.flow.buckets} spanBuckets={m.flow.spanBuckets} />
          <p className="head head-lg rise d2 mt-7">{describeFlow(m)}</p>
          <Line delay="d3">
            You were writing in {m.flow.activeBuckets} of {m.flow.spanBuckets} ten-second stretches.{" "}
            {stoppedEarly(m)
              ? `Flow is judged over at least ${spellLength(m.flow.spanBuckets * m.flow.bucketMs)}, so stopping early counts as stopping.`
              : `Longest stop: ${formatDuration(m.flow.longestStallMs)}.`}
          </Line>
        </>
      ),
    },
    {
      id: "revision",
      label: "Revision",
      body:
        revisions > 0 ? (
          <>
            <Big>
              <CountUp to={revisions} />
            </Big>
            <Line>{revisions === 1 ? "time" : "times"} you deleted something or went back to change it. That is the work.</Line>
          </>
        ) : (
          <>
            <Big small>Straight through.</Big>
            <Line>No deleting, no going back. Second thoughts are allowed, and they score.</Line>
          </>
        ),
    },
    {
      id: "finish",
      label: "Finish",
      body: (
        <>
          <Big small>{finish.big}</Big>
          <Line>{finish.line}</Line>
        </>
      ),
    },
    {
      id: "vocabulary",
      label: "Vocabulary",
      body: (
        <>
          <Big>
            <CountUp to={Math.round(m.vocabulary.share * 100)} suffix="%" />
          </Big>
          <Line>
            of your words were different words ({formatNumber(m.vocabulary.distinct)} of {formatNumber(m.vocabulary.total)}).
          </Line>
          {m.vocabulary.unusualWord ? (
            <p className="results-line rise d3 mt-5">
              Most unusual: <strong>{m.vocabulary.unusualWord}</strong>
            </p>
          ) : null}
        </>
      ),
    },
    {
      id: "photo-use",
      label: "The photo",
      body:
        m.photoUse.matched.length > 0 ? (
          <>
            <Big>
              <CountUp to={m.photoUse.matched.length} />
            </Big>
            <Line>of the photo&rsquo;s own words made it in: {list(m.photoUse.matched)}.</Line>
          </>
        ) : (
          <>
            <Big small>Somewhere else entirely.</Big>
            <Line>None of the photo&rsquo;s own words made it into the piece.</Line>
          </>
        ),
    },
    {
      id: "originality",
      label: "Originality",
      body:
        m.originality.percentile !== null ? (
          <>
            <Big>
              <CountUp to={m.originality.percentile} suffix="%" />
            </Big>
            <Line>
              More original than {m.originality.percentile}% of the {formatNumber(m.originality.earlier)} earlier pieces on this photo.
            </Line>
          </>
        ) : (
          <>
            <Big small>Too early to say.</Big>
            <Line>
              Not enough pieces yet to compare: {m.originality.earlier === 0 ? "yours is the first" : `${m.originality.earlier} so far`}, and it takes{" "}
              {GAME_SCORING.originality.minEarlier}. Originality sits out of your score this time.
            </Line>
          </>
        ),
    },
    {
      id: "score",
      label: "Score",
      body: (
        <>
          <Big>
            <CountUp to={b.total} />
            <span className="big-figure-of"> / 100</span>
          </Big>
          <p className="results-line rise d2">
            {b.parts
              .filter((part) => part.value !== null)
              .map((part) => `${PART_LABELS[part.id]} ${part.points}`)
              .join(" · ")}
          </p>
          {adjustments(b).map((text) => (
            <p key={text} className="rule-note rise d3">
              {text}
            </p>
          ))}
        </>
      ),
    },
  ];
}

function partPoints(b: ScoreBreakdown, id: PartId): string {
  const part = b.parts.find((p) => p.id === id);
  return !part || part.value === null ? "not scored" : `${part.points} / ${part.max}`;
}

/** Every stat and the score on one card. */
function SummaryCard({
  result,
  photo,
  shareId,
  msToNextPhoto,
  onReplay,
}: {
  result: ChallengeResult;
  photo: GamePhoto | null;
  shareId: string;
  msToNextPhoto: number;
  onReplay: () => void;
}) {
  const { metrics: m, breakdown: b } = result;
  const finish = describeFinish(m);
  const revisions = m.revision.deletions + m.revision.returns;
  const rows: { label: string; value: ReactNode; points?: string; flag?: boolean }[] = [
    { label: "Words", value: `${formatNumber(m.words)} in ${clock(m.usedMs)} of ${clock(m.durationMs)}` },
    {
      label: "Typed by hand",
      value: m.paste.chars === 0 ? "100%, nothing pasted" : `${Math.round(m.typed.pct)}%, ${formatNumber(m.paste.chars)} characters pasted`,
      flag: m.paste.chars > 0,
    },
    {
      label: "Focus",
      value:
        m.focus.leaves === 0 && m.focus.awayMs === 0
          ? "Never left the page"
          : `Left ${Math.max(1, m.focus.leaves)} ${Math.max(1, m.focus.leaves) === 1 ? "time" : "times"}, ${formatDuration(m.focus.awayMs)} away`,
      flag: m.focus.leaves > 0 || m.focus.awayMs > 0,
    },
    { label: "Flow", value: `Writing in ${m.flow.activeBuckets} of ${m.flow.spanBuckets} stretches`, points: partPoints(b, "flow") },
    {
      label: "Revision",
      value: revisions === 0 ? "Straight through" : `${revisions} ${revisions === 1 ? "change" : "changes"} of mind`,
      points: partPoints(b, "revision"),
    },
    { label: "Finish", value: finish.big.replace(/\.$/, ""), points: partPoints(b, "finish") },
    {
      label: "Vocabulary",
      value: `${Math.round(m.vocabulary.share * 100)}% different words${m.vocabulary.unusualWord ? `; “${m.vocabulary.unusualWord}”` : ""}`,
      points: partPoints(b, "vocabulary"),
    },
    {
      label: "The photo",
      value: m.photoUse.matched.length ? list(m.photoUse.matched) : "None of its words",
      points: partPoints(b, "photoUse"),
    },
    {
      label: "Originality",
      value: m.originality.percentile === null ? "Not enough pieces yet to compare" : `More original than ${m.originality.percentile}%`,
      points: partPoints(b, "originality"),
    },
  ];

  return (
    <main className="mx-auto max-w-[39rem] px-5 pt-6 pb-24 sm:pt-10">
      <header className="flex items-center justify-between gap-4">
        <Link href="/" aria-label="critiq front page">
          <Logo size="sm" />
        </Link>
        <button type="button" className="link text-[0.82rem]" onClick={onReplay}>
          ↺ play the results again
        </button>
      </header>

      <div className="mt-8">
        <section className="box px-4 py-5 sm:px-6 sm:py-6" aria-label="Your results">
          <div className={photo ? "grid grid-cols-[5.5rem_minmax(0,1fr)] items-start gap-x-4 sm:grid-cols-[7rem_minmax(0,1fr)]" : ""}>
            {photo ? <Photo photo={photo} alt="" size="thumb" /> : null}
            <div className="min-w-0">
              <p className="label">Photo of {formatGameDay(result.gameDay)}</p>
              <Heading as="h1" size="md" className="mt-1">
                {result.title.trim() || firstLine(result.text, 70) || "Untitled piece"}
              </Heading>
            </div>
          </div>

          <div className="mt-6 flex items-end justify-between gap-4 border-t-2 border-ink pt-4">
            <p className="label pb-2">Score</p>
            <p className="head head-xl leading-none">
              {b.total}
              <span className="text-[0.45em] text-ink-faint"> / 100</span>
            </p>
          </div>
          <span className="rule rule-heavy mt-3" aria-hidden />

          <Rhythm buckets={m.flow.buckets} spanBuckets={m.flow.spanBuckets} compact />

          <dl className="mt-2">
            {rows.map((row) => (
              <div
                key={row.label}
                className="grid grid-cols-[6.4rem_minmax(0,1fr)_auto] items-baseline gap-x-3 border-b-2 border-line py-2.5 text-[0.88rem] last:border-b-0"
              >
                <dt className="text-ink-soft">{row.label}</dt>
                <dd className={row.flag ? "min-w-0" : "min-w-0 text-ink"}>{row.flag ? <span className="pasted-swatch">{row.value}</span> : row.value}</dd>
                <dd className="tabular-nums text-ink-faint">{row.points || null}</dd>
              </div>
            ))}
          </dl>

          {adjustments(b).map((text) => (
            <p key={text} className="rule-note mt-3 text-left">
              {text}
            </p>
          ))}
          {result.late ? (
            <p className="fine mt-3">Some of this piece reached the server after the time was up, so its timing rests on this browser&rsquo;s clock.</p>
          ) : null}
        </section>
      </div>

      <div className="mt-9 flex flex-wrap items-center gap-x-4 gap-y-3">
        <Link href={`/v/${shareId}/replay`} className="btn btn-go">
          Watch the replay
        </Link>
        <Link href={`/v/${shareId}`} className="btn">
          Read the piece
        </Link>
      </div>
      <p className="fine mt-6">
        Next photo in <Countdown initialMs={msToNextPhoto} />.{" "}
        <Link href="/" className="link">
          ← front page
        </Link>
      </p>
    </main>
  );
}

/**
 * The results of one challenge: the stats one screen at a time, then a
 * card with all of them. Tap, click or use the arrow keys to move.
 */
export function Results({
  result,
  photo,
  shareId,
  msToNextPhoto,
  play,
}: {
  result: ChallengeResult;
  photo: GamePhoto | null;
  shareId: string;
  msToNextPhoto: number;
  /** Start with the screens (straight after finishing) instead of the card. */
  play: boolean;
}) {
  const [screens] = useState(() => buildScreens(result, photo));
  const [at, setAt] = useState<number | "card">(play ? 0 : "card");

  const go = useCallback(
    (step: 1 | -1) => setAt((now) => (now === "card" ? now : now + step >= screens.length ? "card" : Math.max(0, now + step))),
    [screens.length],
  );
  const skip = useCallback(() => setAt("card"), []);

  const playing = at !== "card";
  useEffect(() => {
    if (!playing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "ArrowRight" || e.key === " " || e.key === "Enter") {
        // A focused button or link handles its own Enter and Space.
        if (e.key !== "ArrowRight" && (e.target as HTMLElement | null)?.closest("button, a")) return;
        e.preventDefault();
        go(1);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        go(-1);
      } else if (e.key === "Escape") {
        skip();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [playing, go, skip]);

  // Move the reader's place to the new screen, for keyboards and screen readers.
  const stage = useRef<HTMLElement>(null);
  useEffect(() => {
    if (playing) stage.current?.focus({ preventScroll: true });
  }, [at, playing]);

  if (at === "card") {
    return <SummaryCard result={result} photo={photo} shareId={shareId} msToNextPhoto={msToNextPhoto} onReplay={() => setAt(0)} />;
  }

  const screen = screens[at];
  return (
    <div
      className="results"
      onClick={(e) => {
        // A tap anywhere moves on, except on a link or button, which does its own thing.
        if (!(e.target as HTMLElement).closest("a, button")) go(1);
      }}
    >
      <header className="results-top">
        <Logo size="sm" />
        <button
          type="button"
          className="link text-[0.82rem]"
          onClick={(e) => {
            e.stopPropagation();
            skip();
          }}
        >
          skip to the summary →
        </button>
      </header>

      {/* The key makes each screen a fresh element, so its small animations play again. */}
      <section
        key={screen.id}
        ref={stage}
        tabIndex={-1}
        className="results-screen"
        aria-live="polite"
        aria-label={`${screen.label}, screen ${at + 1} of ${screens.length}`}
      >
        <p className="label rise">
          {String(at + 1).padStart(2, "0")} · {screen.label}
        </p>
        <div className="mt-5">{screen.body}</div>
      </section>

      <footer className="results-bottom" onClick={(e) => e.stopPropagation()}>
        <button type="button" className="results-arrow" onClick={() => go(-1)} disabled={at === 0} aria-label="Previous screen">
          ←
        </button>
        <ol className="results-dots" aria-label="Progress">
          {screens.map((s, i) => (
            <li key={s.id}>
              <button
                type="button"
                data-state={i === at ? "current" : i < at ? "seen" : "ahead"}
                onClick={() => setAt(i)}
                aria-label={`${s.label}, screen ${i + 1}`}
              />
            </li>
          ))}
        </ol>
        <button type="button" className="results-arrow" onClick={() => go(1)} aria-label={at === screens.length - 1 ? "See the summary" : "Next screen"}>
          →
        </button>
      </footer>
    </div>
  );
}
