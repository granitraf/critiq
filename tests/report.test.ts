/**
 * The report and the process score are what a reader relies on, so the
 * arithmetic is pinned down here with hand-built event logs.
 */
import { describe, expect, it } from "vitest";
import type { EventType, LoggedEvent } from "@/features/provenance/protocol";
import { buildReport } from "@/features/provenance/report";
import { extractProcessFeatures, scoreProcess, SCORING } from "@/features/provenance/score";

const T0 = 1_800_000_000_000;

/** Build a log by describing events with a running clock. */
function logBuilder() {
  const events: LoggedEvent[] = [];
  let t = T0;
  const api = {
    events,
    wait(ms: number) {
      t += ms;
      return api;
    },
    add(type: EventType, payload: Record<string, unknown> = {}) {
      events.push({ seq: events.length, type, t, payload });
      return api;
    },
    /** Type characters one at a time, `gap` ms apart, at the end of the text. */
    type(count: number, gap = 150, tail = 0) {
      for (let i = 0; i < count; i++) api.wait(gap).add("insert", { ins: 1, del: 0, insPasted: 0, tail });
      return api;
    },
    backspace(count: number, gap = 120, tail = 0) {
      for (let i = 0; i < count; i++) api.wait(gap).add("delete", { ins: 0, del: 1, insPasted: 0, tail });
      return api;
    },
    paste(len: number) {
      return api.add("paste", { ins: len, del: 0, insPasted: len, tail: 0 });
    },
  };
  return api.add("session");
}

describe("character counts", () => {
  it("reports typed and pasted share of the final text", () => {
    const r = buildReport([], { typed: 750, pasted: 250 });
    expect(r.chars).toMatchObject({ total: 1000, typed: 750, pasted: 250, typedPct: 75, pastedPct: 25 });
  });

  it("handles an empty document", () => {
    const r = buildReport([], { typed: 0, pasted: 0 });
    expect(r.chars.typedPct).toBe(0);
    expect(r.time.activeMs).toBe(0);
    expect(r.process.verdict).toBe("insufficient");
  });
});

describe("pastes", () => {
  it("counts pastes and drops, their size, and the largest", () => {
    const log = logBuilder().type(10).paste(300).type(5).paste(40).add("drop", { ins: 20, insPasted: 20 });
    const r = buildReport(log.events, { typed: 15, pasted: 360 });
    expect(r.pastes).toEqual({ count: 3, chars: 360, largest: 300 });
  });

  it("does not count moves inside the editor as pastes", () => {
    const log = logBuilder().add("move", { ins: 50, insPasted: 0 });
    const r = buildReport(log.events, { typed: 50, pasted: 0 });
    expect(r.pastes.count).toBe(0);
    expect(r.edits.moves).toBe(1);
  });
});

describe("writing time", () => {
  it("adds up the gaps between events", () => {
    const log = logBuilder().type(10, 200);
    expect(buildReport(log.events, { typed: 10, pasted: 0 }).time.activeMs).toBe(2000);
  });

  it("ignores gaps longer than the idle limit", () => {
    const log = logBuilder().type(10, 200).wait(10 * 60_000).type(10, 200);
    // First run: 10 gaps of 200ms. Second run: its first key lands after
    // the long gap, which is ignored, so only 9 gaps count.
    expect(buildReport(log.events, { typed: 20, pasted: 0 }).time.activeMs).toBe(2000 + 1800);
  });

  it("does not count time spent away from the window", () => {
    const log = logBuilder().type(5, 200).wait(100).add("blur").wait(8000).add("focus").type(5, 200);
    const r = buildReport(log.events, { typed: 10, pasted: 0 });
    expect(r.time.activeMs).toBe(1000 + 100 + 1000);
    expect(r.focus).toEqual({ leaves: 1, awayMs: 8000 });
  });

  it("counts sessions and does not treat time between them as writing", () => {
    const log = logBuilder().type(5, 200).wait(86_400_000).add("session").type(5, 200);
    const r = buildReport(log.events, { typed: 10, pasted: 0 });
    expect(r.time.sessions).toBe(2);
    expect(r.time.activeMs).toBe(2000);
  });
});

describe("leaving the window", () => {
  it("counts a tab switch once even though it fires two events each way", () => {
    const log = logBuilder().type(3).add("hidden").wait(5).add("blur").wait(4000).add("focus").wait(5).add("visible");
    const r = buildReport(log.events, { typed: 3, pasted: 0 });
    expect(r.focus.leaves).toBe(1);
    expect(r.focus.awayMs).toBe(4010);
  });

  it("counts each separate leave and totals the time away", () => {
    const log = logBuilder();
    for (let i = 0; i < 3; i++) log.type(3).add("blur").wait(2000).add("focus");
    expect(buildReport(log.events, { typed: 9, pasted: 0 }).focus).toEqual({ leaves: 3, awayMs: 6000 });
  });

  it("does not invent time away when the tab was closed while hidden", () => {
    const log = logBuilder().type(3).add("hidden").wait(86_400_000).add("session").type(3);
    const r = buildReport(log.events, { typed: 6, pasted: 0 });
    expect(r.focus).toEqual({ leaves: 1, awayMs: 0 });
  });
});

describe("deletions and revisions", () => {
  it("counts deleted characters and groups a run of backspaces as one deletion", () => {
    const log = logBuilder().type(20).backspace(5).type(10).wait(5000).backspace(3);
    const r = buildReport(log.events, { typed: 22, pasted: 0 });
    expect(r.edits.deletedChars).toBe(8);
    expect(r.edits.deletions).toBe(2);
    expect(r.edits.typedChars).toBe(30);
  });

  it("counts each visit to earlier text as one revision", () => {
    const log = logBuilder()
      .type(50) // writing at the end
      .type(4, 150, 30) // went back: one revision, four keystrokes
      .backspace(2, 120, 30)
      .type(20) // back at the end
      .add("replace", { ins: 5, del: 7, insPasted: 0, tail: 12 }); // second revision
    expect(buildReport(log.events, { typed: 70, pasted: 0 }).edits.revisions).toBe(2);
  });

  it("counts undo, redo and cursor jumps", () => {
    const log = logBuilder().type(5).add("undo").add("undo").add("redo").add("cursor").add("cursor").add("cursor");
    expect(buildReport(log.events, { typed: 5, pasted: 0 }).edits).toMatchObject({ undos: 2, redos: 1, cursorJumps: 3 });
  });

  it("does not count pasted characters as typed", () => {
    const log = logBuilder().type(10).paste(500);
    expect(buildReport(log.events, { typed: 10, pasted: 500 }).edits.typedChars).toBe(10);
  });
});

describe("process score", () => {
  it("flags text typed start to finish at a steady pace with no edits", () => {
    const log = logBuilder().type(900, 140);
    const result = scoreProcess(extractProcessFeatures(log.events));
    expect(result.verdict).toBe("transcription-like");
    expect(result.score).toBeLessThan(SCORING.transcriptionBelow);
  });

  it("still flags transcription with human-looking jitter and the odd typo", () => {
    const log = logBuilder();
    for (let i = 0; i < 800; i++) log.type(1, 90 + ((i * 37) % 120));
    log.backspace(4).type(4);
    expect(scoreProcess(extractProcessFeatures(log.events)).verdict).toBe("transcription-like");
  });

  it("recognises messy, stop-start writing as composing", () => {
    const log = logBuilder();
    for (let sentence = 0; sentence < 12; sentence++) {
      for (let i = 0; i < 60; i++) log.type(1, 70 + ((i * 53 + sentence * 17) % 330));
      log.wait(4000).backspace(8).type(10);
      if (sentence % 3 === 2) log.wait(6000).type(12, 160, 200).backspace(5, 120, 200);
    }
    const result = scoreProcess(extractProcessFeatures(log.events));
    expect(result.verdict).toBe("organic");
    expect(result.score).toBeGreaterThanOrEqual(SCORING.organicFrom);
  });

  it("does not judge a very short document", () => {
    const result = scoreProcess(extractProcessFeatures(logBuilder().type(40).events));
    expect(result.verdict).toBe("insufficient");
    expect(result.score).toBeNull();
  });

  it("measures the underlying signals correctly", () => {
    const log = logBuilder().type(100, 100).wait(3000).type(50, 100, 10).backspace(15);
    const f = extractProcessFeatures(log.events);
    expect(f.typedChars).toBe(150);
    expect(f.deletedChars).toBe(15);
    expect(f.revisionRatio).toBeCloseTo(0.1);
    expect(f.endShare).toBeCloseTo(100 / 150);
    expect(f.pauses).toBe(1);
    expect(f.rhythmVariation).toBeCloseTo(0);
    expect(f.typingCpm).toBeCloseTo(600);
  });

  it("does not count the break between two sittings as a pause", () => {
    const log = logBuilder().type(100, 100).wait(3_600_000).add("session").type(100, 100);
    expect(extractProcessFeatures(log.events).pauses).toBe(0);
  });

  it("warns when the typing is faster than a person can type", () => {
    const fast = scoreProcess(extractProcessFeatures(logBuilder().type(400, 20).events));
    expect(fast.warnings).toHaveLength(1);
    expect(fast.warnings[0]).toContain("faster than people type");
    const normal = scoreProcess(extractProcessFeatures(logBuilder().type(400, 180).events));
    expect(normal.warnings).toHaveLength(0);
  });

  it("never scores above 100 or below 0", () => {
    const wild = scoreProcess({ typedChars: 5000, deletedChars: 4000, revisionRatio: 0.8, endShare: 0, pauses: 900, pausesPer100: 18, rhythmVariation: 3, typingCpm: 200 });
    expect(wild.score).toBe(100);
    const flat = scoreProcess({ typedChars: 5000, deletedChars: 0, revisionRatio: 0, endShare: 1, pauses: 0, pausesPer100: 0, rhythmVariation: 0, typingCpm: 400 });
    expect(flat.score).toBe(0);
  });
});
