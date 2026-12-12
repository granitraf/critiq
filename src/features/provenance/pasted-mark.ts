import { Mark, mergeAttributes } from "@tiptap/core";

export const PASTED = "pasted";

/**
 * The permanent "this text was pasted" mark.
 *
 * It deliberately has no commands, no keyboard shortcut and no attributes,
 * so nothing in the toolbar or keymap can toggle or restyle it. Removal is
 * blocked separately by the guard plugin (browser) and by the server.
 *
 * - `inclusive: false` → text typed at the edge of a pasted run is NOT pasted.
 * - default `excludes` → it coexists with bold/italic; no other mark in the
 *   schema is allowed to exclude it (the `code` mark, which excludes
 *   everything, is switched off in schema.ts).
 */
export const PastedMark = Mark.create({
  name: PASTED,
  inclusive: false,
  spanning: true,

  parseHTML() {
    // Needed so ProseMirror keeps the mark when it re-reads its own DOM.
    return [{ tag: "mark[data-pasted]" }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["mark", mergeAttributes(HTMLAttributes, { "data-pasted": "", class: "pasted" }), 0];
  },
});
