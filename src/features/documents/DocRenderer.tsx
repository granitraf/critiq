import type { ReactNode } from "react";
import type { DocJSON } from "@/features/provenance/schema";

/**
 * Renders a stored document as plain, read-only HTML (no editor needed).
 * Pasted text keeps its highlight.
 */
type JSONNode = DocJSON;

function renderText(node: JSONNode, key: number): ReactNode {
  let out: ReactNode = node.text;
  const marks = new Set((node.marks ?? []).map((m) => m.type));
  if (marks.has("italic")) out = <em>{out}</em>;
  if (marks.has("bold")) out = <strong>{out}</strong>;
  const link = node.marks?.find((m) => m.type === "link");
  const href = typeof link?.attrs?.href === "string" ? link.attrs.href : "";
  // Only ordinary web and mail addresses become links.
  if (/^(https?:\/\/|mailto:)/i.test(href)) {
    out = (
      <a href={href} target="_blank" rel="noopener noreferrer nofollow">
        {out}
      </a>
    );
  }
  if (marks.has("pasted")) {
    out = (
      <mark className="pasted" data-pasted="" title="Pasted, not typed">
        {out}
      </mark>
    );
  }
  return <span key={key}>{out}</span>;
}

function renderNode(node: JSONNode, key: number): ReactNode {
  const children = node.content?.map(renderNode);
  switch (node.type) {
    case "text":
      return renderText(node, key);
    case "paragraph":
      return <p key={key}>{children?.length ? children : <br />}</p>;
    case "heading": {
      // The page title is the h1, so body headings start one level down.
      const level = Math.min(3, Math.max(1, Number(node.attrs?.level) || 1));
      const Tag = (["h2", "h3", "h4"] as const)[level - 1];
      return <Tag key={key}>{children}</Tag>;
    }
    case "bulletList":
      return <ul key={key}>{children}</ul>;
    case "orderedList":
      return (
        <ol key={key} start={Number(node.attrs?.start) || 1}>
          {children}
        </ol>
      );
    case "listItem":
      return <li key={key}>{children}</li>;
    case "blockquote":
      return <blockquote key={key}>{children}</blockquote>;
    case "hardBreak":
      return <br key={key} />;
    default:
      return null;
  }
}

export function DocRenderer({ doc }: { doc: DocJSON }) {
  return <div className="prose-critiq">{doc.content?.map(renderNode)}</div>;
}
