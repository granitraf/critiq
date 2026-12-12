/**
 * The timed challenge, on the server: its clock, and completing a piece.
 * Server only. The rules themselves are in clock.ts, the measuring in
 * metrics.ts and the score in scoring.ts; this file fetches and stores.
 */
import type { Challenge } from "@prisma/client";
import { countWords, loadEvents, updateDocumentSettings } from "@/features/documents/store";
import { docFromJSON } from "@/features/provenance/server/apply";
import { countText } from "@/features/provenance/rules";
import { db } from "@/server/db";
import { CHALLENGE, endChallenge, isAbandoned, isOverdue, msLeft, type Clock } from "./clock";
import { getPhoto } from "./daily";
import { getLexicon } from "./lexicon.server";
import { challengeWindow, measureChallenge, type ChallengeMetrics } from "./metrics";
import { GAME_SCORING, scoreChallenge, type ScoreBreakdown } from "./scoring";

/**
 * How long a new challenge lasts. CRITIQ_CHALLENGE_SECONDS overrides it, for
 * trying the whole thing out without waiting the full time.
 */
export function challengeDurationMs(): number {
  const seconds = Number(process.env.CRITIQ_CHALLENGE_SECONDS);
  return Number.isFinite(seconds) && seconds >= 5 ? Math.round(seconds * 1000) : CHALLENGE.durationMs;
}

type ClockRow = Pick<Challenge, "durationMs" | "startedAt" | "clientStartedAt" | "completedAt">;

export function clockOf(row: ClockRow): Clock {
  return {
    durationMs: row.durationMs,
    startedAt: row.startedAt?.getTime() ?? null,
    clientStartedAt: row.clientStartedAt?.getTime() ?? null,
    completedAt: row.completedAt?.getTime() ?? null,
  };
}

/** What the browser is told about a challenge. */
export type ChallengeState = {
  durationMs: number;
  started: boolean;
  /** Time left on the server's clock. */
  msLeft: number;
  /** Past its deadline but not yet completed: the browser should send what it has and complete it. */
  overdue: boolean;
  completed: boolean;
  score: number | null;
  lastStretchMs: number;
};

export function challengeState(row: Challenge, now: number): ChallengeState {
  const clock = clockOf(row);
  return {
    durationMs: row.durationMs,
    started: clock.startedAt !== null,
    msLeft: msLeft(clock, now),
    overdue: isOverdue(clock, now),
    completed: clock.completedAt !== null,
    score: row.score,
    lastStretchMs: CHALLENGE.lastStretchMs,
  };
}

/** The plain text of a document, one paragraph to a line. */
function plainText(content: string): string {
  const doc = docFromJSON(JSON.parse(content));
  return doc.textBetween(0, doc.content.size, "\n", " ").trim();
}

/**
 * Complete a challenge: stop its clock for good, measure the piece, score
 * it and store the result. Safe to call twice; the second call changes
 * nothing. `claim` is what the browser says about how it ended, and is left
 * out when the server is closing an abandoned piece itself.
 */
export async function completeChallenge(
  documentId: string,
  ownerId: string,
  claim: { endedBy: "button" | "timer"; elapsedMs?: number } | null,
  title?: string,
): Promise<Challenge | null> {
  const row = await db.challenge.findUnique({ where: { documentId }, include: { document: true } });
  if (!row || row.ownerId !== ownerId) return null;
  if (row.completedAt) return row;

  let { document: doc } = row;
  if (title !== undefined && row.startedAt) doc = await updateDocumentSettings(documentId, { title });
  const clock = clockOf(row);
  const events = await loadEvents(documentId);
  const window = challengeWindow(events, row.durationMs);
  const lastEdit = [...window.events].reverse().find((e) => e.type !== "focus" && e.type !== "blur" && e.type !== "hidden" && e.type !== "visible");
  const lastEditOffset = window.startT !== null && lastEdit ? lastEdit.t - window.startT : 0;
  const ending = endChallenge(clock, Date.now(), claim, lastEditOffset, row.late);
  if (!ending) return row; // never started: there is nothing to complete

  const text = plainText(doc.content);
  const parsed = docFromJSON(JSON.parse(doc.content));
  const earlier = await db.challenge.findMany({
    where: { photoId: row.photoId, completedAt: { not: null }, id: { not: row.id }, text: { not: null } },
    orderBy: { completedAt: "desc" },
    take: GAME_SCORING.originality.poolLimit,
    select: { text: true },
  });

  const metrics: ChallengeMetrics = measureChallenge({
    events,
    text,
    finalChars: countText(parsed),
    words: countWords(parsed),
    durationMs: row.durationMs,
    usedMs: ending.usedMs,
    endedBy: ending.endedBy,
    keywords: getPhoto(row.photoId)?.keywords ?? [],
    lexicon: getLexicon(),
    earlier: earlier.map((e) => e.text ?? "").reverse(),
  });
  const breakdown: ScoreBreakdown = scoreChallenge(metrics);

  // Only the first completion counts.
  const updated = await db.challenge.updateMany({
    where: { id: row.id, completedAt: null },
    data: {
      completedAt: new Date(ending.completedAt),
      endedBy: ending.endedBy,
      usedMs: ending.usedMs,
      late: ending.late,
      title: doc.title,
      text,
      words: metrics.words,
      metrics: JSON.stringify(metrics),
      breakdown: JSON.stringify(breakdown),
      score: breakdown.total,
    },
  });
  if (updated.count === 1) await db.document.update({ where: { id: documentId }, data: { updatedAt: new Date() } });
  return db.challenge.findUnique({ where: { documentId } });
}

/**
 * Bring a challenge up to date before anyone reads it:
 * - one whose clock has not started yet takes the current length, so a
 *   change of length (or CRITIQ_CHALLENGE_SECONDS) applies to it;
 * - one whose time ran out long ago, with nobody there to complete it (the
 *   tab was closed), is completed on the server's own say-so.
 */
export async function settleChallenge(row: Challenge): Promise<Challenge> {
  if (!row.startedAt && !row.completedAt) {
    const durationMs = challengeDurationMs();
    if (row.durationMs === durationMs) return row;
    await db.challenge.updateMany({ where: { id: row.id, startedAt: null }, data: { durationMs } });
    return (await db.challenge.findUnique({ where: { id: row.id } })) ?? row;
  }
  if (!isAbandoned(clockOf(row), Date.now())) return row;
  return (await completeChallenge(row.documentId, row.ownerId, null)) ?? row;
}

export async function getChallenge(documentId: string): Promise<Challenge | null> {
  const row = await db.challenge.findUnique({ where: { documentId } });
  return row ? settleChallenge(row) : null;
}

/** A completed challenge, unpacked for the results screens. */
export type ChallengeResult = {
  documentId: string;
  photoId: string;
  gameDay: string;
  title: string;
  text: string;
  late: boolean;
  metrics: ChallengeMetrics;
  breakdown: ScoreBreakdown;
};

export function resultOf(row: Challenge): ChallengeResult | null {
  if (!row.completedAt || !row.metrics || !row.breakdown) return null;
  return {
    documentId: row.documentId,
    photoId: row.photoId,
    gameDay: row.gameDay,
    title: row.title ?? "",
    text: row.text ?? "",
    late: row.late,
    metrics: JSON.parse(row.metrics) as ChallengeMetrics,
    breakdown: JSON.parse(row.breakdown) as ScoreBreakdown,
  };
}

/** How many people have begun their piece on this game day. */
export async function countPlayers(gameDay: string): Promise<number> {
  return db.challenge.count({ where: { gameDay, startedAt: { not: null } } });
}
