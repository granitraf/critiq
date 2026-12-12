/**
 * Turns the event log into something a player can scrub through: the
 * document after every event, plus a compressed playback clock.
 *
 * The replay is rebuilt from the same server-side steps that produced the
 * stored document, so what you watch is what the server actually accepted.
 */
import { Step } from "@tiptap/pm/transform";
import type { Node as PMNode } from "@tiptap/pm/model";
import type { EventType, LoggedEvent } from "@/features/provenance/protocol";
import { EMPTY_DOC, schema } from "@/features/provenance/schema";
import { formatDateTime, formatDuration, formatNumber } from "@/lib/format";

/** Long silences are shortened to this in playback. */
export const MAX_GAP_MS = 1200;

export type Frame = {
  /** Real time of the event. */
  t: number;
  /** Position on the playback clock, in ms. */
  at: number;
  doc: PMNode;
  caret: number | null;
  type: EventType | "start";
  note?: string;
};

export type Marker = { at: number; kind: "paste" | "away"; label: string };

export type Timeline = { frames: Frame[]; duration: number; markers: Marker[]; broken: boolean };

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

export function buildTimeline(events: LoggedEvent[]): Timeline {
  let doc = schema.nodeFromJSON(EMPTY_DOC);
  let caret: number | null = null;
  let at = 0;
  let awaySince: number | null = null;
  let broken = false;
  const frames: Frame[] = [{ t: events[0]?.t ?? 0, at: 0, doc, caret: null, type: "start" }];
  const markers: Marker[] = [];

  for (let i = 0; i < events.length && !broken; i++) {
    const e = events[i];
    if (i > 0) at += Math.max(0, Math.min(e.t - events[i - 1].t, MAX_GAP_MS));
    let note: string | undefined;

    if (Array.isArray(e.payload.steps)) {
      try {
        for (const json of e.payload.steps) {
          const result = Step.fromJSON(schema, json).apply(doc);
          if (!result.doc) throw new Error(result.failed ?? "step failed");
          doc = result.doc;
        }
      } catch {
        broken = true;
        break;
      }
      caret = num(e.payload.pos);
    }

    switch (e.type) {
      case "paste":
      case "drop": {
        const len = num(e.payload.insPasted);
        note = `${e.type === "drop" ? "Dropped in" : "Pasted"} ${formatNumber(len)} character${len === 1 ? "" : "s"}`;
        markers.push({ at, kind: "paste", label: note });
        break;
      }
      case "blur":
      case "hidden":
        if (awaySince === null) {
          awaySince = e.t;
          note = "Left the window";
          markers.push({ at, kind: "away", label: note });
        }
        break;
      case "focus":
      case "visible":
        if (awaySince !== null) {
          note = `Back after ${formatDuration(e.t - awaySince)}`;
          awaySince = null;
        }
        break;
      case "session":
        awaySince = null;
        note = i === 0 ? `Started ${formatDateTime(e.t)}` : `Came back to it ${formatDateTime(e.t)}`;
        break;
      case "cursor":
        caret = num(e.payload.to);
        break;
      case "undo":
        note = "Undo";
        break;
      case "redo":
        note = "Redo";
        break;
      case "move":
        note = "Moved text within the document";
        break;
    }

    frames.push({ t: e.t, at, doc, caret, type: e.type, note });
  }

  return { frames, duration: at, markers, broken };
}

/** Index of the last frame at or before a playback position. */
export function frameAt(frames: Frame[], position: number): number {
  let lo = 0;
  let hi = frames.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (frames[mid].at <= position) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}
