/**
 * Paste tagging, server side. The server trusts nothing the browser says:
 * these tests send it the edits a tampered browser might send.
 */
import { describe, expect, it } from "vitest";
import { AddMarkStep, RemoveMarkStep, ReplaceStep } from "@tiptap/pm/transform";
import { Fragment, Slice, type Node as PMNode } from "@tiptap/pm/model";
import { undo } from "@tiptap/pm/history";
import { applyItems, RuleViolation, type ApplyState } from "@/features/provenance/server/apply";
import { parseBatch, type LogItem, type TxItem } from "@/features/provenance/protocol";
import type { Origin } from "@/features/provenance/guard";
import { BULK_THRESHOLD } from "@/features/provenance/rules";
import { doc, makeEditor, p, pasted, schema, show, typed, type TestEditor } from "./helpers";

const NOW = 1_800_000_000_000;
const pastedMark = schema.marks.pasted.create();

const start = (document: PMNode): ApplyState => ({ doc: document, clipboard: null, lastTime: 0 });
const tx = (origin: Origin, steps: { toJSON(): unknown }[], extra: Partial<TxItem> = {}): TxItem => ({
  kind: "tx",
  t: NOW,
  origin,
  steps: steps.map((s) => s.toJSON()),
  ...extra,
});
const insert = (pos: number, node: PMNode) => new ReplaceStep(pos, pos, new Slice(Fragment.from(node), 0, 0));
const replace = (from: number, to: number, node: PMNode) => new ReplaceStep(from, to, new Slice(Fragment.from(node), 0, 0));
const remove = (from: number, to: number) => new ReplaceStep(from, to, Slice.empty);

function violation(fn: () => unknown): string {
  try {
    fn();
  } catch (err) {
    if (err instanceof RuleViolation) return err.code;
    throw err;
  }
  return "accepted";
}

describe("ordinary writing is accepted", () => {
  it("applies typing and records what happened", () => {
    const { state, events } = applyItems(start(doc(p(typed("helo")))), [tx("input", [insert(4, typed("l"))])], NOW);
    expect(show(state.doc)).toBe("hello");
    expect(events[0].type).toBe("insert");
    expect(events[0].payload).toMatchObject({ ins: 1, del: 0, insPasted: 0, tail: 1 });
  });

  it("records typing at the end with no text after it", () => {
    const { events } = applyItems(start(doc(p(typed("hell")))), [tx("input", [insert(5, typed("o"))])], NOW);
    expect(events[0].payload).toMatchObject({ ins: 1, tail: 0 });
  });

  it("records deletions and replacements", () => {
    const { state, events } = applyItems(
      start(doc(p(typed("hello world")))),
      [tx("input", [remove(6, 12)]), tx("input", [replace(1, 6, typed("bye"))])],
      NOW,
    );
    expect(show(state.doc)).toBe("bye");
    expect(events.map((e) => e.type)).toEqual(["delete", "replace"]);
    expect(events[0].payload).toMatchObject({ ins: 0, del: 6 });
    expect(events[1].payload).toMatchObject({ ins: 3, del: 5 });
  });

  it("accepts a properly marked paste and counts it", () => {
    const { state, events } = applyItems(start(doc(p(typed("ab")))), [tx("paste", [insert(2, pasted("XYZ"))])], NOW);
    expect(show(state.doc)).toBe("a[XYZ]b");
    expect(events[0].type).toBe("paste");
    expect(events[0].payload).toMatchObject({ ins: 3, insPasted: 3 });
  });

  it("accepts deleting pasted text", () => {
    const { state } = applyItems(start(doc(p(typed("a"), pasted("PASTED"), typed("b")))), [tx("input", [remove(3, 6)])], NOW);
    expect(show(state.doc)).toBe("a[PED]b");
  });

  it("accepts bold on pasted text", () => {
    const step = new AddMarkStep(1, 7, schema.marks.bold.create());
    const { state, events } = applyItems(start(doc(p(pasted("PASTED")))), [tx("input", [step])], NOW);
    expect(show(state.doc)).toBe("[PASTED]");
    expect(events[0].type).toBe("format");
  });
});

describe("links", () => {
  const link = schema.marks.link.create({ href: "https://example.com" });

  it("accepts a link on pasted text and keeps the pasted mark", () => {
    const before = doc(p(typed("see "), pasted("PASTED")));
    const { state } = applyItems(start(before), [tx("input", [new AddMarkStep(5, 11, link)])], NOW);
    expect(show(state.doc)).toBe("see [PASTED]");
    expect(state.doc.nodeAt(5)?.marks.map((m) => m.type.name).sort()).toEqual(["link", "pasted"]);
  });

  it("rejects using a link to take the pasted mark off", () => {
    const before = doc(p(typed("see "), pasted("PASTED")));
    const steps = [new AddMarkStep(5, 11, link), new RemoveMarkStep(5, 11, pastedMark)];
    expect(violation(() => applyItems(start(before), [tx("input", steps)], NOW))).toBe("pasted-mark-removed");
    // ...or swapping the pasted text for a linked, unmarked copy of itself.
    const text = "a".repeat(BULK_THRESHOLD + 10);
    const copy = schema.text(text, [link]);
    expect(violation(() => applyItems(start(doc(p(pasted(text)))), [tx("input", [replace(1, 1 + text.length, copy)])], NOW))).toBe(
      "bulk-insert-not-marked",
    );
  });
});

describe("stripped or missing pasted marks are rejected", () => {
  it("rejects removing the pasted mark", () => {
    const state = start(doc(p(pasted("PASTED"))));
    expect(violation(() => applyItems(state, [tx("input", [new RemoveMarkStep(1, 7, pastedMark)])], NOW))).toBe("pasted-mark-removed");
  });

  it("rejects removing it from part of a run, or under any claimed origin", () => {
    const state = start(doc(p(pasted("PASTED"))));
    for (const origin of ["input", "undo", "redo", "paste", "normalize"] as Origin[]) {
      expect(violation(() => applyItems(state, [tx(origin, [new RemoveMarkStep(2, 4, pastedMark)])], NOW))).toBe("pasted-mark-removed");
    }
  });

  it("rejects a paste whose content is not marked", () => {
    const state = start(doc(p(typed("ab"))));
    expect(violation(() => applyItems(state, [tx("paste", [insert(2, typed("XYZ"))])], NOW))).toBe("paste-not-marked");
    expect(violation(() => applyItems(state, [tx("drop", [insert(2, typed("XYZ"))])], NOW))).toBe("paste-not-marked");
  });

  it("rejects a paste that is only partly marked", () => {
    const state = start(doc(p(typed("ab"))));
    const steps = [insert(2, pasted("XYZ")), insert(5, typed("unmarked"))];
    expect(violation(() => applyItems(state, [tx("paste", steps)], NOW))).toBe("paste-not-marked");
  });

  it(`rejects more than ${BULK_THRESHOLD} unmarked characters arriving as "typing"`, () => {
    const state = start(doc(p(typed("ab"))));
    const ok = "x".repeat(BULK_THRESHOLD);
    expect(violation(() => applyItems(state, [tx("input", [insert(2, typed(ok))])], NOW))).toBe("accepted");
    expect(violation(() => applyItems(state, [tx("input", [insert(2, typed(ok + "x"))])], NOW))).toBe("bulk-insert-not-marked");
  });

  it("rejects swapping pasted text for an unmarked copy of itself", () => {
    const text = "a".repeat(BULK_THRESHOLD + 10);
    const state = start(doc(p(pasted(text))));
    expect(violation(() => applyItems(state, [tx("input", [replace(1, 1 + text.length, typed(text))])], NOW))).toBe(
      "bulk-insert-not-marked",
    );
  });

  it("rejects unreadable steps and steps that break the document", () => {
    const state = start(doc(p(typed("ab"))));
    const junk: LogItem = { kind: "tx", t: NOW, origin: "input", steps: [{ stepType: "nope" }] };
    expect(violation(() => applyItems(state, [junk], NOW))).toBe("bad-step");
    expect(violation(() => applyItems(state, [tx("input", [remove(50, 60)])], NOW))).toBe("bad-step");
  });

  it("rejects the whole batch and leaves the document untouched", () => {
    const state = start(doc(p(pasted("PASTED"))));
    const items = [tx("input", [insert(7, typed("!"))]), tx("input", [new RemoveMarkStep(1, 7, pastedMark)])];
    expect(violation(() => applyItems(state, items, NOW))).toBe("pasted-mark-removed");
    expect(show(state.doc)).toBe("[PASTED]");
  });
});

describe("text moved inside the editor", () => {
  const base = () => start(doc(p(typed("hello "), pasted("PASTED"), typed(" end"))));
  const copy = (from: number, to: number): LogItem => ({ kind: "copy", t: NOW, from, to });

  it("accepts typed text copied and pasted back as typed", () => {
    const { state, events } = applyItems(base(), [copy(1, 6), tx("internal-paste", [insert(17, typed("hello"))])], NOW);
    expect(show(state.doc)).toBe("hello [PASTED] endhello");
    expect(events.map((e) => e.type)).toEqual(["copy", "move"]);
  });

  it("accepts pasted text copied and pasted back as pasted", () => {
    const { state } = applyItems(base(), [copy(7, 13), tx("internal-paste", [insert(17, pasted("PASTED"))])], NOW);
    expect(show(state.doc)).toBe("hello [PASTED] end[PASTED]");
  });

  it("rejects pasted text coming back as typed", () => {
    const items = [copy(7, 13), tx("internal-paste", [insert(17, typed("PASTED"))])];
    expect(violation(() => applyItems(base(), items, NOW))).toBe("internal-paste-mismatch");
  });

  it("rejects an 'internal paste' of text that was never copied", () => {
    expect(violation(() => applyItems(base(), [tx("internal-paste", [insert(17, typed("smuggled"))])], NOW))).toBe(
      "internal-paste-mismatch",
    );
    const items = [copy(1, 6), tx("internal-paste", [insert(17, typed("other"))])];
    expect(violation(() => applyItems(base(), items, NOW))).toBe("internal-paste-mismatch");
  });

  it("checks a drag inside the editor against where the text came from", () => {
    const move = [remove(1, 6), insert(12, typed("hello"))];
    const ok = applyItems(base(), [tx("internal-drop", move, { ref: { from: 1, to: 6 } })], NOW);
    expect(show(ok.state.doc)).toBe(" [PASTED] endhello");
    const launder = [remove(7, 13), insert(11, typed("PASTED"))];
    expect(violation(() => applyItems(base(), [tx("internal-drop", launder, { ref: { from: 7, to: 13 } })], NOW))).toBe(
      "internal-paste-mismatch",
    );
    expect(violation(() => applyItems(base(), [tx("internal-drop", move)], NOW))).toBe("bad-range");
  });
});

describe("timestamps and input validation", () => {
  it("never lets time run backwards or ahead of the server clock", () => {
    const items: LogItem[] = [
      { kind: "session", t: NOW - 5000 },
      { kind: "focus", t: NOW - 9000, state: "blur" },
      { kind: "focus", t: NOW + 60_000, state: "focus" },
    ];
    const { events } = applyItems(start(doc(p())), items, NOW);
    expect(events.map((e) => e.t)).toEqual([NOW - 5000, NOW - 5000, NOW + 2000]);
  });

  it("refuses malformed batches", () => {
    expect(() => parseBatch({ batchId: "abcdefgh", version: 0, items: [] })).toThrow();
    expect(() => parseBatch({ batchId: "abcdefgh", version: 0, items: [{ kind: "tx", t: 1, origin: "magic", steps: [{}] }] })).toThrow();
    expect(() => parseBatch({ batchId: "abcdefgh", version: -1, items: [{ kind: "session", t: 1 }] })).toThrow();
    expect(parseBatch({ batchId: "abcdefgh", version: 3, items: [{ kind: "session", t: 1 }] }).version).toBe(3);
  });
});

describe("an honest editor and the server always agree", () => {
  /** Replay everything the editor did through the server and compare. */
  function serverCopy(ed: TestEditor, initial: PMNode) {
    const items = ed.log.map(({ steps, origin }): LogItem => ({ kind: "tx", t: NOW, origin, steps }));
    return applyItems(start(initial), items, NOW);
  }

  it("for typing, pasting, typing inside a paste, bulk inserts and undo", () => {
    const initial = doc(p());
    const ed = makeEditor(initial);
    ed.cursor(1).type("My own words. ");
    ed.paste("Something pasted from elsewhere.");
    ed.type(" More of mine");
    ed.cursor(20).type("xx"); // inside the pasted run
    ed.cursor(ed.doc.content.size - 1);
    ed.insertChunk("A long chunk that arrives all at once without any paste event at all.");
    ed.dispatch(ed.state.tr.delete(3, 8));
    undo(ed.state, (tr) => ed.dispatch(tr));
    ed.dispatch(ed.state.tr.addMark(1, 30, schema.marks.bold.create()));

    const { state, events } = serverCopy(ed, initial);
    expect(state.doc.eq(ed.doc)).toBe(true);
    expect(events.filter((e) => e.type === "paste")).toHaveLength(2);
    expect(show(ed.doc)).toContain("[Somet]xx[hing pasted from elsewhere.]");
  });
});
