"use client";

import type { Editor } from "@tiptap/react";
import { useEditorState } from "@tiptap/react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { countText } from "@/features/provenance/rules";
import { formatPercent, plural } from "@/lib/format";

/**
 * The whole formatting bar: bold, italic, headings, lists, quote,
 * link, undo, redo, and a running word count. There is deliberately no
 * "clear formatting", and nothing here can reach the pasted mark (the guard
 * would refuse it anyway).
 */

const WORDS_PER_MINUTE = 230;

function Key({
  label,
  active,
  disabled,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active ?? false}
      disabled={disabled}
      // Keep the text cursor where it is when a key is pressed.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className="tool-key"
    >
      {children}
    </button>
  );
}

const Divider = () => <span className="mx-1.5 h-4 w-px shrink-0 bg-line" aria-hidden />;

function Icon({ d }: { d: string }) {
  return (
    <svg
      viewBox="0 0 20 20"
      className="h-[18px] w-[18px]"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d={d} />
    </svg>
  );
}

/** Adds https:// to a bare address and refuses anything that is not a web or mail link. */
function cleanHref(raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;
  if (/^mailto:\S+@\S+$/i.test(value)) return value;
  if (/^\S+@\S+\.\S+$/.test(value) && !value.includes("/")) return `mailto:${value}`;
  const withProtocol = /^https?:\/\//i.test(value) ? value : /^[a-z][a-z0-9+.-]*:/i.test(value) ? null : `https://${value}`;
  if (!withProtocol) return null;
  try {
    const url = new URL(withProtocol);
    return url.hostname.includes(".") || url.hostname === "localhost" ? url.href : null;
  } catch {
    return null;
  }
}

export function Toolbar({ editor }: { editor: Editor }) {
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const { doc, selection } = e.state;
      const text = doc.textBetween(0, doc.content.size, " ", " ");
      const counts = countText(doc);
      return {
        bold: e.isActive("bold"),
        italic: e.isActive("italic"),
        h1: e.isActive("heading", { level: 1 }),
        h2: e.isActive("heading", { level: 2 }),
        bullet: e.isActive("bulletList"),
        ordered: e.isActive("orderedList"),
        quote: e.isActive("blockquote"),
        link: e.isActive("link"),
        href: (e.getAttributes("link").href as string | undefined) ?? "",
        hasSelection: !selection.empty,
        canUndo: e.can().undo(),
        canRedo: e.can().redo(),
        editable: e.isEditable,
        words: text.trim() ? text.trim().split(/\s+/).length : 0,
        pastedPct: counts.typed + counts.pasted > 0 ? (counts.pasted / (counts.typed + counts.pasted)) * 100 : 0,
      };
    },
  });
  const run = () => editor.chain().focus();
  const off = !s.editable;
  const canLink = !off && (s.hasSelection || s.link);

  // The link field replaces the row of keys while it is open.
  const [linking, setLinking] = useState(false);
  const openLink = useRef<() => void>(() => {});
  useEffect(() => {
    openLink.current = () => canLink && setLinking(true);
  });

  // Cmd/Ctrl+K opens the link field, as it does almost everywhere.
  useEffect(() => {
    const dom = editor.view.dom;
    const onKey = (e: KeyboardEvent) => {
      const mac = /Mac|iPhone|iPad/.test(navigator.platform);
      if (e.key.toLowerCase() !== "k" || e.altKey || e.shiftKey || (mac ? !e.metaKey || e.ctrlKey : !e.ctrlKey)) return;
      e.preventDefault();
      openLink.current();
    };
    dom.addEventListener("keydown", onKey);
    return () => dom.removeEventListener("keydown", onKey);
  }, [editor]);

  const minutes = Math.max(1, Math.round(s.words / WORDS_PER_MINUTE));

  return (
    <div className="flex items-center gap-1 py-1">
      {linking ? (
        <LinkField
          initial={s.href}
          onApply={(href) => {
            run().extendMarkRange("link").setLink({ href }).run();
            setLinking(false);
          }}
          onRemove={
            s.link
              ? () => {
                  run().extendMarkRange("link").unsetLink().run();
                  setLinking(false);
                }
              : undefined
          }
          onCancel={() => {
            setLinking(false);
            editor.commands.focus();
          }}
        />
      ) : (
        <>
          <div role="toolbar" aria-label="Formatting" className="flex min-w-0 flex-1 items-center overflow-x-auto [scrollbar-width:none]">
            <Key label="Bold" active={s.bold} disabled={off} onClick={() => run().toggleBold().run()}>
              <span className="text-[1.02rem] font-bold">B</span>
            </Key>
            <Key label="Italic" active={s.italic} disabled={off} onClick={() => run().toggleItalic().run()}>
              <span className="text-[1.02rem] italic">I</span>
            </Key>
            <Divider />
            <Key label="Bulleted list" active={s.bullet} disabled={off} onClick={() => run().toggleBulletList().run()}>
              <Icon d="M4 5.5h.01M4 10h.01M4 14.5h.01M8 5.5h8.5M8 10h8.5M8 14.5h8.5" />
            </Key>
            <Key label="Numbered list" active={s.ordered} disabled={off} onClick={() => run().toggleOrderedList().run()}>
              <Icon d="M3.5 4l1-.5V7M3.3 12.2c.3-.8 1.7-.9 1.7.1 0 .7-1.7 1.5-1.7 2.2H5M8.5 5.5h8M8.5 10h8M8.5 14.5h8" />
            </Key>
            <Key label="Quote" active={s.quote} disabled={off} onClick={() => run().toggleBlockquote().run()}>
              <Icon d="M4.5 13.5c2-.5 3-2 3-4.5v-3H4v3.500h2M11.500 13.500c2-.500 3-2 3-4.500v-3H11v3.500h2" />
            </Key>
            <Key
              label={canLink ? (s.link ? "Edit link" : "Add link") : "Link: select some text first"}
              active={s.link}
              disabled={!canLink}
              onClick={() => setLinking(true)}
            >
              <Icon d="M8.5 11.5a3 3 0 004.240 0l2.500-2.500a3 3 0 00-4.240-4.240l-.900.900M11.500 8.500a3 3 0 00-4.240 0l-2.500 2.500a3 3 0 004.240 4.240l.900-.900" />
            </Key>
            <Divider />
            <Key label="Undo" disabled={off || !s.canUndo} onClick={() => run().undo().run()}>
              <Icon d="M7.5 5L4 8.5 7.5 12M4.500 8.500h7a4 4 0 010 8h-2" />
            </Key>
            <Key label="Redo" disabled={off || !s.canRedo} onClick={() => run().redo().run()}>
              <Icon d="M12.5 5L16 8.500 12.500 12M15.500 8.500h-7a4 4 0 000 8h2" />
            </Key>
          </div>
          <p
            className="shrink-0 pl-2 text-[0.8rem] whitespace-nowrap text-ink-faint tabular-nums"
            title={s.pastedPct > 0 ? `${formatPercent(s.pastedPct)} of the text is pasted` : undefined}
          >
            {plural(s.words, "word")}
            <span className="hidden sm:inline">
              {s.words >= 60 ? ` · ${minutes} min read` : ""}
              {s.pastedPct > 0 ? ` · ${formatPercent(s.pastedPct)} pasted` : ""}
            </span>
          </p>
        </>
      )}
    </div>
  );
}

/** One line to type a web address on. Enter applies it, Escape backs out. */
function LinkField({
  initial,
  onApply,
  onRemove,
  onCancel,
}: {
  initial: string;
  onApply: (href: string) => void;
  onRemove?: () => void;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(initial);
  const [bad, setBad] = useState(false);

  return (
    <form
      className="flex h-[2.1rem] min-w-0 flex-1 items-center gap-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        const href = cleanHref(value);
        if (href) onApply(href);
        else setBad(true);
      }}
    >
      <label htmlFor="link-address" className="label shrink-0">
        Link to
      </label>
      <input
        id="link-address"
        autoFocus
        type="text"
        inputMode="url"
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        placeholder="paste or type a web address"
        value={value}
        aria-invalid={bad}
        onChange={(e) => {
          setValue(e.target.value);
          setBad(false);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            onCancel();
          }
        }}
        className={`line-field ${bad ? "!border-warn" : ""}`}
      />
      <button type="submit" className="btn btn-sm">
        Apply
      </button>
      {onRemove ? (
        <button type="button" className="quiet-btn" onClick={onRemove}>
          Remove
        </button>
      ) : null}
      <button type="button" className="quiet-btn" onClick={onCancel}>
        Cancel
      </button>
    </form>
  );
}
