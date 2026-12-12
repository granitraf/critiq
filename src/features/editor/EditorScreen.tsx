"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import { Placeholder } from "@tiptap/extensions";
import { Logo } from "@/features/brand/Brand";
import { Heading } from "@/features/brand/Type";
import { TimerClock, TimerFace, TimerLine } from "@/features/game/ChallengeTimer";
import { isEdit } from "@/features/game/clock";
import { formatGameDay, type GamePhoto } from "@/features/game/daily";
import { Photo } from "@/features/game/Photo";
import { PhotoReel } from "@/features/game/PhotoReel";
import { createProvenanceExtension } from "@/features/provenance/extension";
import { createGuardContext } from "@/features/provenance/guard";
import type { LogItem } from "@/features/provenance/protocol";
import { schemaExtensions, type DocJSON } from "@/features/provenance/schema";
import { plural, spellLength } from "@/lib/format";
import { browserBackupStore, openWithBackup, type BackupStore, type Kept, type PendingBatch } from "./backup";
import { ProvenancePanel } from "./ProvenancePanel";
import { attachRecorder } from "./recorder";
import { SyncClient, type SyncStatus } from "./sync";
import { Toolbar } from "./Toolbar";

const MAX_TITLE_LENGTH = 120;

/**
 * How the photo is kept in sight while writing. Change this one word to try another.
 * "pinned": the photo stays put under the top bar and the writing scrolls up beneath it.
 * "dock": the photo scrolls away with the page, and a small copy appears in the top bar.
 * "side": on a wide screen the photo stands on the left and the writing on the right;
 *         on a narrow one it behaves like "dock".
 * The styles for each are under "Keeping the photo in sight" in globals.css.
 */
const PHOTO_LAYOUT: "pinned" | "dock" | "side" = "pinned";

/**
 * How close to the edges of the window the caret may get before the page
 * scrolls to keep it in view. The top is kept up to date with whatever is
 * stuck there (the bar, and the photo when it is pinned), so the line being
 * written is never hidden behind it. The editor reads this each time it scrolls.
 */
const CARET_EDGE = { top: 0, right: 0, bottom: 28, left: 0 };

/** What the server says about a timed piece (see game/challenge.ts). */
type ChallengeState = {
  durationMs: number;
  started: boolean;
  msLeft: number;
  overdue: boolean;
  completed: boolean;
  score: number | null;
  lastStretchMs: number;
};

type ServerDocument = {
  id: string;
  title: string;
  /** Set when this is a piece for the daily game: the photo it is about, and its day. */
  photo: GamePhoto | null;
  gameDay: string | null;
  content: DocJSON;
  version: number;
  lastBatchId: string | null;
  shareId: string;
  /** Set when the piece is a timed challenge. */
  challenge: ChallengeState | null;
  /** For a challenge not yet begun: the photos the opening reel spins past. */
  reel: string[] | null;
};

type LoadedDocument = ServerDocument & {
  /** Unsent writing carried over from this browser's backup. */
  pending: { sending: PendingBatch | null; queue: LogItem[] } | null;
  /** Writing that could not be saved to the record, set aside in this browser. */
  kept: Kept | null;
  /** For a challenge already under way: when it ends, on this page's own clock. */
  deadline: number | null;
  /** Opened from "Start writing": show the photo reel first. */
  spin: boolean;
};

/** Loads the document fresh from the server, then opens the workspace. */
export function EditorScreen({ id }: { id: string }) {
  const [doc, setDoc] = useState<LoadedDocument | null>(null);
  const [error, setError] = useState<"not-found" | "failed" | null>(null);
  const [store] = useState(browserBackupStore);
  // "Start writing" opens the piece with ?spin=1. It is read once and taken off the address straight away, so a reload goes straight to the page.
  const spinRef = useRef<boolean | null>(null);

  useEffect(() => {
    let alive = true;
    if (spinRef.current === null) {
      spinRef.current = new URLSearchParams(window.location.search).has("spin");
      if (spinRef.current) window.history.replaceState(window.history.state, "", window.location.pathname);
    }
    const spin = spinRef.current;
    fetch(`/api/documents/${id}`, { cache: "no-store" })
      .then((res) => {
        if (res.status === 404) throw new Error("not-found");
        if (!res.ok) throw new Error("failed");
        return res.json() as Promise<ServerDocument>;
      })
      .then((loaded) => {
        if (!alive) return;
        // Anything typed here before and never confirmed by the server is put back first.
        const opened = openWithBackup(store, id, loaded, Date.now());
        const ch = loaded.challenge;
        setDoc({
          ...loaded,
          content: opened.content,
          pending: opened.pending,
          kept: opened.kept,
          deadline: ch && ch.started && !ch.completed ? performance.now() + ch.msLeft : null,
          spin,
        });
      })
      .catch((err: Error) => alive && setError(err.message === "not-found" ? "not-found" : "failed"));
    return () => {
      alive = false;
    };
  }, [id, store]);

  if (error) {
    return (
      <main className="mx-auto max-w-2xl px-5 py-24">
        <Heading as="h1" size="xl">
          {error === "not-found" ? "No such piece" : "Could not open the piece"}
        </Heading>
        <p className="mt-3 text-ink-soft">
          {error === "not-found"
            ? "It may have been created on a different machine."
            : "The server did not answer. Anything you typed is still kept in this browser; open the piece again when the server is back."}
        </p>
        <Link href="/" className="btn mt-8">
          Back to the front page
        </Link>
      </main>
    );
  }
  if (!doc) return <EditorSkeleton />;
  return <Workspace key={doc.id} doc={doc} store={store} />;
}

export function EditorSkeleton() {
  return (
    <main className="mx-auto max-w-[44rem] px-5 pt-28" aria-busy="true" aria-label="Opening the piece">
      <div className="h-10 w-2/3 bg-paper-deep" />
      <div className="mt-10 space-y-4">
        <div className="h-4 w-full bg-paper-deep" />
        <div className="h-4 w-11/12 bg-paper-deep" />
        <div className="h-4 w-4/5 bg-paper-deep" />
      </div>
    </main>
  );
}

const STATUS_LABEL: Record<SyncStatus["state"], string> = {
  saved: "Saved",
  saving: "Saving…",
  offline: "Offline. Will retry",
  conflict: "Out of date",
  rejected: "Edit refused",
  closed: "Saved",
};

/**
 * Where a piece is in its life.
 * open: an untimed page. ready: a challenge, clock not yet started.
 * running: the clock is going. ending: locked, being saved and completed.
 * done: a finished challenge, read-only for good.
 */
type Phase = "open" | "ready" | "running" | "ending" | "done";

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function Workspace({ doc, store }: { doc: LoadedDocument; store: BackupStore }) {
  const router = useRouter();
  const challenge = doc.challenge;

  // One guard context and one sync client for the life of this document.
  const [{ ctx, sync, provenance }] = useState(() => {
    const ctx = createGuardContext();
    const sync = new SyncClient(doc.id, doc.version, { store, pending: doc.pending ?? undefined });
    return { ctx, sync, provenance: createProvenanceExtension(ctx) };
  });
  const status = useSyncExternalStore(sync.subscribe, sync.getSnapshot, sync.getSnapshot);
  const halted = status.state === "conflict" || status.state === "rejected";
  const [panelOpen, setPanelOpen] = useState(false);
  // The opening reel, for a challenge started just now; then the page comes in (`entered`).
  const [reeling, setReeling] = useState(
    () => doc.spin && !!doc.photo && !!doc.reel?.length && !!challenge && !challenge.started && !window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  const [entered, setEntered] = useState(false);
  const [copied, setCopied] = useState(false);
  const [kept, setKept] = useState(doc.kept);
  // What is stuck to the top of the window: the bar, and under it the photo when it is pinned.
  const rootRef = useRef<HTMLDivElement>(null);
  const headRef = useRef<HTMLElement>(null);
  const pinRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const head = headRef.current;
    if (!head) return;
    const measure = () => {
      const pin = pinRef.current;
      const stuck = pin && getComputedStyle(pin).position === "sticky" ? pin.offsetHeight : 0;
      rootRef.current?.style.setProperty("--head-h", `${head.offsetHeight}px`);
      CARET_EDGE.top = head.offsetHeight + stuck + 12;
    };
    const watch = new ResizeObserver(measure);
    watch.observe(head);
    if (pinRef.current) watch.observe(pinRef.current);
    measure();
    return () => watch.disconnect();
  }, []);

  // Once the photo has scrolled up out of sight, a small copy of it sits in the top bar.
  const photoRef = useRef<HTMLDivElement>(null);
  const [docked, setDocked] = useState(false);
  useEffect(() => {
    const el = photoRef.current;
    if (!el) return;
    // Counted as gone when no more than a sliver is left below the bar (about 6rem tall).
    const watch = new IntersectionObserver(([entry]) => setDocked(!entry.isIntersecting && entry.boundingClientRect.top < 0), {
      rootMargin: "-150px 0px 0px 0px",
    });
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  const [phase, setPhase] = useState<Phase>(() => {
    if (!challenge) return "open";
    if (challenge.completed) return "done";
    if (challenge.overdue) return "ending";
    return challenge.started ? "running" : "ready";
  });
  // When the challenge ends, on this page's steady clock. Null until the first keystroke.
  const [deadline, setDeadline] = useState<number | null>(doc.deadline);
  const deadlineRef = useRef(doc.deadline);
  const [completeFailed, setCompleteFailed] = useState(false);
  // The title as typed, whether or not it has been saved yet. It is sent again with the completion.
  const titleRef = useRef(doc.title);
  const canType = !halted && status.state !== "closed" && (phase === "open" || phase === "ready" || phase === "running");

  // A piece for the daily game spreads its top bar across the window, so the clock sits in the corner.

  const editor = useEditor({
    extensions: [
      ...schemaExtensions,
      provenance,
      Placeholder.configure({
        placeholder: challenge ? "The clock starts when you start typing…" : doc.photo ? "Write what the photo brings up…" : "Start writing…",
      }),
    ],
    content: doc.content,
    editable: canType,
    immediatelyRender: false,
    // Paste rules rewrite pasted content after the fact; we want pasted
    // content left exactly as it arrived.
    enablePasteRules: false,
    editorProps: {
      attributes: { class: "prose-critiq", "aria-label": "The piece", spellcheck: "true" },
      scrollThreshold: CARET_EDGE,
      scrollMargin: CARET_EDGE,
    },
  });

  // Every log item goes to the server. In a challenge, the first edit starts the clock.
  const push = useCallback(
    (item: LogItem) => {
      if (challenge && deadlineRef.current === null && isEdit(item)) {
        deadlineRef.current = performance.now() + challenge.durationMs;
        setDeadline(deadlineRef.current);
        setPhase("running");
      }
      sync.push(item);
    },
    [challenge, sync],
  );

  // Record everything that happens in the editor, until the piece is locked.
  const recording = phase !== "ending" && phase !== "done";
  useEffect(() => {
    if (!editor || !recording) return;
    return attachRecorder(editor, ctx, push);
  }, [editor, ctx, push, recording]);

  // Give the backup the words on screen, and send anything carried over from last time.
  useEffect(() => {
    if (editor) sync.start(() => editor.getText({ blockSeparator: "\n" }));
  }, [editor, sync]);

  // Lock the editor when writing has to stop. The text stays exactly where it is.
  useEffect(() => {
    if (editor && editor.isEditable !== canType) editor.setEditable(canType);
  }, [editor, canType]);

  // Send what we have when the page is hidden or closed; warn if we could not.
  useEffect(() => {
    const flush = () => void sync.flushNow();
    const onVisibility = () => document.hidden && flush();
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      sync.backupNow();
      if (sync.hasPending && sync.getSnapshot().state === "offline") e.preventDefault();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", flush);
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      flush();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, [sync]);

  // --- ending a challenge -----------------------------------------------------
  const finishing = useRef(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const finish = useCallback(
    async (endedBy: "button" | "timer") => {
      if (!challenge || finishing.current) return;
      finishing.current = true;
      const left = deadlineRef.current === null ? challenge.durationMs : deadlineRef.current - performance.now();
      const elapsedMs = Math.max(0, Math.min(challenge.durationMs, challenge.durationMs - left));
      setPhase("ending");
      setCompleteFailed(false);
      // Everything typed goes to the server first, however long that takes.
      await sync.flushNow();
      for (let wait = 1000; alive.current; wait = Math.min(wait * 2, 15_000)) {
        try {
          const res = await fetch(`/api/documents/${doc.id}/complete`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ endedBy, elapsedMs, title: titleRef.current }),
          });
          if (res.ok) {
            if (alive.current) router.push(`/d/${doc.id}/results?play=1`);
            return;
          }
          if (res.status >= 400 && res.status < 500) {
            // The server will not complete it; trying again will not help.
            finishing.current = false;
            if (alive.current) setCompleteFailed(true);
            return;
          }
        } catch {
          // Offline: the piece is locked and safe; keep trying.
        }
        await sleep(wait);
      }
    },
    [challenge, doc.id, router, sync],
  );

  // The server's clock ran out first, or the piece was already past its deadline when opened.
  const shouldFinish = challenge !== null && !challenge.completed && (status.state === "closed" || challenge.overdue);
  useEffect(() => {
    if (!shouldFinish) return;
    const timer = setTimeout(() => void finish("timer"), 0);
    return () => clearTimeout(timer);
  }, [shouldFinish, finish]);

  const share = useCallback(async () => {
    const url = `${window.location.origin}/v/${doc.shareId}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      window.prompt("Copy this link to share the verified page:", url);
    }
  }, [doc.shareId]);

  const timed = phase === "ready" || phase === "running" || phase === "ending";
  const timerProps = challenge
    ? { deadline, fullMs: challenge.started ? challenge.msLeft : challenge.durationMs, lastStretchMs: challenge.lastStretchMs }
    : null;
  const statusText =
    phase === "done"
      ? "Finished"
      : phase === "ending"
        ? status.state === "offline"
          ? "Offline. Your piece is safe; still trying"
          : "Saving your piece…"
        : STATUS_LABEL[status.state];
  const quietStatus = (phase === "ready" || phase === "running" || phase === "open") && !halted && (status.state === "saved" || status.state === "saving");

  return (
    <div className="min-h-screen" ref={rootRef} data-photo-layout={doc.photo ? PHOTO_LAYOUT : undefined}>
      {/* One row: the logo, the formatting keys in the middle, and on the right the way out and the clock. On a narrow screen the keys drop to a row of their own. */}
      <header ref={headRef} className="editor-head sticky top-0 z-30 bg-paper" data-docked={docked || undefined}>
        <div className="editor-head-row">
          <div className="editor-head-brand">
            <Link href="/" className="flex shrink-0 items-center" aria-label="Front page" title="Front page" onClick={() => void sync.flushNow()}>
              <Logo size="md" />
            </Link>
            {/* Saving goes on quietly: it is only said out loud when something needs saying. Screen readers still hear all of it. */}
            <p
              className={quietStatus ? "sr-only" : `min-w-0 truncate text-[0.84rem] ${status.state === "offline" || halted ? "text-warn" : "text-ink-faint"}`}
              role="status"
              aria-live="polite"
            >
              {statusText}
            </p>
          </div>
          {editor ? (
            <div className="editor-head-tools">
              <Toolbar editor={editor} />
            </div>
          ) : null}
          <div className="editor-head-actions">
            {doc.photo && PHOTO_LAYOUT !== "pinned" ? (
              <button
                type="button"
                className="photo-dock"
                data-on={docked || undefined}
                tabIndex={docked ? 0 : -1}
                aria-hidden={!docked}
                aria-label="The photo. Press to go back up to it"
                // Keep the caret where it is: pressing this must not take the keyboard away from the writing.
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
              >
                <Photo photo={doc.photo} alt="" size="thumb" />
                <span className="photo-dock-big">
                  <Photo photo={doc.photo} alt="" />
                </span>
              </button>
            ) : null}
            {timed && timerProps ? (
              <>
                <button
                  type="button"
                  className="btn btn-go complete-btn"
                  data-live={phase === "running" || undefined}
                  disabled={phase !== "running"}
                  onClick={() => void finish("button")}
                  title={phase === "ready" ? "The clock starts when you start typing" : "Finish now and see how you did"}
                >
                  Complete
                </button>
                {phase === "ending" ? <TimerFace ms={0} state="last" /> : <TimerClock {...timerProps} onZero={() => void finish("timer")} />}
              </>
            ) : (
              <>
                <button type="button" className="quiet-btn" onClick={() => setPanelOpen(true)}>
                  Proof
                </button>
                <Link href={`/v/${doc.shareId}/replay`} className="quiet-btn" onClick={() => void sync.flushNow()}>
                  Replay
                </Link>
                {phase === "done" ? (
                  <Link href={`/d/${doc.id}/results`} className="quiet-btn">
                    Results
                  </Link>
                ) : null}
                <button type="button" className="btn btn-sm ml-1.5" onClick={() => void share()} title="Copy the link to the public, read-only page">
                  {copied ? "Link copied" : "Share"}
                </button>
              </>
            )}
          </div>
        </div>
        {timed && challenge && timerProps ? (
          phase === "ending" ? (
            <div className="timer-line" data-state="last" aria-hidden>
              <span style={{ width: "100%" }} />
            </div>
          ) : (
            <TimerLine {...timerProps} durationMs={challenge.durationMs} />
          )
        ) : null}
      </header>

      {halted ? (
        <div className="mx-auto mt-5 max-w-[44rem] px-5">
          <div className="border-l-4 border-warn py-1 pl-4" role="alert">
            <Heading as="p" size="sm" className="text-warn">
              {status.state === "conflict" ? "This copy is out of date" : "The server refused an edit"}
            </Heading>
            <p className="mt-1 text-ink-soft">
              {status.message} Nothing you typed has been lost: it is all still on this page, and a copy is kept in this browser. The page is locked so the two
              do not drift further apart. Reload to carry on from the last saved version; what was not saved will be shown beside it.
            </p>
            <div className="mt-3 flex flex-wrap gap-3">
              <button type="button" className="btn btn-sm" onClick={() => void navigator.clipboard?.writeText(editor?.getText({ blockSeparator: "\n" }) ?? "")}>
                Copy my text
              </button>
              <button type="button" className="quiet-btn" onClick={() => window.location.reload()}>
                Reload
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {completeFailed ? (
        <div className="mx-auto mt-5 max-w-[44rem] px-5">
          <div className="border-l-4 border-warn py-1 pl-4" role="alert">
            <p className="text-ink-soft">The piece is saved, but it could not be marked as complete. Reload the page to try again.</p>
          </div>
        </div>
      ) : null}

      {kept ? (
        <KeptText
          kept={kept}
          onDiscard={() => {
            store.clearKept(doc.id);
            setKept(null);
          }}
        />
      ) : null}

      {reeling && doc.photo && doc.reel ? (
        <PhotoReel
          reel={doc.reel}
          photo={doc.photo}
          date={doc.gameDay ? formatGameDay(doc.gameDay) : ""}
          onDone={() => {
            setReeling(false);
            setEntered(true);
          }}
        />
      ) : null}

      {/* With a photo: the photo first, large and in the middle, then the title and the text under it. */}
      <main className={`${doc.photo ? "px-5 pt-6 sm:pt-9" : "px-5 pt-10 sm:pt-14"}${entered ? " editor-enter" : ""}`}>
        {doc.photo ? (
          <div className="editor-aside">
            {/* The label and the photo: the part that stays put when the photo is pinned. */}
            <div className="editor-pin" ref={pinRef}>
              <section className="editor-photo mx-auto" aria-label="The photo">
                <div className="mb-2 text-center">
                  <p className="label">{doc.gameDay ? `Photo for ${formatGameDay(doc.gameDay)}` : "The photo"}</p>
                </div>
                <div ref={photoRef}>
                  <Photo photo={doc.photo} alt="The photograph this piece is about" priority />
                </div>
              </section>
            </div>
            <p className="editor-photo-note mx-auto max-w-[34rem] text-center font-[family-name:var(--font-ui)] text-[0.78rem] leading-[1.5] text-ink-faint">
              {phase === "done"
                ? "This piece is finished. It can be read, replayed and shared, but not changed."
                : challenge
                  ? `${capital(spellLength(challenge.durationMs))} on the clock, starting when you start typing. Write what the photo brings up: a story, a memory, a feeling. No pasting, and stay on the page.`
                  : "Write what it brings up: a story, a memory, a feeling, or only the thing in the picture."}
            </p>
          </div>
        ) : null}
        <div className="editor-page mx-auto max-w-[44rem] min-w-0">
          <TitleField
            documentId={doc.id}
            initial={doc.title}
            latestRef={titleRef}
            onEnter={() => {
              // Focus straight away so a fast typist's next key lands in the body.
              editor?.view.dom.focus();
              editor?.commands.focus("start");
            }}
            disabled={!canType}
          />
          <div className="mt-6 sm:mt-8">
            <EditorContent editor={editor} />
          </div>
        </div>
      </main>

      {panelOpen ? <ProvenancePanel documentId={doc.id} flush={sync.flushNow} onClose={() => setPanelOpen(false)} /> : null}
    </div>
  );
}

/**
 * Writing that is kept in this browser but is not part of the piece: it was
 * typed, never reached the record, and cannot be put back as typed text.
 */
function KeptText({ kept, onDiscard }: { kept: Kept; onDiscard: () => void }) {
  const [copied, setCopied] = useState(false);
  const words = kept.text.trim().split(/\s+/).filter(Boolean).length;
  return (
    <div className="mx-auto mt-5 max-w-[44rem] px-5">
      <section className="border-2 border-ink px-4 py-3" aria-label="Text kept in this browser">
        <Heading as="h2" size="sm">
          Kept in this browser
        </Heading>
        <p className="mt-1 text-ink-soft">
          This is the page as it stood ({plural(words, "word")}) when some of it could not be saved to the record. The part that was not saved is not in the
          piece. Copy what you need; putting it back in by paste will count as pasted.
        </p>
        <pre className="mt-3 max-h-48 overflow-auto border-l-4 border-line pl-3 font-[family-name:var(--font-ui)] text-[0.86rem] leading-[1.5] whitespace-pre-wrap text-ink">
          {kept.text}
        </pre>
        <div className="mt-3 flex flex-wrap gap-3">
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => {
              void navigator.clipboard?.writeText(kept.text);
              setCopied(true);
              setTimeout(() => setCopied(false), 2200);
            }}
          >
            {copied ? "Copied" : "Copy it"}
          </button>
          <button type="button" className="quiet-btn" onClick={onDiscard}>
            Discard it
          </button>
        </div>
      </section>
    </div>
  );
}

/** The title: a plain field saved on its own. It is not part of the proof. */
function TitleField({
  documentId,
  initial,
  latestRef,
  onEnter,
  disabled,
}: {
  documentId: string;
  initial: string;
  /** Always holds the title as typed, for whoever needs it before it is saved. */
  latestRef: { current: string };
  onEnter: () => void;
  disabled: boolean;
}) {
  const [title, setTitle] = useState(initial);
  const ref = useRef<HTMLTextAreaElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const save = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = undefined;
    void fetch(`/api/documents/${documentId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: latestRef.current }),
      keepalive: true,
    }).catch(() => {});
  }, [documentId, latestRef]);

  // Grow with the text.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [title]);

  // A title still waiting to be saved goes out when the field is locked or goes away.
  useEffect(() => {
    if (disabled && timer.current) save();
  }, [disabled, save]);
  useEffect(
    () => () => {
      if (timer.current) save();
    },
    [save],
  );

  return (
    <textarea
      ref={ref}
      value={title}
      rows={1}
      maxLength={MAX_TITLE_LENGTH}
      placeholder="Untitled"
      aria-label="Title"
      disabled={disabled}
      onChange={(e) => {
        const next = e.target.value.replace(/\n/g, " ");
        latestRef.current = next;
        setTitle(next);
        clearTimeout(timer.current);
        timer.current = setTimeout(save, 600);
      }}
      onBlur={() => {
        if (latestRef.current !== initial || timer.current) save();
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          onEnter();
        }
      }}
      className="doc-title block w-full resize-none overflow-hidden bg-transparent text-[2rem] outline-none placeholder:text-line disabled:opacity-100 sm:text-[2.5rem]"
    />
  );
}
