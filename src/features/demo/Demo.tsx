"use client";
/* eslint-disable @next/next/no-img-element -- tiny thumbnails inside drawn scenes */

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

/**
 * The moving pictures under each step of "What critiq does" on the home
 * page: small Mac-style browser windows acting out that step, floating over
 * the page with nothing behind them.
 *
 * They are drawn, not filmed: each scene is a function of the time `t` (in
 * milliseconds since its loop began), so there is no video file, no player,
 * no sound and nothing to pause, point at or click. A scene plays while it is
 * on screen, and starts again when it reaches its end. With "reduce motion"
 * on it shows one still frame instead.
 *
 * To change a scene, edit its function below; to retime it, change the
 * numbers (all in milliseconds) and its entry in SCENES.
 */

export type DemoScene = "photo" | "record" | "paste" | "leave" | "score" | "wrapped" | "archive";

type SceneProps = { t: number; thumbs: string[] };

// ---- Timing helpers ----------------------------------------------------------------

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
/** How far `t` is from `a` to `b`, 0 to 1. */
const seg = (t: number, a: number, b: number) => clamp01((t - a) / (b - a));
const ease = (p: number) => p * p * (3 - 2 * p);
const outCubic = (p: number) => 1 - Math.pow(1 - p, 3);
/** As much of `text` as has been typed by `t`, starting at `start`, at `cps` letters a second. */
const typed = (text: string, t: number, start: number, cps = 13) => text.slice(0, Math.max(0, Math.floor(((t - start) / 1000) * cps)));
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

type Point = { at: number; x: number; y: number };
/** Where the pointer is at `t`, easing between the points of its path (in % of the scene). */
function along(path: Point[], t: number) {
  if (t <= path[0].at) return path[0];
  for (let i = 1; i < path.length; i++) {
    if (t <= path[i].at) {
      const p = ease(seg(t, path[i - 1].at, path[i].at));
      return { x: path[i - 1].x + (path[i].x - path[i - 1].x) * p, y: path[i - 1].y + (path[i].y - path[i - 1].y) * p };
    }
  }
  return path[path.length - 1];
}

// ---- Shared pieces -----------------------------------------------------------------

type Box = { left: string; top: string; width: string; height: string };

/** A Mac-style browser window: three dots, then an address or a row of tabs. */
function Win({
  title,
  tabs,
  box,
  style,
  children,
}: {
  title?: string;
  tabs?: { label: string; active: boolean }[];
  box: Box;
  style?: CSSProperties;
  children: ReactNode;
}) {
  return (
    <div className="demo-win" style={{ ...box, ...style }}>
      <div className="demo-bar">
        <i />
        <i />
        <i />
        {tabs ? (
          tabs.map((tab) => (
            <span key={tab.label} className="demo-tab" data-active={tab.active || undefined}>
              {tab.label}
            </span>
          ))
        ) : (
          <span className="demo-url">{title}</span>
        )}
      </div>
      <div className="demo-body">{children}</div>
    </div>
  );
}

/** The top bar of a critiq page. */
function Top({ status, warn, children }: { status: string; warn?: boolean; children?: ReactNode }) {
  return (
    <div className="demo-top">
      <b>critiq</b>
      <span className="demo-status" data-warn={warn || undefined}>
        {status}
      </span>
      {children}
    </div>
  );
}

const Caret = ({ t }: { t: number }) => <span className="demo-caret" style={{ opacity: Math.floor(t / 450) % 2 ? 0 : 1 }} />;

function Pointer({ x, y }: { x: number; y: number }) {
  return (
    <svg className="demo-pointer" style={{ left: `${x}%`, top: `${y}%` }} viewBox="0 0 12 18" aria-hidden>
      <path d="M1 1v13.5l3.5-3.3 2.4 5.3 2-.9-2.4-5.2H11z" fill="#211f1c" stroke="#fff" strokeWidth="1" strokeLinejoin="round" />
    </svg>
  );
}

/** A ring that spreads from a click. */
function Click({ t, at, x, y }: { t: number; at: number; x: number; y: number }) {
  const p = seg(t, at, at + 420);
  if (p <= 0 || p >= 1) return null;
  return <span className="demo-click" style={{ left: `${x}%`, top: `${y}%`, opacity: 1 - p, transform: `translate(-50%, -50%) scale(${0.4 + p * 1.6})` }} />;
}

/** A key press shown beside the pointer. */
function Keys({ t, from, to, x, y, children }: { t: number; from: number; to: number; x: number; y: number; children: ReactNode }) {
  if (t < from || t > to) return null;
  const p = Math.min(seg(t, from, from + 160), 1 - seg(t, to - 200, to));
  return (
    <span className="demo-keys" style={{ left: `${x}%`, top: `${y}%`, opacity: p, transform: `translateY(${(1 - p) * 0.4}em)` }}>
      {children}
    </span>
  );
}

const Lock = ({ shut }: { shut: number }) => (
  <svg className="demo-lock" viewBox="0 0 12 14" style={{ opacity: shut }} aria-hidden>
    <path d="M3.5 6V4a2.5 2.5 0 015 0v2" fill="none" stroke="currentColor" strokeWidth="1.4" />
    <rect x="1.5" y="6" width="9" height="7" rx="1" fill="currentColor" />
  </svg>
);

// ---- 01: the reel, the clock, the first keystroke ----------------------------------------

function PhotoScene({ t, thumbs }: SceneProps) {
  const today = thumbs[thumbs.length - 1];
  const reel = thumbs.slice(0, -1);
  // The reel: fast, slowing, a little past today's photo, then back onto it.
  const spin = seg(t, 400, 3600);
  const travelled = spin < 1 ? (reel.length + 0.15) * outCubic(spin) : reel.length + 0.15 * (1 - ease(seg(t, 3600, 3900)));
  const landed = t >= 3900;
  const reelOpacity = 1 - seg(t, 4600, 5100);
  // In on the clock, and back out.
  const zoom = 1 + 1.5 * (ease(seg(t, 5400, 6200)) - ease(seg(t, 7400, 8200)));
  const startTyping = 8500;
  const text = typed("Nobody had moved the barrel in years, and the grass knew it.", t, startTyping);
  const running = text.length > 0;
  const left = 180 - (running ? Math.max(0, Math.floor((t - startTyping) / 1000)) : 0);

  return (
    <Win title="critiq" box={{ left: "5%", top: "4%", width: "90%", height: "92%" }}>
      <div className="demo-page" style={{ transform: `scale(${zoom})`, transformOrigin: "100% 0%" }}>
        <Top status={running ? "Saving…" : "Saved"}>
          <span className="demo-btn" data-off={!running || undefined}>
            Complete
          </span>
          <span className="demo-timer" data-state={running ? "running" : "ready"}>
            {clock(left)}
          </span>
        </Top>
        <div className="demo-doc">
          <img className="demo-photo" src={today} alt="" />
          <p className="demo-text">
            {text || <span className="demo-placeholder">The clock starts when you start typing…</span>}
            <Caret t={t} />
          </p>
        </div>
      </div>
      {reelOpacity > 0 ? (
        <div className="demo-reel" style={{ opacity: reelOpacity }}>
          <span className="demo-label">{landed ? "Photo of today" : "Picking today’s photo"}</span>
          <b className="demo-head">{landed ? "Today’s photo" : "Spinning…"}</b>
          <div className="demo-reel-frame" data-landed={landed || undefined}>
            <div className="demo-reel-view">
              <div style={{ height: "100%", transform: `translateY(${-(reel.length - travelled) * 100}%)` }}>
                {[today, ...reel].map((src, i) => (
                  <img key={i} src={src} alt="" />
                ))}
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </Win>
  );
}

// ---- 02: every keystroke, kept ---------------------------------------------------------------

const RECORD_ROWS = [
  { at: 600, time: "0:00.6", what: "typed", text: "The tide went owt" },
  { at: 2500, time: "0:02.5", what: "deleted", text: "owt" },
  { at: 3200, time: "0:03.2", what: "typed", text: "out" },
  { at: 3700, time: "0:03.7", what: "typed", text: "and took the pier with it." },
  { at: 7000, time: "0:07.0", what: "paused", text: "1.2 seconds" },
  { at: 7100, time: "0:07.1", what: "typed", text: "Nobody saw." },
];

function RecordScene({ t }: SceneProps) {
  const first = typed("The tide went owt", t, 600, 12);
  const deleted = Math.floor(seg(t, 2500, 2950) * 3);
  const text =
    (deleted ? first.slice(0, first.length - deleted) : first) +
    typed("out", t, 3200, 10) +
    typed(" and took the pier with it.", t, 3700) +
    typed(" Nobody saw.", t, 7100);
  const sealed = seg(t, 8600, 8900);

  return (
    <>
      <Win title="critiq" box={{ left: "3%", top: "5%", width: "60%", height: "84%" }}>
        <Top status={t > 600 && t < 8200 ? "Saving…" : "Saved"}>
          <span className="demo-timer" data-state="running">
            {clock(180 - Math.max(0, Math.floor((t - 600) / 1000)))}
          </span>
        </Top>
        <div className="demo-doc" style={{ paddingRight: "20%" }}>
          <p className="demo-text demo-text-lg">
            {text}
            <Caret t={t} />
          </p>
        </div>
      </Win>
      <Win title="The record" box={{ left: "54%", top: "13%", width: "43%", height: "80%" }}>
        <ul className="demo-rows">
          {RECORD_ROWS.map((row) => {
            const p = ease(seg(t, row.at, row.at + 260));
            return (
              <li key={row.at} style={{ opacity: p, transform: `translateY(${(1 - p) * 0.6}em)` }}>
                <span className="demo-row-time">{row.time}</span>
                <b>{row.what}</b>
                <span className="demo-row-text">{row.text}</span>
                <Lock shut={seg(t, row.at + 500, row.at + 700)} />
              </li>
            );
          })}
        </ul>
        <p className="demo-sealed" style={{ opacity: sealed, transform: `translateY(${(1 - sealed) * 0.5}em)` }}>
          <Lock shut={1} /> Can’t be edited or deleted
        </p>
      </Win>
    </>
  );
}

/** An orange starburst, for the corner of the AI chat window. */
function Spark() {
  return (
    <svg className="demo-spark" viewBox="0 0 24 24" aria-hidden>
      {Array.from({ length: 12 }, (_, i) => {
        const a = (i / 12) * Math.PI * 2 + 0.2;
        const far = i % 2 ? 9.2 : 11;
        return <line key={i} x1={12 + Math.cos(a) * 2.2} y1={12 + Math.sin(a) * 2.2} x2={12 + Math.cos(a) * far} y2={12 + Math.sin(a) * far} />;
      })}
    </svg>
  );
}

// ---- 03: a paste shows, for good ----------------------------------------------------------------

const REPLY = "The barrel sat where they had left it, rust red in the long grass at the edge of the field.";
const POINTER_PASTE: Point[] = [
  { at: 0, x: 44, y: 78 },
  { at: 2100, x: 7.5, y: 49 },
  { at: 3400, x: 51, y: 57 },
  { at: 4600, x: 70, y: 19 },
  { at: 5400, x: 62, y: 62 },
  { at: 11500, x: 62, y: 62 },
];

function PasteScene({ t }: SceneProps) {
  const selected = Math.floor(seg(t, 2200, 3400) * REPLY.length);
  const front = t >= 4600;
  const pasted = t >= 5800;
  const tail = typed(" Nobody ever moved it.", t, 7000);
  const pointer = along(POINTER_PASTE, t);

  return (
    <>
      <Win title="claude.ai" box={{ left: "3%", top: "8%", width: "58%", height: "78%" }} style={{ zIndex: front ? 1 : 2 }}>
        <div className="demo-chat">
          <p className="demo-chat-brand">
            <Spark /> Claude
          </p>
          <p className="demo-chat-ask">Write about an old barrel nobody moved</p>
          <p className="demo-chat-reply">
            <span className="demo-selected">{REPLY.slice(0, selected)}</span>
            {REPLY.slice(selected)}
          </p>
        </div>
      </Win>
      <Win title="critiq" box={{ left: "39%", top: "14%", width: "58%", height: "78%" }} style={{ zIndex: front ? 2 : 1 }}>
        <Top status={pasted ? `Pasted · ${REPLY.length} characters` : "Saved"} warn={pasted}>
          <span className="demo-timer" data-state="running">
            {clock(151 - Math.floor(t / 1000))}
          </span>
        </Top>
        <div className="demo-doc">
          <p className="demo-text demo-text-lg">
            We found it behind the farm.{" "}
            {pasted ? (
              <span className="demo-pasted" style={{ filter: `brightness(${1 + 0.12 * (1 - seg(t, 5800, 6400))})` }}>
                {REPLY}
              </span>
            ) : null}
            {tail}
            <Caret t={t} />
          </p>
        </div>
      </Win>
      <Click t={t} at={4600} x={70} y={19} />
      <Click t={t} at={5400} x={62} y={62} />
      <Keys t={t} from={3500} to={4400} x={pointer.x + 2} y={pointer.y + 5}>
        ⌘C
      </Keys>
      <Keys t={t} from={5550} to={6400} x={pointer.x + 2} y={pointer.y + 5}>
        ⌘V
      </Keys>
      <Pointer {...pointer} />
    </>
  );
}

// ---- 04: leaving is noticed ------------------------------------------------------------------------

const POINTER_LEAVE: Point[] = [
  { at: 0, x: 58, y: 72 },
  { at: 1700, x: 58, y: 72 },
  { at: 2500, x: 36, y: 19.5 },
  { at: 3700, x: 52, y: 58 },
  { at: 5500, x: 21, y: 19.5 },
  { at: 6300, x: 46, y: 70 },
  { at: 8500, x: 46, y: 70 },
];

function LeaveScene({ t }: SceneProps) {
  const away = t >= 2500 && t < 5600;
  const back = t >= 5600;
  const pointer = along(POINTER_LEAVE, t);
  const note = ease(seg(t, 5600, 5900));
  // The pupil leans toward the pointer.
  const look = { x: ((pointer.x - 50) / 50) * 2.2, y: ((pointer.y - 8) / 92) * 1.6 };

  return (
    <>
      <div className="demo-eye" data-away={away || undefined}>
        <svg viewBox="0 0 24 14" aria-hidden>
          <path
            d="M1 7c3-4.5 7-6 11-6s8 1.500 11 6c-3 4.500-7 6-11 6S4 11.500 1 7z"
            fill="#fff"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
          <circle cx={12 + look.x} cy={6.4 + look.y} r="3.1" fill="currentColor" />
        </svg>
        <span>{away ? `Away ${clock((t - 2500) / 1000)}` : back ? "Back · 1 leave recorded" : "On the page"}</span>
      </div>
      <Win
        tabs={[
          { label: "critiq", active: !away },
          { label: "Search", active: away },
        ]}
        box={{ left: "5%", top: "14%", width: "90%", height: "82%" }}
      >
        {away ? (
          <div className="demo-search">
            <span className="demo-search-box">abandoned field with spare parts</span>
            <i style={{ width: "62%" }} />
            <i style={{ width: "80%" }} />
            <i style={{ width: "48%" }} />
            <i style={{ width: "70%" }} />
          </div>
        ) : (
          <>
            <Top status="Saved">
              <span className="demo-timer" data-state="running">
                {clock(164 - Math.floor(t / 1000))}
              </span>
            </Top>
            {back ? (
              <p className="demo-note" style={{ opacity: note, transform: `translateY(${(1 - note) * -0.5}em)` }}>
                Left the page once · away 3 seconds
              </p>
            ) : null}
            <div className="demo-doc">
              <p className="demo-text demo-text-lg">
                {typed("Somebody left this here on purpose.", t, 500)}
                <Caret t={t} />
              </p>
            </div>
          </>
        )}
      </Win>
      <Click t={t} at={2500} x={36} y={19.5} />
      <Click t={t} at={5600} x={21} y={19.5} />
      <Pointer {...pointer} />
    </>
  );
}

// ---- 05: the score adds up ---------------------------------------------------------------------------

const PARTS = [
  { name: "Flow", got: 17, of: 20 },
  { name: "Revision", got: 11, of: 15 },
  { name: "Finish", got: 15, of: 15 },
  { name: "Vocabulary", got: 9, of: 15 },
  { name: "The photo", got: 10, of: 15 },
  { name: "Originality", got: 16, of: 20 },
];

function ScoreScene({ t }: SceneProps) {
  const filled = PARTS.map((_, i) => outCubic(seg(t, 700 + i * 650, 1350 + i * 650)));
  const total = Math.round(PARTS.reduce((sum, part, i) => sum + part.got * filled[i], 0));
  const done = ease(seg(t, 5000, 5400));

  return (
    <Win title="critiq" box={{ left: "10%", top: "4%", width: "80%", height: "92%" }}>
      <div className="demo-score">
        <div className="demo-score-total">
          <span className="demo-label">Score</span>
          <b>
            {total}
            <small> / 100</small>
          </b>
        </div>
        <ul>
          {PARTS.map((part, i) => (
            <li key={part.name}>
              <span>{part.name}</span>
              <span className="demo-meter">
                <i style={{ width: `${(part.got / part.of) * filled[i] * 100}%` }} />
              </span>
              <span className="demo-meter-n">
                {Math.round(part.got * filled[i])} / {part.of}
              </span>
            </li>
          ))}
        </ul>
        <p className="demo-score-note" style={{ opacity: done, transform: `translateY(${(1 - done) * 0.5}em)` }}>
          <b>Nothing graded by AI.</b> Counted from your text and the record.
        </p>
      </div>
    </Win>
  );
}

// ---- 06: the results, screen by screen ---------------------------------------------------------------------

const SCREEN_MS = 2100;
const SCREENS = 5;

function WrappedScene({ t, thumbs }: SceneProps) {
  const at = Math.max(0, t - 500);
  const index = Math.min(SCREENS - 1, Math.floor(at / SCREEN_MS));
  const local = at - index * SCREEN_MS;
  const last = index === SCREENS - 1;
  const enter = ease(seg(local, 0, 380));
  const leave = last ? 0 : seg(local, SCREEN_MS - 220, SCREEN_MS);
  const count = (to: number) => Math.round(to * outCubic(seg(local, 150, 1100)));
  const second = ease(seg(local, 450, 800));

  const screens: ReactNode[] = [
    <>
      <img className="demo-wrap-photo" src={thumbs[thumbs.length - 1]} alt="" />
      <span className="demo-label">You wrote</span>
      <b className="demo-head">“Nobody had moved the barrel”</b>
    </>,
    <>
      <b className="demo-big">{count(112)}</b>
      <span className="demo-line" style={{ opacity: second }}>
        words, in 2:41 of your 3:00
      </span>
    </>,
    <>
      <b className="demo-big">{count(100)}%</b>
      <span className="demo-line" style={{ opacity: second }}>
        typed by hand. Every character.
      </span>
    </>,
    <>
      <span className="demo-label">Your rarest word</span>
      <b className="demo-big demo-big-word">ember</b>
    </>,
    <>
      <span className="demo-label">Your score</span>
      <b className="demo-big">
        {count(78)}
        <small> / 100</small>
      </b>
    </>,
  ];

  return (
    <Win title="critiq" box={{ left: "10%", top: "4%", width: "80%", height: "92%" }}>
      <div className="demo-wrap">
        <div className="demo-wrap-dots">
          {Array.from({ length: SCREENS }, (_, i) => (
            <span key={i}>
              <i style={{ width: `${i < index ? 100 : i === index ? Math.min(100, (local / SCREEN_MS) * 100) : 0}%` }} />
            </span>
          ))}
        </div>
        <div className="demo-wrap-screen" style={{ opacity: enter * (1 - leave), transform: `translateX(${(1 - enter) * 2.5 - leave * 2.5}em)` }}>
          {screens[index]}
        </div>
      </div>
    </Win>
  );
}

// ---- The archive: the same pieces as a grid, a mind map and a list --------------------------------

/** One made-up piece per photo, newest first. The photos are the first twelve in the game, in order. */
const PIECES = [
  { title: "Before the mist lifts", meta: "Sat 12 Dec · 118 words" },
  { title: "Low tide", meta: "Fri 11 Dec · 96 words" },
  { title: "Driftwood", meta: "Thu 10 Dec · 104 words" },
  { title: "The long way round", meta: "Wed 9 Dec · 131 words" },
  { title: "Her red shoes", meta: "Tue 8 Dec · 87 words" },
  { title: "First blossom", meta: "Mon 7 Dec · 92 words" },
  { title: "He watched the waves", meta: "Sun 6 Dec · 110 words" },
  { title: "The empty bench", meta: "Sat 5 Dec · 99 words" },
  { title: "Nobody moved the barrel", meta: "Fri 4 Dec · 112 words" },
  { title: "Taken apart", meta: "Thu 3 Dec · 125 words" },
  { title: "Side B", meta: "Wed 2 Dec · 78 words" },
  { title: "The cat knows", meta: "Tue 1 Dec · 101 words" },
];

const ARCHIVE_TABS = [
  { label: "Grid", x: 27 },
  { label: "Mind map", x: 43 },
  { label: "List", x: 58 },
  { label: "Ranking", x: 72 },
];
const TAB_Y = 8.5;
/** When the pointer presses "Mind map", then "List", then "Ranking". */
const TO_MAP = 3900;
const TO_LIST = 8400;
const TO_RANK = 12900;
const MORPH_MS = 850;

/**
 * Where each photo sits in each view: its centre and width, in % of the
 * window's body (which is 1.8 times as wide as it is tall, so a 3:2 photo
 * `w` wide is 1.2 x `w` tall, and a circle is 1.8 times taller in % than wide).
 */
type Spot = { x: number; y: number; w: number };
const GRID: Spot[] = PIECES.map((_, i) => ({ x: 17.75 + (i % 4) * 21.5, y: 30 + Math.floor(i / 4) * 26.4, w: 19.5 }));
const MAP_CENTRE = { x: 50, y: 57 };
const ring = (i: number, n: number, radius: number, turn: number) => {
  const a = turn + (i / n) * Math.PI * 2;
  return { x: MAP_CENTRE.x + Math.cos(a) * radius, y: MAP_CENTRE.y + Math.sin(a) * radius * 1.8 };
};
/** The newest piece in the middle, five round it, six round those: a tight circle, not a sprawl. */
const MAP: Spot[] = PIECES.map((_, i) =>
  i === 0 ? { ...MAP_CENTRE, w: 11 } : i <= 5 ? { ...ring(i - 1, 5, 11.6, -Math.PI / 2), w: 8.5 } : { ...ring(i - 6, 6, 21, 0), w: 8.5 },
);
/** Which pieces are joined: the middle to the inner ring, the inner ring to itself here and there, and each outer one inward. */
const LINKS: [number, number][] = [
  [0, 1], [0, 2], [0, 3], [0, 4], [0, 5],
  [1, 2], [3, 4], [5, 1],
  [6, 2], [7, 3], [8, 3], [9, 4], [10, 5], [11, 1], [11, 6], [8, 9],
]; // prettier-ignore
/** The list: how many rows fit, where they sit, and how wide a row's photo is. */
const LIST_ROW = { first: 24, step: 13.5, shown: 6, photo: 6.5, fallbackX: 43 };

/**
 * The ranking: how everyone's average score is spread, as the heights of
 * bars from 0 to 100. Roughly a bell, with a longer tail to the left and
 * some unevenness, as real scores would have.
 */
const RANK = { mine: 81.45, bins: 32, peak: 59 };
const SPREAD = Array.from({ length: RANK.bins }, (_, i) => {
  const score = ((i + 0.5) / RANK.bins) * 100;
  const width = score < RANK.peak ? 17 : 13;
  const bell = Math.exp(-((score - RANK.peak) ** 2) / (2 * width * width));
  return bell * (1 + 0.16 * Math.sin(i * 12.9898) * Math.cos(i * 4.1)) + 0.012;
});
const SPREAD_MAX = Math.max(...SPREAD);
/** The share of writers with a lower average than `RANK.mine`, from those same bars. */
const AHEAD_OF = Math.round(
  (SPREAD.reduce((sum, h, i) => sum + h * clamp01((RANK.mine - (i / RANK.bins) * 100) / (100 / RANK.bins)), 0) / SPREAD.reduce((sum, h) => sum + h, 0)) * 100,
);
/** The chart's place in the window's body, in %, so the pointer can find the writer's own line. */
const CHART = { left: 40, width: 55, top: 26, height: 56 };
const MINE_X = CHART.left + (RANK.mine / 100) * CHART.width;

const POINTER_ARCHIVE: Point[] = [
  { at: 0, x: 60, y: 74 },
  { at: 800, x: GRID[1].x, y: GRID[1].y },
  { at: 1500, x: GRID[2].x + 2, y: GRID[2].y + 3 },
  { at: 2300, x: GRID[7].x - 2, y: GRID[7].y },
  { at: 3100, x: GRID[9].x, y: GRID[9].y + 2 },
  { at: TO_MAP, x: ARCHIVE_TABS[1].x, y: TAB_Y },
  { at: 4500, x: ARCHIVE_TABS[1].x, y: TAB_Y },
  { at: 5500, x: MAP[8].x + 1, y: MAP[8].y + 2 },
  { at: 6400, x: MAP[8].x + 1, y: MAP[8].y + 2 },
  { at: 7200, x: MAP[0].x + 1, y: MAP[0].y + 2 },
  { at: 7700, x: MAP[0].x + 1, y: MAP[0].y + 2 },
  { at: TO_LIST, x: ARCHIVE_TABS[2].x, y: TAB_Y },
  { at: 9000, x: ARCHIVE_TABS[2].x, y: TAB_Y },
  { at: 9900, x: 24, y: LIST_ROW.first + LIST_ROW.step + 1 },
  { at: 10800, x: 26, y: LIST_ROW.first + LIST_ROW.step * 2 + 1 },
  { at: 11700, x: 23, y: LIST_ROW.first + LIST_ROW.step * 3 + 1 },
  { at: 12100, x: 23, y: LIST_ROW.first + LIST_ROW.step * 3 + 1 },
  { at: TO_RANK, x: ARCHIVE_TABS[3].x, y: TAB_Y },
  { at: 13500, x: ARCHIVE_TABS[3].x, y: TAB_Y },
  { at: 15200, x: MINE_X + 1.5, y: CHART.top + CHART.height * 0.55 },
  { at: 18200, x: MINE_X + 1.5, y: CHART.top + CHART.height * 0.55 },
];

const mix = (a: number, b: number, p: number) => a + (b - a) * p;

/** A percentage for a style, rounded so the server and the browser write the same thing. */
const pct = (n: number) => `${Math.round(n * 100) / 100}%`;

function ArchiveScene({ t, thumbs }: SceneProps) {
  const view = t < TO_MAP ? 0 : t < TO_LIST ? 1 : t < TO_RANK ? 2 : 3;
  const pointer = along(POINTER_ARCHIVE, t);
  // How much of the mind map, the list and the ranking is showing (0 to 1).
  const mapIn = ease(seg(t, TO_MAP + 300, TO_MAP + MORPH_MS + 200)) * (1 - seg(t, TO_LIST, TO_LIST + 250));
  const rankIn = ease(seg(t, TO_RANK + 250, TO_RANK + 800));
  const piecesOut = seg(t, TO_RANK, TO_RANK + 300);
  const listIn = ease(seg(t, TO_LIST + 500, TO_LIST + MORPH_MS + 300)) * (1 - piecesOut);

  // In the list each photo follows straight on from its title, so where it
  // goes depends on how wide the title is: read that off the rows themselves.
  const arch = useRef<HTMLDivElement>(null);
  const [slots, setSlots] = useState<number[]>([]);
  useEffect(() => {
    const el = arch.current;
    if (!el) return;
    const measure = new ResizeObserver(() => {
      const box = el.getBoundingClientRect();
      if (!box.width) return;
      setSlots(
        Array.from(el.querySelectorAll<HTMLElement>(".demo-arch-slot"), (slot) => {
          const s = slot.getBoundingClientRect();
          return ((s.left + s.width / 2 - box.left) / box.width) * 100;
        }),
      );
    });
    measure.observe(el);
    return () => measure.disconnect();
  }, []);
  const listSpot = (i: number): Spot => ({ x: slots[i] ?? LIST_ROW.fallbackX, y: LIST_ROW.first + i * LIST_ROW.step, w: LIST_ROW.photo });

  const spots = PIECES.map((_, i) => {
    // Each photo sets off a moment after the one before it.
    const toMap = ease(seg(t, TO_MAP + i * 25, TO_MAP + i * 25 + MORPH_MS));
    const toList = ease(seg(t, TO_LIST + i * 25, TO_LIST + i * 25 + MORPH_MS));
    // In the mind map the pieces drift a little, like a web settling.
    const drift = view === 1 ? toMap * (1 - toList) : 0;
    const from = toList > 0 ? MAP[i] : GRID[i];
    const to = toList > 0 ? listSpot(i) : MAP[i];
    const p = toList > 0 ? toList : toMap;
    return {
      x: mix(from.x, to.x, p) + Math.sin(t / 900 + i * 1.7) * 0.45 * drift,
      y: mix(from.y, to.y, p) + Math.cos(t / 1100 + i * 2.3) * 0.8 * drift,
      w: mix(from.w, to.w, p),
    };
  });

  // What the pointer is over: a photo in the grid or the mind map, a row in the list.
  const settled = view === 0 || (view === 1 && t > TO_MAP + MORPH_MS + 300) || (view === 2 && t > TO_LIST + MORPH_MS + 300);
  const overPhoto = settled && view < 2 ? spots.findIndex((s) => Math.abs(pointer.x - s.x) < s.w / 2 && Math.abs(pointer.y - s.y) < (s.w * 1.2) / 2) : -1;
  const row = Math.round((pointer.y - LIST_ROW.first) / LIST_ROW.step);
  const overRow = settled && view === 2 && pointer.y > LIST_ROW.first - LIST_ROW.step / 2 && row < LIST_ROW.shown ? row : -1;

  return (
    <Win title="critiq / your archive" box={{ left: "5%", top: "6%", width: "90%", height: "88%" }}>
      <div className="demo-arch" ref={arch}>
        {ARCHIVE_TABS.map((tab, i) => (
          <span key={tab.label} className="demo-arch-tab" data-active={i === view || undefined} style={{ left: pct(tab.x), top: pct(TAB_Y) }}>
            {tab.label}
          </span>
        ))}

        {/* The mind map's threads. The ones on the pointer's piece turn blue. */}
        <svg className="demo-arch-links" viewBox="0 0 100 100" preserveAspectRatio="none" style={{ opacity: mapIn }}>
          {LINKS.map(([a, b]) => (
            <line
              key={`${a}-${b}`}
              x1={spots[a].x}
              y1={spots[a].y}
              x2={spots[b].x}
              y2={spots[b].y}
              data-lit={overPhoto === a || overPhoto === b || undefined}
              vectorEffect="non-scaling-stroke"
            />
          ))}
        </svg>

        {/* The list's rows: the title, a gap the photo flies into, then the day and the words. The one pointed at lifts onto white, as on the page. */}
        {PIECES.slice(0, LIST_ROW.shown).map((piece, i) => (
          <div
            key={piece.title}
            className="demo-arch-row"
            data-over={overRow === i || undefined}
            style={{ top: pct(LIST_ROW.first + i * LIST_ROW.step), opacity: listIn }}
          >
            <b>{piece.title}</b>
            <i className="demo-arch-slot" />
            <span>{piece.meta} · 100% typed</span>
          </div>
        ))}

        {spots.map((s, i) => (
          <img
            key={i}
            className="demo-arch-photo"
            data-over={overPhoto === i || overRow === i || undefined}
            data-row={overRow === i || undefined}
            src={thumbs[i % thumbs.length]}
            alt=""
            style={{ left: pct(s.x), top: pct(s.y), width: pct(s.w), opacity: 1 - piecesOut }}
          />
        ))}

        {/* The ranking: your average over your last ten pieces, and where that puts you among everyone's. */}
        <div className="demo-rank" style={{ opacity: rankIn }}>
          <div className="demo-rank-mine" style={{ transform: `translateY(${(1 - rankIn) * 0.8}em)` }}>
            <p className="demo-rank-label">Your average · last 10 pieces</p>
            <p className="demo-rank-score">
              <b>{(RANK.mine * outCubic(seg(t, TO_RANK + 400, TO_RANK + 1900))).toFixed(2)}</b>
              <span> / 100</span>
            </p>
            <p className="demo-rank-place" style={{ opacity: seg(t, TO_RANK + 1900, TO_RANK + 2300) }}>
              Ahead of {AHEAD_OF}% of writers worldwide
            </p>
          </div>
          <div className="demo-rank-chart" style={{ left: pct(CHART.left), width: pct(CHART.width), top: pct(CHART.top), height: pct(CHART.height) }}>
            {SPREAD.map((h, i) => (
              <i key={i} style={{ height: pct((h / SPREAD_MAX) * 100 * outCubic(seg(t, TO_RANK + 450 + i * 28, TO_RANK + 1050 + i * 28))) }} />
            ))}
            <span className="demo-rank-you" style={{ left: pct(RANK.mine), opacity: seg(t, TO_RANK + 1700, TO_RANK + 2100) }}>
              <em>You</em>
            </span>
            <div className="demo-rank-axis">
              <span>0</span>
              <span>50</span>
              <span>100</span>
            </div>
          </div>
        </div>

        <Click t={t} at={TO_MAP} x={ARCHIVE_TABS[1].x} y={TAB_Y} />
        <Click t={t} at={TO_LIST} x={ARCHIVE_TABS[2].x} y={TAB_Y} />
        <Click t={t} at={TO_RANK} x={ARCHIVE_TABS[3].x} y={TAB_Y} />
        <Pointer {...pointer} />
      </div>
    </Win>
  );
}

// ---- The player ---------------------------------------------------------------------------------------------

/** Each scene: how long one loop lasts, the frame shown when motion is reduced, and what it shows, in words. */
const SCENES: Record<DemoScene, { ms: number; still: number; label: string; draw: (props: SceneProps) => ReactNode }> = {
  photo: {
    ms: 13200,
    still: 12300,
    label: "A reel of photos spins and lands on today’s photo. The view closes in on the clock, reading 3:00, then typing begins and the clock counts down.",
    draw: PhotoScene,
  },
  record: {
    ms: 11000,
    still: 9500,
    label: "A sentence is typed, a typo deleted and retyped. Beside it, each action is added to the record with its time, and locked.",
    draw: RecordScene,
  },
  paste: {
    ms: 11500,
    still: 9500,
    label: "Text is copied from a chat with an AI and pasted into critiq, where it lands highlighted in orange. Words typed after it are not highlighted.",
    draw: PasteScene,
  },
  leave: {
    ms: 8500,
    still: 7300,
    label: "An eye follows the pointer as the writer switches to another tab. It counts the seconds away, and on return the page notes the leave.",
    draw: LeaveScene,
  },
  score: {
    ms: 9500,
    still: 8500,
    label: "The six parts of the score fill in one after another, and the total climbs to 78 out of 100.",
    draw: ScoreScene,
  },
  wrapped: {
    ms: 12300,
    still: 10500,
    label: "The results play one screen at a time: the opening line, 112 words, 100% typed by hand, the rarest word, and the score.",
    draw: WrappedScene,
  },
  archive: {
    ms: 18200,
    still: 16500,
    label:
      "An archive of twelve pieces, viewed four ways. As a grid of photos, with the pointer passing over them; as a mind map, the photos joined by threads in a tight circle; as a list, each row a title, its photo, the day and the word count; and as a ranking: an average score of 81.45 out of 100 over the last ten pieces, marked on a curve of every writer’s average.",
    draw: ArchiveScene,
  },
};

export function Demo({ scene, thumbs }: { scene: DemoScene; thumbs: string[] }) {
  const { ms, still, label, draw: Scene } = SCENES[scene];
  const ref = useRef<HTMLDivElement>(null);
  const [t, setT] = useState(still);

  // Runs only while on screen, from the start of its loop each time it comes into view.
  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    let began = 0;
    const tick = (now: number) => {
      if (!began) began = now;
      setT((now - began) % ms);
      frame = requestAnimationFrame(tick);
    };
    const watch = new IntersectionObserver(([entry]) => {
      cancelAnimationFrame(frame);
      frame = 0;
      began = 0;
      if (entry.isIntersecting) frame = requestAnimationFrame(tick);
    });
    watch.observe(el);
    return () => {
      watch.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [ms]);

  // Each loop fades in and out, so the jump back to the start is never seen.
  const opacity = Math.min(seg(t, 0, 400), 1 - seg(t, ms - 450, ms));
  return (
    <div ref={ref} className="demo" role="img" aria-label={label}>
      <div className="demo-stage" style={{ opacity }} aria-hidden>
        <Scene t={t} thumbs={thumbs} />
      </div>
    </div>
  );
}
