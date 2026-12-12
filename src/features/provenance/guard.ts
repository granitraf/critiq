/**
 * The editor-side guard: a ProseMirror plugin that makes the pasted mark
 * stick. It works on editor *state*, not on buttons or key handlers, so it
 * covers every route into the document: toolbar, shortcuts, clear
 * formatting, drag and drop, the browser's own editing commands, and code
 * run from the console.
 *
 * The server repeats the important checks (see server/apply.ts). This file
 * is the first line of defence and what keeps an honest editor in a state
 * the server will accept.
 */
import type { Node as PMNode, Slice, MarkType } from "@tiptap/pm/model";
import { Plugin, PluginKey, TextSelection, type Transaction } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { BULK_THRESHOLD, countText, flattenRanges, insertedRanges, isPasted, markSlicePasted, pastedSurvives, pastedType, type Range } from "./rules";

/** How a change entered the document. Sent to the server with every edit. */
export type Origin =
  | "input" // typing, deleting, formatting
  | "cut"
  | "paste" // from outside the editor
  | "drop" // dragged in from outside the editor
  | "bulk" // a large chunk that arrived without a paste event
  | "internal-paste" // copied or cut inside this editor, then pasted
  | "internal-drop" // dragged from one place in this editor to another
  | "undo"
  | "redo"
  | "normalize"; // housekeeping by the guard itself

type GuardMeta = { own?: boolean; origin?: Origin; clearPending?: boolean };
type GuardState = { pending: Range[] };

export const guardKey = new PluginKey<GuardState>("critiqGuard");

const CLIP_MIME = "application/x-critiq-clip";
/** Browser input types that bring text in from somewhere else. */
const FOREIGN_INPUT = new Set(["insertFromYank", "insertFromPaste", "insertFromPasteAsQuotation", "insertFromDrop"]);
/** Re-inserting at least this much just-deleted pasted text counts as pasting. */
const MIN_REINSERT = 12;
const REMEMBERED_DELETES = 8;

/** Mutable, per-editor memory shared between the guard and the recorder. */
export interface GuardContext {
  /** True while a drop that started inside this editor is being handled. */
  internalDrop: boolean;
  /** Until this time, typed-looking input is really a yank/paste. */
  foreignInputUntil: number;
  /** What was last copied or cut inside the editor (kept in memory only). */
  clipboard: { nonce: string; text: string; slice: Slice } | null;
  awaitingStamp: boolean;
  /** The origin the guard decided on for each transaction. */
  origins: WeakMap<Transaction, Origin>;
  /** Pasted text deleted recently, to catch kill-and-yank style re-insertion. */
  recentPastedDeletes: string[];
  isComposing: () => boolean;
  onCopy?: (range: Range) => void;
}

export function createGuardContext(): GuardContext {
  return {
    internalDrop: false,
    foreignInputUntil: 0,
    clipboard: null,
    awaitingStamp: false,
    origins: new WeakMap(),
    recentPastedDeletes: [],
    isComposing: () => false,
  };
}

function historyMeta(tr: Transaction): { redo?: boolean } | undefined {
  // The history plugin's meta key is "history$" (or "history$1" after a hot
  // reload), so look it up by prefix instead of importing the key.
  const meta = (tr as unknown as { meta: Record<string, unknown> }).meta;
  for (const key in meta) if (key.startsWith("history$")) return meta[key] as { redo?: boolean };
  return undefined;
}

export function classifyOrigin(tr: Transaction, ctx: GuardContext): Origin {
  const own = tr.getMeta(guardKey) as GuardMeta | undefined;
  if (own?.origin) return own.origin;
  const hist = historyMeta(tr);
  if (hist) return hist.redo ? "redo" : "undo";
  const ui = tr.getMeta("uiEvent");
  if (ui === "drop") return ctx.internalDrop ? "internal-drop" : "drop";
  if (ui === "paste" || tr.getMeta("paste")) return "paste";
  if (ui === "cut") return "cut";
  if (Date.now() < ctx.foreignInputUntil) return "paste";
  return "input";
}

const squash = (s: string) => s.replace(/\s+/g, "");

/** Remember pasted text this transaction deleted (two or more characters). */
function rememberPastedDeletes(tr: Transaction, ctx: GuardContext) {
  let text = "";
  tr.mapping.maps.forEach((map, i) => {
    const doc = tr.docs[i];
    map.forEach((oldStart, oldEnd) => {
      if (oldEnd <= oldStart) return;
      doc.nodesBetween(oldStart, oldEnd, (node, pos) => {
        if (!node.isText || !node.text || !isPasted(node)) return;
        text += node.text.slice(Math.max(oldStart, pos) - pos, Math.min(oldEnd, pos + node.nodeSize) - pos);
      });
    });
  });
  text = squash(text);
  if (text.length < 2) return;
  ctx.recentPastedDeletes.push(text.slice(0, 5000));
  if (ctx.recentPastedDeletes.length > REMEMBERED_DELETES) ctx.recentPastedDeletes.shift();
}

function isReinsertedPaste(doc: PMNode, ranges: Range[], ctx: GuardContext): boolean {
  if (ctx.recentPastedDeletes.length === 0) return false;
  const text = squash(flattenRanges(doc, ranges).text);
  if (text.length < MIN_REINSERT) return false;
  return ctx.recentPastedDeletes.join("").includes(text);
}

/** The pasted-marked parts of the given ranges. */
function pastedParts(doc: PMNode, ranges: Range[]): Range[] {
  const out: Range[] = [];
  for (const r of ranges) {
    doc.nodesBetween(r.from, r.to, (node, pos) => {
      if (!node.isText || !isPasted(node)) return;
      const from = Math.max(pos, r.from);
      const to = Math.min(pos + node.nodeSize, r.to);
      if (to > from) out.push({ from, to });
    });
  }
  return out;
}

/**
 * Freshly typed characters that inherited the pasted mark from their
 * surroundings are re-inserted without it. This is a delete-and-insert of
 * brand new characters, never a "remove mark" step, so it cannot be turned
 * against text that was genuinely pasted.
 */
function unmarkTyped(fix: Transaction, doc: PMNode, ranges: Range[], pasted: MarkType) {
  const schema = doc.type.schema;
  for (const r of ranges) {
    doc.nodesBetween(r.from, r.to, (node, pos) => {
      if (!node.isText || !node.text || !pasted.isInSet(node.marks)) return;
      const from = Math.max(pos, r.from);
      const to = Math.min(pos + node.nodeSize, r.to);
      if (to <= from) return;
      const text = node.text.slice(from - pos, to - pos);
      fix.replaceWith(from, to, schema.text(text, pasted.removeFromSet(node.marks)));
    });
  }
}

export function createGuardPlugin(ctx: GuardContext): Plugin<GuardState> {
  const remember = (view: EditorView) => {
    const sel = view.state.selection;
    if (sel.empty) return;
    ctx.clipboard = { nonce: Math.random().toString(36).slice(2) + Date.now().toString(36), text: "", slice: sel.content() };
    ctx.awaitingStamp = true;
    ctx.onCopy?.({ from: sel.from, to: sel.to });
  };

  return new Plugin<GuardState>({
    key: guardKey,

    state: {
      init: () => ({ pending: [] }),
      apply(tr, value) {
        const meta = tr.getMeta(guardKey) as GuardMeta | undefined;
        let pending = meta?.clearPending ? [] : value.pending;
        if (tr.docChanged && pending.length) {
          pending = pending.map((r) => ({ from: tr.mapping.map(r.from, 1), to: tr.mapping.map(r.to, -1) })).filter((r) => r.to > r.from);
        }
        // Typed during an IME composition but landed inside pasted text:
        // leave the composition alone and clean up once it has finished.
        if (tr.docChanged && !meta?.own && tr.getMeta("composition") !== undefined && classifyOrigin(tr, ctx) === "input") {
          const ranges = insertedRanges(tr.mapping.maps);
          const counts = countText(tr.doc, ranges);
          if (counts.pasted > 0 && counts.typed + counts.pasted <= BULK_THRESHOLD) {
            pending = [...pending, ...pastedParts(tr.doc, ranges)];
          }
        }
        return pending === value.pending ? value : { pending };
      },
    },

    // Rule 1: a change that would leave a surviving pasted character
    // unmarked is refused outright, whoever asked for it.
    filterTransaction(tr, state) {
      if (!tr.docChanged) return true;
      return pastedSurvives(state.doc, tr.mapping.maps, tr.doc);
    },

    appendTransaction(trs, _oldState, newState) {
      const pasted = pastedType(newState.schema);
      const allMaps = trs.flatMap((t) => t.mapping.maps);
      // The follow-up transaction, created only if something needs fixing.
      const out: { fix: Transaction | null } = { fix: null };
      const getFix = () => (out.fix ??= newState.tr.setMeta(guardKey, { own: true } satisfies GuardMeta));
      const markAll = (ranges: Range[]) => ranges.forEach((r) => getFix().addMark(r.from, r.to, pasted.create()));

      let offset = 0;
      let composing = ctx.isComposing();
      for (const tr of trs) {
        const start = offset;
        offset += tr.mapping.maps.length;
        const isComposition = tr.getMeta("composition") !== undefined;
        if (isComposition) composing = true;
        const meta = tr.getMeta(guardKey) as GuardMeta | undefined;
        if (!tr.docChanged || meta?.own) continue;

        const origin = classifyOrigin(tr, ctx);
        ctx.origins.set(tr, origin);
        // Undo/redo and verified moves put back content with the marks it
        // already had; they are not new text.
        if (origin === "undo" || origin === "redo" || origin === "internal-paste" || origin === "internal-drop") continue;

        rememberPastedDeletes(tr, ctx);
        const ranges = insertedRanges(allMaps.slice(start), tr.mapping.maps.length);
        if (ranges.length === 0) continue;
        const counts = countText(newState.doc, ranges);
        const total = counts.typed + counts.pasted;
        if (total === 0) continue;

        // Rule 2: everything that comes in by paste or drop is marked.
        // (transformPasted already did this; this is the backstop.)
        if (origin === "paste" || origin === "drop") {
          if (counts.typed > 0) markAll(ranges);
          continue;
        }

        // Rule 3: a big chunk at once, or just-deleted pasted text coming
        // straight back, is pasting by another name.
        if (total > BULK_THRESHOLD || isReinsertedPaste(newState.doc, ranges, ctx)) {
          if (counts.typed > 0) markAll(ranges);
          ctx.origins.set(tr, "bulk");
          continue;
        }

        // Rule 4: newly typed characters are never pasted.
        if (counts.pasted > 0 && !isComposition) unmarkTyped(getFix(), newState.doc, ranges, pasted);
      }

      const pending = guardKey.getState(newState)?.pending ?? [];
      if (pending.length > 0 && !composing) {
        unmarkTyped(getFix(), newState.doc, pending, pasted);
        getFix().setMeta(guardKey, { own: true, clearPending: true } satisfies GuardMeta);
      }

      // Rule 4, continued: with the cursor inside pasted text, the next
      // typed character must not inherit the mark.
      const base = out.fix;
      const sel = base ? base.selection : newState.selection;
      if (!composing && sel instanceof TextSelection && sel.empty) {
        const marks = (base ? base.storedMarks : newState.storedMarks) ?? sel.$from.marks();
        if (pasted.isInSet(marks)) getFix().setStoredMarks(pasted.removeFromSet(marks));
      }
      return out.fix;
    },

    props: {
      // Mark incoming content before it is inserted, so there is never an
      // unmarked version of it in the document or the undo history.
      transformPasted(slice, view) {
        return ctx.internalDrop ? slice : markSlicePasted(slice, view.state.schema);
      },

      // Text copied or cut inside this editor keeps the marks it had: typed
      // stays typed, pasted stays pasted. We insert our own remembered copy
      // and ignore what the clipboard says, so a doctored clipboard gains
      // nothing. The server checks the result against its own record.
      handlePaste(view, event) {
        const clip = ctx.clipboard;
        const data = event.clipboardData;
        if (!clip || !data) return false;
        const nonce = data.getData(CLIP_MIME);
        const text = data.getData("text/plain");
        const internal = nonce ? nonce === clip.nonce : clip.text !== "" && text === clip.text;
        if (!internal) return false;
        view.dispatch(
          view.state.tr
            .replaceSelection(clip.slice)
            .scrollIntoView()
            .setMeta(guardKey, { origin: "internal-paste" } satisfies GuardMeta),
        );
        return true;
      },

      handleDOMEvents: {
        paste() {
          ctx.internalDrop = false;
          return false;
        },
        drop(view) {
          ctx.internalDrop = !!view.dragging;
          return false;
        },
        copy(view) {
          remember(view);
          return false;
        },
        cut(view) {
          remember(view);
          return false;
        },
        beforeinput(_view, event) {
          if (FOREIGN_INPUT.has((event as InputEvent).inputType)) ctx.foreignInputUntil = Date.now() + 250;
          return false;
        },
      },
    },

    view(view) {
      ctx.isComposing = () => view.composing;

      // Runs after ProseMirror has filled the clipboard: stamp it with a
      // private id so a later paste can be recognised as our own copy.
      const stamp = (event: Event) => {
        const data = (event as ClipboardEvent).clipboardData;
        if (!ctx.awaitingStamp || !ctx.clipboard || !data) return;
        ctx.awaitingStamp = false;
        try {
          data.setData(CLIP_MIME, ctx.clipboard.nonce);
        } catch {
          /* some browsers refuse custom types; the text comparison still works */
        }
        ctx.clipboard.text = data.getData("text/plain");
      };

      // When an IME composition ends, give the guard a chance to tidy up.
      let timer: ReturnType<typeof setTimeout> | undefined;
      const flush = () => {
        clearTimeout(timer);
        timer = setTimeout(() => {
          if (view.isDestroyed || view.composing) return;
          if ((guardKey.getState(view.state)?.pending.length ?? 0) === 0) return;
          view.dispatch(view.state.tr.setMeta(guardKey, { origin: "normalize" } satisfies GuardMeta));
        }, 80);
      };

      view.dom.addEventListener("copy", stamp);
      view.dom.addEventListener("cut", stamp);
      view.dom.addEventListener("compositionend", flush);
      return {
        destroy() {
          clearTimeout(timer);
          view.dom.removeEventListener("copy", stamp);
          view.dom.removeEventListener("cut", stamp);
          view.dom.removeEventListener("compositionend", flush);
          ctx.isComposing = () => false;
        },
      };
    },
  });
}
