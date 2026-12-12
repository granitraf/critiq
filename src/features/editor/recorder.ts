/**
 * The recorder turns what happens in the editor into log items:
 * every edit (as ProseMirror steps plus how it got there), cursor jumps,
 * copies, and every time the writer leaves or returns to the window.
 *
 * It only observes. The rules live in features/provenance.
 */
import type { Editor } from "@tiptap/core";
import type { Transaction } from "@tiptap/pm/state";
import { classifyOrigin, type GuardContext, type Origin } from "@/features/provenance/guard";
import type { LogItem, TxItem } from "@/features/provenance/protocol";
import type { Range } from "@/features/provenance/rules";

/** Pause after the last selection change before a cursor jump is logged. */
const CURSOR_SETTLE_MS = 400;

const sessionsStarted = new WeakSet<GuardContext>();

/** For a drag inside the editor: where the dragged text came from. */
function dropSource(tr: Transaction, previousSelection: Range): Range {
  let source: Range | null = null;
  if (tr.steps.length > 1) {
    tr.mapping.maps[0].forEach((oldStart, oldEnd) => {
      if (!source && oldEnd > oldStart) source = { from: oldStart, to: oldEnd };
    });
  }
  return source ?? previousSelection;
}

export function attachRecorder(editor: Editor, ctx: GuardContext, push: (item: LogItem) => void): () => void {
  const now = () => Date.now();

  if (!sessionsStarted.has(ctx)) {
    sessionsStarted.add(ctx);
    push({ kind: "session", t: now() });
  }

  ctx.onCopy = (range) => push({ kind: "copy", t: now(), from: range.from, to: range.to });

  // --- cursor jumps -------------------------------------------------------
  let previous = { from: editor.state.selection.from, to: editor.state.selection.to, head: editor.state.selection.head };
  let jumpFrom: number | null = null;
  let jumpTimer: ReturnType<typeof setTimeout> | undefined;

  const settleJump = (head: number) => {
    clearTimeout(jumpTimer);
    if (jumpFrom !== null && Math.abs(head - jumpFrom) > 1) push({ kind: "sel", t: now(), from: jumpFrom, to: head });
    jumpFrom = null;
  };

  // --- edits --------------------------------------------------------------
  const onTransaction = ({ transaction, appendedTransactions }: { transaction: Transaction; appendedTransactions: Transaction[] }) => {
    const all = [transaction, ...appendedTransactions];
    const steps = all.flatMap((tr) => tr.steps.map((step) => step.toJSON() as unknown));

    if (steps.length > 0) {
      // A pending cursor jump happened before this edit; log it first.
      settleJump(previous.head);
      let origin: Origin = ctx.origins.get(transaction) ?? classifyOrigin(transaction, ctx);
      if (!transaction.docChanged) origin = "normalize"; // only the guard's own tidy-up changed anything
      if (all.some((tr) => ctx.origins.get(tr) === "bulk")) origin = "bulk";
      const item: TxItem = { kind: "tx", t: now(), origin, steps };
      if (origin === "internal-drop") item.ref = dropSource(transaction, { from: previous.from, to: previous.to });
      push(item);
    } else if (transaction.selectionSet) {
      if (jumpFrom === null) jumpFrom = previous.head;
      clearTimeout(jumpTimer);
      jumpTimer = setTimeout(() => settleJump(editor.state.selection.head), CURSOR_SETTLE_MS);
    }

    const sel = editor.state.selection;
    previous = { from: sel.from, to: sel.to, head: sel.head };
  };
  editor.on("transaction", onTransaction);

  // --- leaving and returning ----------------------------------------------
  const onBlur = () => push({ kind: "focus", t: now(), state: "blur" });
  const onFocus = () => push({ kind: "focus", t: now(), state: "focus" });
  const onVisibility = () => push({ kind: "focus", t: now(), state: document.hidden ? "hidden" : "visible" });
  window.addEventListener("blur", onBlur);
  window.addEventListener("focus", onFocus);
  document.addEventListener("visibilitychange", onVisibility);

  return () => {
    clearTimeout(jumpTimer);
    editor.off("transaction", onTransaction);
    window.removeEventListener("blur", onBlur);
    window.removeEventListener("focus", onFocus);
    document.removeEventListener("visibilitychange", onVisibility);
    ctx.onCopy = undefined;
  };
}
