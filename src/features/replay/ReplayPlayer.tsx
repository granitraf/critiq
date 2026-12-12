"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { EditorState, Plugin, Selection } from "@tiptap/pm/state";
import { Decoration, DecorationSet, EditorView } from "@tiptap/pm/view";
import { Brand } from "@/features/brand/Brand";
import type { GamePhoto } from "@/features/game/daily";
import { Photo } from "@/features/game/Photo";
import type { LoggedEvent } from "@/features/provenance/protocol";
import { formatClock, formatDateTime, formatNumber } from "@/lib/format";
import { buildTimeline, frameAt, MAX_GAP_MS, type Timeline } from "./timeline";

const SPEEDS = [1, 2, 4, 8, 16];

type Loaded = { title: string; photo: GamePhoto | null; timeline: Timeline };

export function ReplayPlayer({ shareId }: { shareId: string }) {
  const [data, setData] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    fetch(`/api/share/${shareId}/replay`, { cache: "no-store" })
      .then((res) => {
        if (!res.ok) throw new Error(String(res.status));
        return res.json() as Promise<{ title: string; photo: GamePhoto | null; events: LoggedEvent[] }>;
      })
      .then((body) => alive && setData({ title: body.title, photo: body.photo ?? null, timeline: buildTimeline(body.events) }))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [shareId]);

  return (
    <div className="min-h-screen pb-44">
      <header className="mx-auto flex max-w-[52rem] items-center justify-between gap-3 px-5 py-4">
        <Link href="/" aria-label="critiq front page">
          <Brand size="sm" />
        </Link>
        <nav className="flex items-center gap-1.5" aria-label="Leave the replay">
          <Link href={`/v/${shareId}`} className="quiet-btn">
            Back to the document
          </Link>
        </nav>
      </header>
      {failed ? (
        <p className="mx-auto max-w-[44rem] px-5 pt-16 text-warn">Could not load the replay.</p>
      ) : data ? (
        <Player title={data.title} photo={data.photo} timeline={data.timeline} />
      ) : (
        <p className="mx-auto max-w-[44rem] px-5 pt-16 text-center text-ink-faint">Loading the writing log…</p>
      )}
    </div>
  );
}

function Player({ title, photo, timeline }: Loaded) {
  const { frames, duration, markers } = timeline;
  const [position, setPosition] = useState(0);
  const positionRef = useRef(0);
  const seek = (to: number) => {
    positionRef.current = to;
    setPosition(to);
  };
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(4);
  const hostRef = useRef<HTMLDivElement>(null);
  const stage = useRef<{ view: EditorView; plugin: Plugin; caret: { pos: number | null } } | null>(null);

  const index = useMemo(() => frameAt(frames, position), [frames, position]);
  const frame = frames[index];
  const empty = frames.length <= 1;

  // A read-only ProseMirror view is the screen the replay is projected on.
  useEffect(() => {
    if (!hostRef.current) return;
    const caret = { pos: null as number | null };
    const plugin = new Plugin({
      props: {
        decorations(state) {
          if (caret.pos === null) return null;
          let pos = Math.min(caret.pos, state.doc.content.size);
          const $pos = state.doc.resolve(pos);
          if (!$pos.parent.inlineContent) pos = Selection.near($pos, -1).head;
          const dom = () => {
            const el = document.createElement("span");
            el.className = "replay-caret";
            return el;
          };
          return DecorationSet.create(state.doc, [Decoration.widget(pos, dom, { side: 1, key: "caret" })]);
        },
      },
    });
    const view = new EditorView(hostRef.current, {
      state: EditorState.create({ doc: frames[0].doc, plugins: [plugin] }),
      editable: () => false,
      attributes: { class: "prose-critiq", "aria-label": "Replay of the document being written" },
    });
    stage.current = { view, plugin, caret };
    return () => {
      view.destroy();
      stage.current = null;
    };
  }, [frames]);

  // Show the current frame.
  useEffect(() => {
    const s = stage.current;
    if (!s) return;
    s.caret.pos = frame.caret;
    s.view.updateState(EditorState.create({ doc: frame.doc, plugins: [s.plugin] }));
    if (playing) s.view.dom.querySelector(".replay-caret")?.scrollIntoView({ block: "nearest" });
  }, [frame, playing]);

  // The playback clock.
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const next = Math.min(duration, positionRef.current + (now - last) * speed);
      last = now;
      positionRef.current = next;
      setPosition(next);
      if (next >= duration) return setPlaying(false);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, speed, duration]);

  const finished = position >= duration;
  const isPlaying = playing && !finished;

  const toggle = () => {
    if (finished) seek(0);
    setPlaying(!isPlaying);
  };

  // Space bar plays and pauses, like a video.
  const toggleRef = useRef(toggle);
  useEffect(() => {
    toggleRef.current = toggle;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (e.code !== "Space" || tag === "BUTTON" || tag === "SELECT" || tag === "A") return;
      e.preventDefault();
      toggleRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // The most recent caption, shown for a moment.
  let note: string | undefined;
  for (let i = index; i >= 0 && position - frames[i].at <= 1800 * speed; i--) {
    if (frames[i].note) {
      note = frames[i].note;
      break;
    }
  }

  return (
    <>
      <main className="mx-auto max-w-[44rem] px-5 pt-6 sm:pt-10">
        {photo ? <Photo photo={photo} alt="The photograph this piece is about" priority className="mb-8 max-w-[24rem]" /> : null}
        <p className="label">Replay</p>
        <h1 className="doc-title mt-2 text-[2rem] sm:text-[2.5rem]">{title || "Untitled"}</h1>
        {empty ? <p className="mt-8 text-ink-soft">Nothing has been written in this document yet, so there is nothing to replay.</p> : null}
        {timeline.broken ? (
          <p className="mt-4 text-[0.94rem] text-warn">Part of the log could not be replayed; the replay stops where the problem begins.</p>
        ) : null}
        <div ref={hostRef} className="mt-6 sm:mt-8" />
      </main>

      <div className="fixed inset-x-0 bottom-0 z-30 border-t-2 border-ink bg-paper">
        <div className="mx-auto max-w-[52rem] px-4 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5">
          <p className="h-6 truncate text-[0.84rem] text-ink-soft" aria-live="polite">
            {position === 0 && !isPlaying ? "Press play to watch this being written." : (note ?? formatDateTime(frame.t))}
          </p>

          {/* Scrubber, with marks for pastes and for leaving the window */}
          <div className="relative mt-1">
            <div className="pointer-events-none absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 bg-line">
              <div className="h-full bg-ink" style={{ width: `${duration ? (position / duration) * 100 : 0}%` }} />
            </div>
            {markers.map((m, i) => (
              <span
                key={i}
                title={m.label}
                className={`pointer-events-none absolute top-1/2 h-3.5 w-[3px] -translate-x-1/2 -translate-y-1/2 ${
                  m.kind === "paste" ? "bg-pasted-edge" : "bg-ink-faint"
                }`}
                style={{ left: `${duration ? (m.at / duration) * 100 : 0}%` }}
              />
            ))}
            <input
              type="range"
              className="replay-range block"
              min={0}
              max={Math.max(1, Math.round(duration))}
              step={1}
              value={Math.round(position)}
              disabled={empty}
              aria-label="Position in the replay"
              aria-valuetext={`${formatClock(position)} of ${formatClock(duration)}`}
              onChange={(e) => seek(Number(e.target.value))}
            />
          </div>

          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
            <button type="button" className="btn btn-sm min-w-[5.5rem]" onClick={toggle} disabled={empty}>
              {isPlaying ? "Pause" : finished && !empty ? "Play again" : "Play"}
            </button>
            <label className="flex items-center gap-1.5 text-[0.84rem] text-ink-soft">
              Speed
              <select
                value={speed}
                onChange={(e) => setSpeed(Number(e.target.value))}
                className="cursor-pointer border-b-2 border-ink bg-transparent py-0.5 pr-1 font-[inherit] text-ink"
                aria-label="Playback speed"
              >
                {SPEEDS.map((s) => (
                  <option key={s} value={s}>
                    {s}×
                  </option>
                ))}
              </select>
            </label>
            <p className="tabular-nums text-[0.84rem] text-ink-soft">
              {formatClock(position)} / {formatClock(duration)}
            </p>
            <p className="ml-auto hidden text-[0.76rem] text-ink-faint sm:block">
              Event {formatNumber(index)} of {formatNumber(frames.length - 1)} · pauses over {MAX_GAP_MS / 1000}s are shortened ·{" "}
              <span className="pasted-swatch">pasted</span> <span className="ml-1 inline-block h-3 w-[3px] bg-ink-faint align-middle" /> left window
            </p>
          </div>
        </div>
      </div>
    </>
  );
}
