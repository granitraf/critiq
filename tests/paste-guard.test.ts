/**
 * Paste tagging, editor side. Each test is a way someone might try to get
 * pasted text to look typed; the guard has to win every time.
 */
import { describe, expect, it } from "vitest";
import { Fragment, Slice } from "@tiptap/pm/model";
import { redo, undo } from "@tiptap/pm/history";
import { setBlockType, wrapIn } from "@tiptap/pm/commands";
import { guardKey } from "@/features/provenance/guard";
import { BULK_THRESHOLD, countText, markSlicePasted } from "@/features/provenance/rules";
import { boldPasted, doc, makeEditor, p, pasted, schema, show, typed } from "./helpers";

const pastedType = schema.marks.pasted;
const LONG = "The quick brown fox jumps over the lazy dog and keeps on running."; // 65 chars

describe("the schema itself", () => {
  it("has no mark that can push the pasted mark out", () => {
    for (const mark of Object.values(schema.marks)) {
      if (mark === pastedType) continue;
      expect(mark.excludes(pastedType), `${mark.name} excludes pasted`).toBe(false);
    }
    expect(schema.marks.code).toBeUndefined();
  });

  it("allows the pasted mark in every block that holds text", () => {
    for (const node of Object.values(schema.nodes)) {
      if (node.inlineContent) expect(node.allowsMarkType(pastedType), node.name).toBe(true);
    }
    expect(schema.nodes.codeBlock).toBeUndefined();
  });

  it("does not let typing at the edge of pasted text inherit the mark", () => {
    expect(pastedType.spec.inclusive).toBe(false);
  });
});

describe("pasting", () => {
  it("marks every character of pasted content, in every block", () => {
    const slice = new Slice(Fragment.from([p(typed("one")), p(typed("two"))]), 1, 1);
    expect(countText(doc(...markSlicePasted(slice, schema).content.content))).toEqual({ typed: 0, pasted: 6 });
  });

  it("marks pasted text and leaves surrounding typed text alone", () => {
    const ed = makeEditor(doc(p(typed("ab"))));
    ed.cursor(2);
    ed.paste("XYZ");
    expect(show(ed.doc)).toBe("a[XYZ]b");
  });

  it("marks a paste even if something skipped the normal marking", () => {
    const ed = makeEditor(doc(p(typed("ab"))));
    ed.cursor(2);
    ed.dispatch(ed.state.tr.insertText("XYZ").setMeta("paste", true).setMeta("uiEvent", "paste"));
    expect(show(ed.doc)).toBe("a[XYZ]b");
  });

  it("marks content dropped in from outside", () => {
    const ed = makeEditor(doc(p(typed("ab"))));
    ed.cursor(2);
    ed.dispatch(ed.state.tr.insertText("XYZ").setMeta("uiEvent", "drop"));
    expect(show(ed.doc)).toBe("a[XYZ]b");
  });

  it("treats a yank or other foreign input as a paste", () => {
    const ed = makeEditor(doc(p(typed("ab"))));
    ed.cursor(2);
    ed.ctx.foreignInputUntil = Date.now() + 5000;
    ed.insertChunk("yanked");
    expect(show(ed.doc)).toBe("a[yanked]b");
  });
});

describe("typing around pasted text", () => {
  it("typing after pasted text is not pasted", () => {
    const ed = makeEditor(doc(p(pasted("PASTE"))));
    ed.cursor(6).type("hi");
    expect(show(ed.doc)).toBe("[PASTE]hi");
  });

  it("typing before pasted text is not pasted", () => {
    const ed = makeEditor(doc(p(pasted("PASTE"))));
    ed.cursor(1).type("hi");
    expect(show(ed.doc)).toBe("hi[PASTE]");
  });

  it("typing in the middle of pasted text is not pasted, and its neighbours still are", () => {
    const ed = makeEditor(doc(p(pasted("PASTE"))));
    ed.cursor(3).type("xy");
    expect(show(ed.doc)).toBe("[PA]xy[STE]");
  });

  it("typing between two differently formatted pasted runs is not pasted", () => {
    const ed = makeEditor(doc(p(boldPasted("BOLD"), pasted("PLAIN"))));
    ed.cursor(5).type("x");
    expect(show(ed.doc)).toBe("[BOLD]x[PLAIN]");
  });

  it("un-marks a typed character even when it was inserted carrying the mark", () => {
    // What happens when the browser puts the character inside the <mark> element.
    const ed = makeEditor(doc(p(pasted("PASTE"))));
    ed.dispatch(ed.state.tr.insert(3, pasted("x")));
    expect(show(ed.doc)).toBe("[PA]x[STE]");
  });

  it("typing over a selection inside pasted text leaves only the new character unmarked", () => {
    const ed = makeEditor(doc(p(pasted("PASTED TEXT"))));
    ed.select(3, 6).type("x");
    expect(show(ed.doc)).toBe("[PA]x[D TEXT]");
  });

  it("deleting part of pasted text keeps the rest marked", () => {
    const ed = makeEditor(doc(p(typed("a"), pasted("PASTED"), typed("b"))));
    expect(ed.dispatch(ed.state.tr.delete(3, 6))).toBe(true);
    expect(show(ed.doc)).toBe("a[PED]b");
  });

  it("cleans up text typed during an IME composition once it ends", () => {
    const ed = makeEditor(doc(p(pasted("PASTE"))));
    ed.dispatch(ed.state.tr.insert(3, pasted("x")).setMeta("composition", 1));
    expect(show(ed.doc)).toBe("[PAxSTE]"); // left alone while composing
    ed.dispatch(ed.state.tr.setMeta(guardKey, { origin: "normalize" }));
    expect(show(ed.doc)).toBe("[PA]x[STE]");
  });
});

describe("attempts to remove or launder the mark", () => {
  it("refuses to remove the pasted mark", () => {
    const ed = makeEditor(doc(p(typed("a"), pasted("PASTED"), typed("b"))));
    expect(ed.dispatch(ed.state.tr.removeMark(1, 9, pastedType))).toBe(false);
    expect(show(ed.doc)).toBe("a[PASTED]b");
  });

  it("refuses clear-formatting over pasted text", () => {
    const ed = makeEditor(doc(p(boldPasted("PASTED"))));
    expect(ed.dispatch(ed.state.tr.removeMark(1, 7))).toBe(false);
    expect(show(ed.doc)).toBe("[PASTED]");
  });

  it("refuses to remove the mark from just part of a pasted run", () => {
    const ed = makeEditor(doc(p(pasted("PASTED"))));
    expect(ed.dispatch(ed.state.tr.removeMark(3, 5, pastedType))).toBe(false);
  });

  it("refuses a remove-then-something-else combination in one transaction", () => {
    const ed = makeEditor(doc(p(pasted("PASTED"), typed("tail"))));
    expect(ed.dispatch(ed.state.tr.removeMark(1, 7, pastedType).insertText("!", 11))).toBe(false);
  });

  it("lets bold and italic be added and removed without touching the mark", () => {
    const ed = makeEditor(doc(p(pasted("PASTED"))));
    expect(ed.dispatch(ed.state.tr.addMark(1, 7, schema.marks.bold.create()))).toBe(true);
    expect(ed.dispatch(ed.state.tr.addMark(1, 7, schema.marks.italic.create()))).toBe(true);
    expect(ed.dispatch(ed.state.tr.removeMark(1, 7, schema.marks.bold))).toBe(true);
    expect(show(ed.doc)).toBe("[PASTED]");
  });

  it("keeps the mark through heading, quote and list changes", () => {
    const ed = makeEditor(doc(p(pasted("PASTED"))));
    ed.cursor(3);
    setBlockType(schema.nodes.heading, { level: 2 })(ed.state, (tr) => ed.dispatch(tr));
    expect(ed.doc.firstChild!.type.name).toBe("heading");
    wrapIn(schema.nodes.blockquote)(ed.state, (tr) => ed.dispatch(tr));
    expect(ed.doc.firstChild!.type.name).toBe("blockquote");
    expect(show(ed.doc)).toBe("[PASTED]");
  });

  it("marks a replacement of pasted text by the same text, unmarked", () => {
    const text = "pasted from an AI tool";
    const ed = makeEditor(doc(p(pasted(text))));
    ed.dispatch(ed.state.tr.replaceWith(1, 1 + text.length, typed(text)));
    expect(countText(ed.doc)).toEqual({ typed: 0, pasted: text.length });
  });

  it("marks pasted text that is deleted and immediately re-inserted (kill and yank)", () => {
    const text = "pasted from an AI tool";
    const ed = makeEditor(doc(p(typed("x"), pasted(text))));
    ed.dispatch(ed.state.tr.delete(2, 2 + text.length));
    expect(show(ed.doc)).toBe("x");
    ed.cursor(2).insertChunk(text);
    expect(show(ed.doc)).toBe(`x[${text}]`);
  });

  it(`marks any chunk over ${BULK_THRESHOLD} characters that arrives without a paste event`, () => {
    const ed = makeEditor(doc(p(typed("ab"))));
    ed.cursor(2).insertChunk(LONG);
    expect(show(ed.doc)).toBe(`a[${LONG}]b`);
    expect(ed.log.at(-1)!.origin).toBe("bulk");
  });

  it("does not mark short multi-character input such as autocorrect or a swiped word", () => {
    const ed = makeEditor(doc(p(typed("ab"))));
    ed.cursor(2).insertChunk("international ");
    expect(show(ed.doc)).toBe("ainternational b");
  });

  it("marks a large chunk even when it lands inside pasted text", () => {
    const ed = makeEditor(doc(p(pasted("PASTE"))));
    ed.dispatch(ed.state.tr.insert(3, pasted(LONG)));
    expect(countText(ed.doc)).toEqual({ typed: 0, pasted: 5 + LONG.length });
  });
});

describe("cut, copy and paste inside the editor", () => {
  it("re-pasting cut pasted text keeps it marked", () => {
    const ed = makeEditor(doc(p(typed("ab"), pasted("PASTED"))));
    ed.select(3, 9);
    const slice = ed.state.selection.content();
    ed.dispatch(ed.state.tr.deleteSelection().setMeta("uiEvent", "cut"));
    expect(show(ed.doc)).toBe("ab");
    ed.cursor(2);
    ed.internalPaste(slice);
    expect(show(ed.doc)).toBe("a[PASTED]b");
  });

  it("moving the writer's own typed text keeps it typed", () => {
    const ed = makeEditor(doc(p(typed("hello world"))));
    ed.select(1, 6);
    const slice = ed.state.selection.content();
    ed.cursor(12);
    ed.internalPaste(slice);
    expect(show(ed.doc)).toBe("hello worldhello");
  });

  it("a mixed selection keeps each character's own status", () => {
    const ed = makeEditor(doc(p(typed("ab"), pasted("CD"), typed("ef"))));
    ed.select(2, 6);
    const slice = ed.state.selection.content();
    ed.cursor(7);
    ed.internalPaste(slice);
    expect(show(ed.doc)).toBe("ab[CD]efb[CD]e");
  });
});

describe("undo and redo", () => {
  it("undoing the deletion of pasted text brings it back marked", () => {
    const ed = makeEditor(doc(p(typed("a"), pasted("PASTED"), typed("b"))));
    ed.dispatch(ed.state.tr.delete(2, 8));
    expect(show(ed.doc)).toBe("ab");
    undo(ed.state, (tr) => ed.dispatch(tr));
    expect(show(ed.doc)).toBe("a[PASTED]b");
  });

  it("undoing and redoing a paste leaves it marked", () => {
    const ed = makeEditor(doc(p(typed("ab"))));
    ed.cursor(2);
    ed.paste("XYZ");
    undo(ed.state, (tr) => ed.dispatch(tr));
    expect(show(ed.doc)).toBe("ab");
    redo(ed.state, (tr) => ed.dispatch(tr));
    expect(show(ed.doc)).toBe("a[XYZ]b");
  });

  it("a bulk insert can be undone, and comes back marked on redo", () => {
    const ed = makeEditor(doc(p(typed("ab"))));
    ed.cursor(2).insertChunk(LONG);
    undo(ed.state, (tr) => ed.dispatch(tr));
    expect(show(ed.doc)).toBe("ab");
    redo(ed.state, (tr) => ed.dispatch(tr));
    expect(show(ed.doc)).toBe(`a[${LONG}]b`);
  });

  it("undoing typing inside pasted text restores the original pasted run", () => {
    const ed = makeEditor(doc(p(pasted("PASTE"))));
    ed.dispatch(ed.state.tr.insert(3, pasted("x")));
    expect(show(ed.doc)).toBe("[PA]x[STE]");
    undo(ed.state, (tr) => ed.dispatch(tr));
    expect(show(ed.doc)).toBe("[PASTE]");
  });
});
