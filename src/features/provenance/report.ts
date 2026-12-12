/**
 * The provenance report: plain numbers about how a document was written,
 * computed from the server's event log. Pure: events in, report out.
 */
import type { LoggedEvent } from "./protocol";
import { extractProcessFeatures, scoreProcess, type ProcessScore } from "./score";

export const REPORT = {
  /** Gaps longer than this are not counted as writing time. */
  idleMs: 30_000,
  /** Deletions closer together than this count as one deletion. */
  deletionBurstMs: 1500,
} as const;

export type Report = {
  chars: { total: number; typed: number; pasted: number; typedPct: number; pastedPct: number };
  time: { activeMs: number; firstAt: number | null; lastAt: number | null; sessions: number };
  pastes: { count: number; chars: number; largest: number };
  focus: { leaves: number; awayMs: number };
  edits: {
    typedChars: number;
    deletedChars: number;
    /** Separate bursts of deleting. */
    deletions: number;
    /** Times the writer went back into earlier text and changed it. */
    revisions: number;
    undos: number;
    redos: number;
    cursorJumps: number;
    moves: number;
  };
  process: ProcessScore;
  eventCount: number;
};

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

export function buildReport(events: LoggedEvent[], finalChars: { typed: number; pasted: number }): Report {
  const total = finalChars.typed + finalChars.pasted;
  const report: Report = {
    chars: {
      total,
      typed: finalChars.typed,
      pasted: finalChars.pasted,
      typedPct: total ? (finalChars.typed / total) * 100 : 0,
      pastedPct: total ? (finalChars.pasted / total) * 100 : 0,
    },
    time: { activeMs: 0, firstAt: events[0]?.t ?? null, lastAt: events[events.length - 1]?.t ?? null, sessions: 0 },
    pastes: { count: 0, chars: 0, largest: 0 },
    focus: { leaves: 0, awayMs: 0 },
    edits: { typedChars: 0, deletedChars: 0, deletions: 0, revisions: 0, undos: 0, redos: 0, cursorJumps: 0, moves: 0 },
    process: scoreProcess(extractProcessFeatures(events)),
    eventCount: events.length,
  };

  let blurred = false;
  let hidden = false;
  let awaySince: number | null = null;
  let prevT: number | null = null;
  let lastDeleteAt: number | null = null;
  let inRevision = false;

  const leave = (t: number) => {
    if (awaySince === null) {
      awaySince = t;
      report.focus.leaves++;
    }
  };
  const comeBack = (t: number) => {
    if (awaySince !== null && !blurred && !hidden) {
      report.focus.awayMs += Math.max(0, t - awaySince);
      awaySince = null;
    }
  };

  for (const e of events) {
    // Writing time: gaps between consecutive events while the writer was
    // present, ignoring anything long enough to be a break.
    if (prevT !== null && awaySince === null && e.type !== "session") {
      const gap = e.t - prevT;
      if (gap > 0 && gap <= REPORT.idleMs) report.time.activeMs += gap;
    }
    prevT = e.t;

    switch (e.type) {
      case "session":
        // A fresh page load. If the last sitting ended while away we do not
        // know how long for, so that stretch is not added to time away.
        report.time.sessions++;
        blurred = hidden = false;
        awaySince = null;
        break;
      case "blur":
        blurred = true;
        leave(e.t);
        break;
      case "hidden":
        hidden = true;
        leave(e.t);
        break;
      case "focus":
        blurred = false;
        comeBack(e.t);
        break;
      case "visible":
        hidden = false;
        comeBack(e.t);
        break;
      case "paste":
      case "drop": {
        const len = num(e.payload.insPasted);
        report.pastes.count++;
        report.pastes.chars += len;
        report.pastes.largest = Math.max(report.pastes.largest, len);
        break;
      }
      case "undo":
        report.edits.undos++;
        break;
      case "redo":
        report.edits.redos++;
        break;
      case "cursor":
        report.edits.cursorJumps++;
        break;
      case "move":
        report.edits.moves++;
        break;
      case "insert":
      case "replace":
      case "delete": {
        const del = num(e.payload.del);
        report.edits.typedChars += Math.max(0, num(e.payload.ins) - num(e.payload.insPasted));
        report.edits.deletedChars += del;
        if (del > 0) {
          if (lastDeleteAt === null || e.t - lastDeleteAt > REPORT.deletionBurstMs) report.edits.deletions++;
          lastDeleteAt = e.t;
        }
        // A revision is a visit to earlier text: one or more edits in a row
        // that are not at the end of the document.
        if (num(e.payload.tail) > 0) {
          if (!inRevision) report.edits.revisions++;
          inRevision = true;
        } else {
          inRevision = false;
        }
        break;
      }
    }
  }
  return report;
}
