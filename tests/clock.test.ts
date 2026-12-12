/**
 * The rules of the challenge clock. The server owns the time: these tests
 * pin down when the clock starts, what is let in near and after the
 * deadline, and how a challenge is judged to have ended.
 */
import { describe, expect, it } from "vitest";
import { CHALLENGE, endChallenge, gateBatch, isAbandoned, isEdit, isOverdue, msLeft, type Clock } from "@/features/game/clock";
import type { LogItem } from "@/features/provenance/protocol";

const NOW = 1_800_000_000_000;
const FIVE = 5 * 60_000;

const key = (t: number): LogItem => ({ kind: "tx", t, origin: "input", steps: [{}] });
const tidy = (t: number): LogItem => ({ kind: "tx", t, origin: "normalize", steps: [{}] });
const cursor = (t: number): LogItem => ({ kind: "sel", t, from: 1, to: 1 });
const blur = (t: number): LogItem => ({ kind: "focus", t, state: "blur" });

const waiting: Clock = { durationMs: FIVE, startedAt: null, clientStartedAt: null, completedAt: null };
/** A clock the server started at NOW, with the browser's clock in step. */
const running: Clock = { durationMs: FIVE, startedAt: NOW, clientStartedAt: NOW, completedAt: null };

function accepted(clock: Clock, items: LogItem[], now: number) {
  const gate = gateBatch(clock, items, now);
  if (gate.verdict !== "accept") throw new Error("the batch was refused");
  return gate;
}

describe("starting the clock", () => {
  it("does not start for looking, clicking or leaving", () => {
    const gate = accepted(waiting, [cursor(NOW - 900), blur(NOW - 500)], NOW);
    expect(gate.start).toBeNull();
    expect(gate.items).toHaveLength(2);
    expect(gate).toMatchObject({ late: false, closed: false });
  });

  it("does not start for the editor's own tidying", () => {
    expect(isEdit(tidy(NOW))).toBe(false);
    expect(accepted(waiting, [tidy(NOW - 100)], NOW).start).toBeNull();
  });

  it("starts at the first keystroke, as timed by the browser, when it has only just happened", () => {
    const gate = accepted(waiting, [cursor(NOW - 3000), key(NOW - 1200), key(NOW - 1000)], NOW);
    expect(gate.start).toEqual({ startedAt: NOW - 1200, clientStartedAt: NOW - 1200 });
  });

  it("will not start the clock further back than the slack allows", () => {
    // The browser says the first key was pressed a minute ago. The server only heard of it now.
    const gate = accepted(waiting, [key(NOW - 60_000)], NOW);
    expect(gate.start).toEqual({ startedAt: NOW - CHALLENGE.startSlackMs, clientStartedAt: NOW - 60_000 });
  });

  it("will not start the clock in the future, whatever the browser's clock says", () => {
    const gate = accepted(waiting, [key(NOW + 90_000)], NOW);
    expect(gate.start?.startedAt).toBe(NOW);
  });

  it("does not start a second time", () => {
    expect(accepted(running, [key(NOW + 2000)], NOW + 2100).start).toBeNull();
  });

  it("shows the full time before the start and counts down after it", () => {
    expect(msLeft(waiting, NOW)).toBe(FIVE);
    expect(msLeft(running, NOW + 60_000)).toBe(FIVE - 60_000);
    expect(msLeft(running, NOW + FIVE + 1)).toBe(0);
  });
});

describe("edits before the deadline", () => {
  it("lets a whole batch in", () => {
    const gate = accepted(running, [key(NOW + 1000), cursor(NOW + 1500), key(NOW + 2000)], NOW + 2500);
    expect(gate.items).toHaveLength(3);
    expect(gate).toMatchObject({ late: false, closed: false });
  });

  it("lets the last batch in during the few seconds of grace", () => {
    const gate = accepted(running, [key(NOW + FIVE - 400)], NOW + FIVE + CHALLENGE.graceMs - 1);
    expect(gate.items).toHaveLength(1);
    expect(gate).toMatchObject({ late: false, closed: false });
  });

  it("marks the result when writing claims to be from further on than the server's clock", () => {
    // Ten seconds in by the server's clock, the browser sends a key "from minute two":
    // it must have been typing before the server heard the start.
    const gate = accepted(running, [key(NOW + 120_000)], NOW + 10_000);
    expect(gate.items).toHaveLength(1);
    expect(gate.late).toBe(true);
  });

  it("leaves out anything that claims to be from after the time allowed", () => {
    const gate = accepted(running, [key(NOW + 8000), key(NOW + FIVE + 60_000)], NOW + 10_000);
    expect(gate.items).toHaveLength(1);
    expect(gate.closed).toBe(true);
  });
});

describe("edits after the deadline", () => {
  const afterGrace = NOW + FIVE + CHALLENGE.graceMs + 1;

  it("refuses writing made after the time ran out", () => {
    expect(gateBatch(running, [key(NOW + FIVE + 2000)], afterGrace).verdict).toBe("closed");
    expect(gateBatch(running, [key(afterGrace + 60_000)], afterGrace + 60_000).verdict).toBe("closed");
  });

  it("takes writing that was made in time but arrives late (typed offline), and marks the result", () => {
    const anHourLater = NOW + 3_600_000;
    const gate = accepted(running, [key(NOW + 200_000), key(NOW + 299_000)], anHourLater);
    expect(gate.items).toHaveLength(2);
    expect(gate.late).toBe(true);
    // Nothing was cut off, so the browser may send the rest of what it is holding.
    expect(gate.closed).toBe(false);
  });

  it("takes everything typed offline even when it arrives in several batches", () => {
    // The connection returns long after the deadline with two batches waiting: both were typed in time.
    const anHourLater = NOW + 3_600_000;
    const first = accepted(running, [key(NOW + 150_000), key(NOW + 200_000)], anHourLater);
    const second = accepted(running, [key(NOW + 250_000), key(NOW + 299_000)], anHourLater + 400);
    expect(first.items).toHaveLength(2);
    expect(first.closed).toBe(false);
    expect(second.items).toHaveLength(2);
    expect(second).toMatchObject({ late: true, closed: false });
    // A third batch, typed after the time ran out, is still refused.
    expect(gateBatch(running, [key(NOW + 300_001)], anHourLater + 800).verdict).toBe("closed");
  });

  it("keeps what was in time and drops the rest of the same batch", () => {
    const items = [key(NOW + 290_000), key(NOW + 299_900), key(NOW + 300_100), key(NOW + 301_000)];
    const gate = accepted(running, items, afterGrace + 20_000);
    expect(gate.items).toEqual(items.slice(0, 2));
    expect(gate.closed).toBe(true);
  });

  it("judges late writing by the browser's own first keystroke, not by the server's start", () => {
    // The browser's clock runs an hour ahead of the server's.
    const skewed: Clock = { ...running, clientStartedAt: NOW + 3_600_000 };
    const gate = accepted(skewed, [key(NOW + 3_600_000 + 250_000)], afterGrace + 5000);
    expect(gate.items).toHaveLength(1);
    expect(gateBatch(skewed, [key(NOW + 3_600_000 + 301_000)], afterGrace + 5000).verdict).toBe("closed");
  });

  it("refuses everything once the piece is completed", () => {
    const done: Clock = { ...running, completedAt: NOW + 100_000 };
    expect(gateBatch(done, [key(NOW + 90_000)], NOW + 101_000).verdict).toBe("closed");
    expect(gateBatch(done, [cursor(NOW + 90_000)], NOW + 101_000).verdict).toBe("closed");
  });

  it("knows when a piece is overdue and when it has been abandoned", () => {
    expect(isOverdue(waiting, NOW + 10 * FIVE)).toBe(false);
    expect(isOverdue(running, NOW + FIVE + CHALLENGE.graceMs)).toBe(false);
    expect(isOverdue(running, NOW + FIVE + CHALLENGE.graceMs + 1)).toBe(true);
    expect(isAbandoned(running, NOW + FIVE + CHALLENGE.abandonAfterMs)).toBe(false);
    expect(isAbandoned(running, NOW + FIVE + CHALLENGE.abandonAfterMs + 1)).toBe(true);
    expect(isOverdue({ ...running, completedAt: NOW + FIVE }, NOW + 10 * FIVE)).toBe(false);
  });
});

describe("how a challenge ends", () => {
  it("cannot end before it starts, or twice", () => {
    expect(endChallenge(waiting, NOW, { endedBy: "button" }, 0, false)).toBeNull();
    expect(endChallenge({ ...running, completedAt: NOW + 1000 }, NOW + 2000, { endedBy: "button" }, 0, false)).toBeNull();
  });

  it("uses the server's clock when Complete is pressed in time", () => {
    // The browser claims only ten seconds had gone. The server knows better.
    const end = endChallenge(running, NOW + 184_000, { endedBy: "button", elapsedMs: 10_000 }, 183_000, false);
    expect(end).toEqual({ completedAt: NOW + 184_000, endedBy: "button", usedMs: 184_000, late: false });
  });

  it("never reports less time than the last stored edit took", () => {
    const end = endChallenge(running, NOW + 100_000, { endedBy: "button" }, 104_000, false);
    expect(end?.usedMs).toBe(104_000);
  });

  it("ends by the timer when the browser says the time ran out", () => {
    const end = endChallenge(running, NOW + FIVE + 900, { endedBy: "timer", elapsedMs: FIVE }, 298_000, false);
    expect(end).toEqual({ completedAt: NOW + FIVE, endedBy: "timer", usedMs: FIVE, late: false });
  });

  it("counts Complete as a finish even when it arrives in the grace period", () => {
    const end = endChallenge(running, NOW + FIVE + 2000, { endedBy: "button", elapsedMs: 299_000 }, 298_000, false);
    expect(end).toMatchObject({ endedBy: "button", usedMs: FIVE, late: false });
  });

  it("believes an offline Complete if it says there was time left, and marks the result late", () => {
    const end = endChallenge(running, NOW + 3_600_000, { endedBy: "button", elapsedMs: 200_000 }, 195_000, true);
    expect(end).toEqual({ completedAt: NOW + FIVE, endedBy: "button", usedMs: 200_000, late: true });
  });

  it("does not believe an offline Complete that claims less time than the writing took", () => {
    const end = endChallenge(running, NOW + 3_600_000, { endedBy: "button", elapsedMs: 5_000 }, 250_000, false);
    expect(end).toMatchObject({ endedBy: "button", usedMs: 250_000, late: true });
  });

  it("treats a Complete that arrives too late, with no believable claim, as the timer", () => {
    expect(endChallenge(running, NOW + 3_600_000, { endedBy: "button" }, 100_000, false)).toMatchObject({ endedBy: "timer", usedMs: FIVE });
    expect(endChallenge(running, NOW + 3_600_000, { endedBy: "button", elapsedMs: FIVE + 1 }, 100_000, false)).toMatchObject({ endedBy: "timer" });
    expect(endChallenge(running, NOW + 3_600_000, { endedBy: "button", elapsedMs: Number.NaN }, 100_000, false)).toMatchObject({ endedBy: "timer" });
  });

  it("closes an abandoned piece by the timer, at its deadline", () => {
    const end = endChallenge(running, NOW + 86_400_000, null, 42_000, false);
    expect(end).toEqual({ completedAt: NOW + FIVE, endedBy: "timer", usedMs: FIVE, late: false });
  });

  it("works for any length of challenge", () => {
    const short: Clock = { durationMs: 20_000, startedAt: NOW, clientStartedAt: NOW, completedAt: null };
    expect(accepted(short, [key(NOW + 19_000)], NOW + 19_500).closed).toBe(false);
    expect(gateBatch(short, [key(NOW + 21_000)], NOW + 20_000 + CHALLENGE.graceMs + 1).verdict).toBe("closed");
    expect(endChallenge(short, NOW + 60_000, null, 0, false)?.usedMs).toBe(20_000);
  });
});
