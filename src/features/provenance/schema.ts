import { getSchema, type Extensions, type JSONContent } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { PastedMark } from "./pasted-mark";

/**
 * The one document schema, shared by the editor, the server and the replay.
 * The server rebuilds every document with exactly these rules, so a browser
 * cannot smuggle in a node or mark the editor would not allow.
 */
export const schemaExtensions: Extensions = [
  StarterKit.configure({
    heading: { levels: [1, 2, 3] },
    // `code` excludes every other mark and code blocks allow no marks at
    // all; either would strip the pasted mark, so neither exists here.
    code: false,
    codeBlock: false,
    strike: false,
    underline: false,
    // Links are safe: the link mark sits alongside the pasted mark and
    // cannot replace it. Unsafe addresses (javascript: and the like) are
    // dropped by the extension when it renders.
    link: {
      openOnClick: false,
      autolink: true,
      defaultProtocol: "https",
      HTMLAttributes: { rel: "noopener noreferrer nofollow", target: "_blank" },
    },
    horizontalRule: false,
    trailingNode: false,
  }),
  PastedMark,
];

export const schema = getSchema(schemaExtensions);

/** A document as stored: ProseMirror JSON. */
export type DocJSON = JSONContent;

export const EMPTY_DOC: DocJSON = { type: "doc", content: [{ type: "paragraph" }] };
