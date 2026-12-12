"use client";

import { useEffect, useRef, useState } from "react";
import { MARK } from "./mark-path";

/** When the head last had a thought in this tab (0: not yet), so moving between pages neither repeats one nor skips the next. */
let lastThought = 0;

/** A little room round the head, and room above it for the dashes. */
const ROOM = { side: 3, top: 40, bottom: 3 };
/** How long after the page first appears the thought strikes, how often another follows, how long the mouth takes over it, and how long all of it lasts. */
const WAIT_MS = 700;
const EVERY_MS = 60_000;
const MOUTH_MS = 900;
const THOUGHT_MS = 1600;

/** The outline as a path, `open` of the way (0 to 1) from shut to open. */
function outline(open: number): string {
  let d = "";
  for (let i = 0; i < MARK.closed.length; i += 2) {
    const x = MARK.closed[i] + (MARK.open[i] - MARK.closed[i]) * open;
    const y = MARK.closed[i + 1] + (MARK.open[i + 1] - MARK.closed[i + 1]) * open;
    d += `${i ? "L" : "M"}${x.toFixed(2)} ${y.toFixed(2)}`;
  }
  return `${d}Z`;
}
const REST = outline(0);

/** How open the mouth is, `t` of the way (0 to 1) through the thought: shut for a beat, quickly open, held, then gently shut. */
function gape(t: number): number {
  if (t <= 0.14 || t >= 1) return 0;
  if (t < 0.36) return 1 - (1 - (t - 0.14) / 0.22) ** 3;
  if (t <= 0.66) return 1;
  const back = (t - 0.66) / 0.34;
  return 1 - back * back * (3 - 2 * back);
}

/**
 * The mark: a head in profile, solid black, set small at the top right of
 * the logo's q like a power. It is there from the start, at rest. A moment
 * after it is first seen, and once a minute from then on, three dashes spring
 * up over its crown and it gives a little shake with its mouth dropping open,
 * as if a thought has just struck; then it settles as the head alone.
 *
 * The head is one shape (scripts/brand/make-mark.mjs draws it at rest and
 * with its mouth open, point for point), so the mouth opens by the shape
 * itself moving, the way a jaw does, and at rest there is no join to see.
 * The shake and the dashes are timed under .mark in globals.css.
 */
export function Mark({ className = "" }: { className?: string }) {
  const [thinking, setThinking] = useState(false);
  const head = useRef<SVGPathElement>(null);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    let timer: ReturnType<typeof setTimeout>;
    let settle: ReturnType<typeof setTimeout>;
    const think = () => {
      timer = setTimeout(think, EVERY_MS);
      // Not while the tab is out of sight: nobody would see it.
      if (document.hidden) return;
      lastThought = Date.now();
      setThinking(true);
      settle = setTimeout(() => setThinking(false), THOUGHT_MS);
      const began = performance.now();
      const step = (now: number) => {
        const t = Math.min(1, (now - began) / MOUTH_MS);
        head.current?.setAttribute("d", outline(gape(t)));
        if (t < 1) frame = requestAnimationFrame(step);
      };
      frame = requestAnimationFrame(step);
    };
    // The first one soon after the page appears; after that, one a minute, counted from the last wherever it was seen.
    timer = setTimeout(think, lastThought ? Math.max(WAIT_MS, lastThought + EVERY_MS - Date.now()) : WAIT_MS);
    return () => {
      clearTimeout(timer);
      clearTimeout(settle);
      cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <svg
      className={`mark ${className}`}
      data-think={thinking ? "true" : undefined}
      viewBox={`${-ROOM.side} ${-ROOM.top} ${MARK.w + ROOM.side * 2} ${MARK.h + ROOM.top + ROOM.bottom}`}
      fill="currentColor"
      aria-hidden
    >
      <g className="mark-shake">
        <path ref={head} d={REST} />
      </g>
      {MARK.dashes.map(([x1, y1, x2, y2], i) => (
        <line
          key={i}
          x1={x1}
          y1={y1}
          x2={x2}
          y2={y2}
          className="mark-dash"
          pathLength={1}
          stroke="currentColor"
          strokeWidth={MARK.dash}
          strokeLinecap="round"
          style={{ "--i": i } as React.CSSProperties}
        />
      ))}
    </svg>
  );
}
