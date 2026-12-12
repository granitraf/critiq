/**
 * The rules of the challenge clock. Pure: times in, decisions out, so the
 * server can apply them and the tests can check them.
 *
 * The server owns the clock. It starts when the first edit of the piece
 * reaches the server, and nothing the browser says can move the deadline.
 * The browser's own timestamps are used for one thing only: to judge writing
 * that arrives after the deadline (typed while offline) by how long after
 * the first keystroke it says it was made. Such writing is accepted, and the
 * result is marked "late" because its timing rests on the browser's word.
 */
import type { LogItem } from "@/features/provenance/protocol";

export const CHALLENGE = {
  /** How long the writer gets. Changing it changes challenges whose clock has not started yet; started ones keep theirs. */
  durationMs: 3 * 60_000,
  /** After the deadline, how long the last batch in flight is still let in. */
  graceMs: 5_000,
  /** The first edit took a moment to reach the server; the clock is started at most this far back. */
  startSlackMs: 5_000,
  /** An item claiming to be this far ahead of the server's clock means the start cannot be trusted. */
  futureSlackMs: 5_000,
  /** A piece left unfinished this long after its deadline is completed by the server. */
  abandonAfterMs: 10 * 60_000,
  /** The last stretch, when the timer changes its look. */
  lastStretchMs: 30_000,
} as const;

export type Clock = {
  durationMs: number;
  /** Server time of the start, or null before the first edit. */
  startedAt: number | null;
  /** The browser's own timestamp on the first edit. */
  clientStartedAt: number | null;
  completedAt: number | null;
};

/** An edit to the body of the piece. (Tidying done by the editor itself does not start the clock.) */
export const isEdit = (item: LogItem) => item.kind === "tx" && item.origin !== "normalize";

export type Gate =
  | { verdict: "closed" }
  | {
      verdict: "accept";
      /** The items to apply: all of them, or the ones from before the deadline. */
      items: LogItem[];
      /** Set if this batch started the clock. */
      start: { startedAt: number; clientStartedAt: number } | null;
      /** Some of this writing could not be timed by the server. */
      late: boolean;
      /**
       * Items from after the time allowed were left out; the browser should
       * stop sending. (A batch that arrives late but is all in time does not
       * set this: there may be more like it waiting in the browser.)
       */
      closed: boolean;
    };

/** Decide what to do with a batch of log items arriving at server time `now`. */
export function gateBatch(clock: Clock, items: LogItem[], now: number, rules: typeof CHALLENGE = CHALLENGE): Gate {
  if (clock.completedAt !== null) return { verdict: "closed" };

  let startedAt = clock.startedAt;
  let clientStartedAt = clock.clientStartedAt;
  let start: { startedAt: number; clientStartedAt: number } | null = null;

  if (startedAt === null || clientStartedAt === null) {
    const first = items.find(isEdit);
    // Looking at the photo, moving the cursor, leaving and coming back: none of it starts the clock.
    if (!first) return { verdict: "accept", items, start: null, late: false, closed: false };
    clientStartedAt = first.t;
    startedAt = Math.min(now, Math.max(first.t, now - rules.startSlackMs));
    start = { startedAt, clientStartedAt };
  }

  const serverElapsed = now - startedAt;
  const afterDeadline = serverElapsed > clock.durationMs + rules.graceMs;
  const accepted: LogItem[] = [];
  let late = false;
  let closed = false;

  for (const item of items) {
    const offset = item.t - clientStartedAt;
    if (afterDeadline) {
      // Too late by the server's clock. Let it in only if it says it was
      // made within the time allowed; everything after that is left out.
      if (offset > clock.durationMs) {
        closed = true;
        break;
      }
      if (isEdit(item)) late = true;
    } else if (offset > serverElapsed + rules.futureSlackMs) {
      // It claims to have been made later than the server thinks it is,
      // which means the writing began before the server heard of it.
      late = true;
      if (offset > clock.durationMs) {
        closed = true;
        break;
      }
    }
    accepted.push(item);
  }

  if (accepted.length === 0) return { verdict: "closed" };
  return { verdict: "accept", items: accepted, start, late, closed };
}

export type Ending = { completedAt: number; endedBy: "button" | "timer"; usedMs: number; late: boolean };

/**
 * Work out how a challenge ended. `claim` is what the browser says (which
 * button, how much time had gone); it is missing when the server is closing
 * an abandoned piece itself. `lastEditOffset` is how long after the start
 * the last stored edit was made.
 */
export function endChallenge(
  clock: Clock,
  now: number,
  claim: { endedBy: "button" | "timer"; elapsedMs?: number } | null,
  lastEditOffset: number,
  alreadyLate: boolean,
  rules: typeof CHALLENGE = CHALLENGE,
): Ending | null {
  if (clock.startedAt === null || clock.completedAt !== null) return null;
  const { durationMs } = clock;
  const serverElapsed = now - clock.startedAt;
  const onTime = serverElapsed <= durationMs + rules.graceMs;
  const floor = Math.max(0, Math.min(durationMs, lastEditOffset));
  const claimed = typeof claim?.elapsedMs === "number" && Number.isFinite(claim.elapsedMs) ? claim.elapsedMs : null;

  if (claim?.endedBy === "button") {
    if (onTime && !alreadyLate) {
      // The ordinary case: the server saw both the start and the finish.
      return { completedAt: now, endedBy: "button", usedMs: Math.max(floor, Math.min(durationMs, serverElapsed)), late: false };
    }
    // Finished offline, or with a start the server could not time. Believe
    // the browser if it says there was time left, and say so on the result.
    if (claimed !== null && claimed < durationMs) {
      return { completedAt: Math.min(now, clock.startedAt + durationMs), endedBy: "button", usedMs: Math.max(floor, claimed), late: true };
    }
  }
  return { completedAt: Math.min(now, clock.startedAt + durationMs), endedBy: "timer", usedMs: durationMs, late: alreadyLate };
}

/** Milliseconds left on the server's clock (the full time before the start, never below zero). */
export function msLeft(clock: Clock, now: number): number {
  if (clock.startedAt === null) return clock.durationMs;
  return Math.max(0, clock.startedAt + clock.durationMs - now);
}

/** Past the deadline and the grace, but not yet completed. */
export function isOverdue(clock: Clock, now: number, rules: typeof CHALLENGE = CHALLENGE): boolean {
  return clock.startedAt !== null && clock.completedAt === null && now > clock.startedAt + clock.durationMs + rules.graceMs;
}

export function isAbandoned(clock: Clock, now: number, rules: typeof CHALLENGE = CHALLENGE): boolean {
  return clock.startedAt !== null && clock.completedAt === null && now > clock.startedAt + clock.durationMs + rules.abandonAfterMs;
}
