/**
 * What the browser sends to the server, and what the server stores.
 * The browser sends small log items; it never sends a whole document.
 */
import type { Origin } from "./guard";
import type { Range } from "./rules";

export type TxItem = {
  kind: "tx";
  t: number;
  origin: Origin;
  /** ProseMirror steps as JSON, in the order they were applied. */
  steps: unknown[];
  /** For internal-drop: where the dragged text came from. */
  ref?: Range;
};
export type CopyItem = { kind: "copy"; t: number; from: number; to: number };
export type CursorItem = { kind: "sel"; t: number; from: number; to: number };
export type FocusItem = { kind: "focus"; t: number; state: "blur" | "focus" | "hidden" | "visible" };
export type SessionItem = { kind: "session"; t: number };
export type LogItem = TxItem | CopyItem | CursorItem | FocusItem | SessionItem;

export type Batch = { batchId: string; version: number; items: LogItem[] };

export const MAX_BATCH_ITEMS = 5000;

/** The `type` column of the Event table. */
export type EventType =
  | "insert"
  | "delete"
  | "replace"
  | "paste"
  | "drop"
  | "move"
  | "format"
  | "undo"
  | "redo"
  | "copy"
  | "cursor"
  | "blur"
  | "focus"
  | "hidden"
  | "visible"
  | "session";

/** Payload stored with every event that changed the document. */
export type EditPayload = {
  origin: Origin;
  steps: unknown[];
  /** Characters this edit added that are still there once it finished. */
  ins: number;
  /** Characters that existed before this edit and were removed by it. */
  del: number;
  /** How many of the added characters carry the pasted mark. */
  insPasted: number;
  /** Characters of text after the edit position (0 = writing at the end). */
  tail: number;
  /** Where the edit ended, for the replay cursor. */
  pos: number;
};

/** One row of the log, as the report and replay modules read it. */
export type LoggedEvent = {
  seq: number;
  type: EventType;
  /** Milliseconds since epoch, as reported by the browser (clamped by the server). */
  t: number;
  payload: Record<string, unknown>;
};

const ORIGINS: ReadonlySet<string> = new Set(["input", "cut", "paste", "drop", "bulk", "internal-paste", "internal-drop", "undo", "redo", "normalize"]);
const FOCUS_STATES: ReadonlySet<string> = new Set(["blur", "focus", "hidden", "visible"]);

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isPos = (v: unknown): v is number => isNum(v) && Number.isInteger(v) && v >= 0;

function parseItem(raw: unknown): LogItem {
  if (!raw || typeof raw !== "object") throw new Error("item is not an object");
  const item = raw as Record<string, unknown>;
  if (!isNum(item.t)) throw new Error("item has no timestamp");
  switch (item.kind) {
    case "tx": {
      if (typeof item.origin !== "string" || !ORIGINS.has(item.origin)) throw new Error("unknown origin");
      if (!Array.isArray(item.steps) || item.steps.length === 0) throw new Error("tx has no steps");
      const ref = item.ref as Record<string, unknown> | undefined;
      if (ref !== undefined && (!ref || !isPos(ref.from) || !isPos(ref.to))) throw new Error("bad ref");
      return {
        kind: "tx",
        t: item.t,
        origin: item.origin as Origin,
        steps: item.steps,
        ref: ref ? { from: ref.from as number, to: ref.to as number } : undefined,
      };
    }
    case "copy":
    case "sel":
      if (!isPos(item.from) || !isPos(item.to)) throw new Error("bad range");
      return { kind: item.kind, t: item.t, from: item.from, to: item.to };
    case "focus":
      if (typeof item.state !== "string" || !FOCUS_STATES.has(item.state)) throw new Error("bad focus state");
      return { kind: "focus", t: item.t, state: item.state as FocusItem["state"] };
    case "session":
      return { kind: "session", t: item.t };
    default:
      throw new Error("unknown item kind");
  }
}

/** Validate an untrusted request body. Throws with a readable reason. */
export function parseBatch(raw: unknown): Batch {
  if (!raw || typeof raw !== "object") throw new Error("body is not an object");
  const body = raw as Record<string, unknown>;
  if (typeof body.batchId !== "string" || body.batchId.length < 8 || body.batchId.length > 64) throw new Error("bad batchId");
  if (!isPos(body.version)) throw new Error("bad version");
  if (!Array.isArray(body.items) || body.items.length === 0) throw new Error("no items");
  if (body.items.length > MAX_BATCH_ITEMS) throw new Error("too many items");
  return { batchId: body.batchId, version: body.version, items: body.items.map(parseItem) };
}
