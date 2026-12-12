import type { Node as PMNode } from "@tiptap/pm/model";
import { history } from "@tiptap/pm/history";
import { EditorState, TextSelection, type Transaction } from "@tiptap/pm/state";
import { createGuardContext, createGuardPlugin, guardKey, type GuardContext, type Origin } from "@/features/provenance/guard";
import { isPasted, markSlicePasted } from "@/features/provenance/rules";
import { schema } from "@/features/provenance/schema";
import { Slice, Fragment } from "@tiptap/pm/model";

export { schema };

const pastedMark = schema.marks.pasted.create();
const boldMark = schema.marks.bold.create();

export const typed = (text: string) => schema.text(text);
export const pasted = (text: string) => schema.text(text, [pastedMark]);
export const boldPasted = (text: string) => schema.text(text, [boldMark, pastedMark]);
export const p = (...content: PMNode[]) => schema.nodes.paragraph.create(null, content);
export const doc = (...blocks: PMNode[]) => schema.nodes.doc.create(null, blocks);

export function makeEditor(document: PMNode) {
  const ctx = createGuardContext();
  const state = EditorState.create({ schema, doc: document, plugins: [createGuardPlugin(ctx), history()] });
  return new TestEditor(state, ctx);
}

/** A tiny stand-in for the editor view: applies transactions like the real one. */
export class TestEditor {
  /** Every dispatch that was applied: the steps it produced and its origin. */
  log: { steps: unknown[]; origin: Origin }[] = [];
  constructor(
    public state: EditorState,
    public ctx: GuardContext,
  ) {}

  /** Returns false when the guard refused the transaction. */
  dispatch(tr: Transaction): boolean {
    const { state, transactions } = this.state.applyTransaction(tr);
    if (!transactions.includes(tr)) return false;
    this.state = state;
    const steps = transactions.flatMap((t) => t.steps.map((s) => s.toJSON()));
    if (steps.length) {
      let origin = this.ctx.origins.get(tr) ?? "input";
      if (transactions.some((t) => this.ctx.origins.get(t) === "bulk")) origin = "bulk";
      this.log.push({ steps, origin });
    }
    return true;
  }

  get doc() {
    return this.state.doc;
  }
  cursor(pos: number) {
    this.dispatch(this.state.tr.setSelection(TextSelection.create(this.state.doc, pos)));
    return this;
  }
  select(from: number, to: number) {
    this.dispatch(this.state.tr.setSelection(TextSelection.create(this.state.doc, from, to)));
    return this;
  }
  /** Type text at the cursor, the way ProseMirror does for keyboard input. */
  type(text: string) {
    for (const ch of text) {
      const { from, to } = this.state.selection;
      this.dispatch(this.state.tr.insertText(ch, from, to));
    }
    return this;
  }
  /** Insert a chunk of plain text in one go (not via paste). */
  insertChunk(text: string) {
    const { from, to } = this.state.selection;
    return this.dispatch(this.state.tr.insertText(text, from, to));
  }
  /** Paste from outside, exactly as the editor does: mark, then insert. */
  paste(text: string) {
    const slice = markSlicePasted(new Slice(Fragment.from(schema.text(text)), 0, 0), schema);
    return this.dispatch(this.state.tr.replaceSelection(slice).setMeta("paste", true).setMeta("uiEvent", "paste"));
  }
  internalPaste(slice: Slice) {
    return this.dispatch(this.state.tr.replaceSelection(slice).setMeta(guardKey, { origin: "internal-paste" }));
  }
}

/** The document as "typed[pasted]typed" per paragraph, for readable asserts. */
export function show(document: PMNode): string {
  const blocks: string[] = [];
  document.forEach((block) => {
    let out = "";
    let open = false;
    block.descendants((node) => {
      if (!node.isText) return;
      const isP = isPasted(node);
      if (isP && !open) out += "[";
      if (!isP && open) out += "]";
      open = isP;
      out += node.text;
    });
    if (open) out += "]";
    blocks.push(out);
  });
  return blocks.join("|");
}
