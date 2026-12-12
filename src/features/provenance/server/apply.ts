/**
 * The server's side of the bargain. Pure function, no database:
 * (current document, incoming log items) → (new document, events to store),
 * or a RuleViolation if the browser sent something the rules do not allow.
 *
 * Nothing the browser says about a document is taken on trust. The server
 * replays each edit step on its own copy with its own schema, and checks:
 *   1. no surviving pasted character lost its mark;
 *   2. anything declared as a paste or drop arrived fully marked;
 *   3. text "moved inside the editor" matches what the server itself saw
 *      being copied, mark for mark;
 *   4. nothing large slipped in disguised as typing.
 */
import { Node as PMNode } from "@tiptap/pm/model";
import { Step, type StepMap } from "@tiptap/pm/transform";
import { schema } from "../schema";
import { BULK_THRESHOLD, countText, flatten, flattenRanges, insertedRanges, pastedSurvives, type Flat } from "../rules";
import type { EditPayload, EventType, LogItem, TxItem } from "../protocol";

export class RuleViolation extends Error {
  constructor(
    public code:
      "bad-step" | "invalid-document" | "pasted-mark-removed" | "paste-not-marked" | "bulk-insert-not-marked" | "internal-paste-mismatch" | "bad-range",
    message: string,
  ) {
    super(message);
    this.name = "RuleViolation";
  }
}

export type ApplyState = {
  doc: PMNode;
  /** What the server saw being copied inside the editor most recently. */
  clipboard: Flat | null;
  /** Timestamp of the latest stored event; time never runs backwards. */
  lastTime: number;
};

export type NewEvent = { type: EventType; t: number; payload: Record<string, unknown> };

export function docFromJSON(json: unknown): PMNode {
  return PMNode.fromJSON(schema, json);
}

function sameFlat(a: Flat, b: Flat) {
  return a.text === b.text && a.mask === b.mask;
}

function applyTx(state: ApplyState, item: TxItem): { doc: PMNode; type: EventType; payload: EditPayload } {
  const before = state.doc;
  let doc = before;
  const maps: StepMap[] = [];
  for (const json of item.steps) {
    let step: Step;
    try {
      step = Step.fromJSON(schema, json);
    } catch (err) {
      throw new RuleViolation("bad-step", `Unreadable edit step: ${(err as Error).message}`);
    }
    let result: ReturnType<Step["apply"]>;
    try {
      result = step.apply(doc);
    } catch (err) {
      // Positions outside the document make ProseMirror throw, not fail.
      throw new RuleViolation("bad-step", `Edit step does not apply: ${(err as Error).message}`);
    }
    if (result.failed || !result.doc) throw new RuleViolation("bad-step", `Edit step does not apply: ${result.failed}`);
    doc = result.doc;
    maps.push(step.getMap());
  }
  try {
    doc.check();
  } catch (err) {
    throw new RuleViolation("invalid-document", `Edit produced an invalid document: ${(err as Error).message}`);
  }

  // 1. Pasted text that survived the edit must still be marked.
  if (!pastedSurvives(before, maps, doc)) {
    throw new RuleViolation("pasted-mark-removed", "The edit removed the pasted mark from text that is still in the document.");
  }

  const ranges = insertedRanges(maps);
  const inserted = countText(doc, ranges);

  switch (item.origin) {
    case "paste":
    case "drop":
    case "bulk":
      // 2. Pasted content must arrive marked.
      if (inserted.typed > 0) throw new RuleViolation("paste-not-marked", "Pasted content arrived without the pasted mark.");
      break;
    case "internal-paste": {
      // 3. Must be exactly what the server saw being copied.
      if (!state.clipboard || !sameFlat(flattenRanges(doc, ranges), state.clipboard)) {
        throw new RuleViolation("internal-paste-mismatch", "Text pasted from inside the editor does not match what was copied.");
      }
      break;
    }
    case "internal-drop": {
      const ref = item.ref;
      if (!ref || ref.from >= ref.to || ref.to > before.content.size) {
        throw new RuleViolation("bad-range", "A move inside the editor did not say where the text came from.");
      }
      const source = flatten(before.slice(ref.from, ref.to).content);
      if (!sameFlat(flattenRanges(doc, ranges), source)) {
        throw new RuleViolation("internal-paste-mismatch", "Text moved inside the editor does not match its source.");
      }
      break;
    }
    case "undo":
    case "redo":
      // Undo and redo restore earlier content with the marks it had.
      break;
    default:
      // 4. Typing does not arrive in large unmarked chunks.
      if (inserted.typed > BULK_THRESHOLD) {
        throw new RuleViolation("bulk-insert-not-marked", `More than ${BULK_THRESHOLD} characters arrived at once without the pasted mark.`);
      }
  }

  // Statistics for the report, computed here so they cannot be faked.
  const beforeCount = countText(before);
  const afterCount = countText(doc);
  const ins = inserted.typed + inserted.pasted;
  const del = beforeCount.typed + beforeCount.pasted + ins - (afterCount.typed + afterCount.pasted);

  let pos = ranges.length ? ranges[ranges.length - 1].to : -1;
  if (pos < 0) {
    // Nothing inserted: use where the first deletion happened.
    for (let i = 0; i < maps.length && pos < 0; i++) {
      maps[i].forEach((_os, _oe, newStart) => {
        if (pos >= 0) return;
        let p = newStart;
        for (let j = i + 1; j < maps.length; j++) p = maps[j].map(p, 1);
        pos = p;
      });
    }
  }
  if (pos < 0) pos = 0;
  pos = Math.min(pos, doc.content.size);
  const tailCount = countText(doc, [{ from: pos, to: doc.content.size }]);

  let type: EventType;
  if (item.origin === "paste" || item.origin === "bulk") type = "paste";
  else if (item.origin === "drop") type = "drop";
  else if (item.origin === "internal-paste" || item.origin === "internal-drop") type = "move";
  else if (item.origin === "undo" || item.origin === "redo") type = item.origin;
  else if (item.origin === "normalize") type = "format";
  else if (ins > 0 && del > 0) type = "replace";
  else if (ins > 0) type = "insert";
  else if (del > 0) type = "delete";
  else type = "format";

  return {
    doc,
    type,
    payload: {
      origin: item.origin,
      steps: item.steps,
      ins,
      del,
      insPasted: inserted.pasted,
      tail: tailCount.typed + tailCount.pasted,
      pos,
    },
  };
}

/**
 * Apply a batch of log items in order. All-or-nothing: a single violation
 * rejects the whole batch and the stored document does not change.
 */
export function applyItems(start: ApplyState, items: LogItem[], now: number): { state: ApplyState; events: NewEvent[] } {
  const state: ApplyState = { ...start };
  const events: NewEvent[] = [];
  for (const item of items) {
    // The browser's clock is only a claim: never later than now, never
    // earlier than the event before it.
    const t = Math.max(state.lastTime, Math.min(item.t, now + 2000));
    state.lastTime = t;
    const size = state.doc.content.size;

    switch (item.kind) {
      case "tx": {
        const result = applyTx(state, item);
        state.doc = result.doc;
        events.push({ type: result.type, t, payload: result.payload });
        break;
      }
      case "copy": {
        if (item.from >= item.to || item.to > size) throw new RuleViolation("bad-range", "Copy range is outside the document.");
        state.clipboard = flatten(state.doc.slice(item.from, item.to).content);
        events.push({ type: "copy", t, payload: { from: item.from, to: item.to, len: state.clipboard.text.length } });
        break;
      }
      case "sel":
        events.push({ type: "cursor", t, payload: { from: Math.min(item.from, size), to: Math.min(item.to, size) } });
        break;
      case "focus":
        events.push({ type: item.state, t, payload: {} });
        break;
      case "session":
        events.push({ type: "session", t, payload: {} });
        break;
    }
  }
  return { state, events };
}
