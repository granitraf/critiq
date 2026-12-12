import { Extension } from "@tiptap/core";
import { createGuardPlugin, type GuardContext } from "./guard";

/**
 * TipTap wrapper around the guard plugin.
 *
 * The context is captured in a closure on purpose. TipTap deep-copies
 * extension options, and the guard and the recorder must share the very
 * same context object, not two copies of it.
 */
export function createProvenanceExtension(ctx: GuardContext) {
  return Extension.create({
    name: "provenance",
    // Run before other extensions' paste handling.
    priority: 1000,
    addProseMirrorPlugins() {
      return [createGuardPlugin(ctx)];
    },
  });
}
