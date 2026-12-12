"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Heading } from "@/features/brand/Type";
import type { GamePhoto } from "./daily";
import { createReelSound } from "./reel-sound";

/** How long the reel spins before it lands, and how far past it swings before settling back. */
const SPIN_MS = 3400;
const OVERSHOOT = 0.16;
const SETTLE_MS = 320;
/** How long today's photo is held in the window before the page comes in. */
const HOLD_MS = 900;
/** How long the reel takes to fade away (matches `.reel` in globals.css). */
const LEAVE_MS = 450;
/** How long to wait for today's photo to load before spinning anyway. */
const LOAD_WAIT_MS = 1200;

type State = "loading" | "spinning" | "landed" | "leaving";

/**
 * Opening today's piece: before the page appears, a slot-machine reel of
 * photos spins in a frame, clicking as each one passes, slows down, swings a
 * little past and settles on today's photo with a ding. Then it fades away and
 * the page comes in (`onDone`). A click or any key skips to the end.
 *
 * `reel` is the photos that spin past (small thumbnails); `photo` is today's.
 * Shown only when a piece is opened from "Start writing" and the clock has not
 * started (EditorScreen.tsx), and never with "reduce motion" on.
 */
export function PhotoReel({ reel, photo, date, onDone }: { reel: string[]; photo: GamePhoto; date: string; onDone: () => void }) {
  const [state, setState] = useState<State>("loading");
  const strip = useRef<HTMLDivElement>(null);
  const stateRef = useRef<State>("loading");
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const frame = useRef(0);
  const sound = useRef<ReturnType<typeof createReelSound> | null>(null);
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  }, [onDone]);

  // Top to bottom: one more photo above today's (seen as it swings past), today's, then the reel.
  // The strip moves down, so the reel's photos pass the window from the bottom of the list up.
  const items = [reel[reel.length - 1] ?? photo.src, photo.src, ...reel];
  const last = items.length - 1;

  /** Show the strip `travelled` photos along, blurred by how fast it is going. */
  const place = useCallback(
    (travelled: number, speed = 0) => {
      const el = strip.current;
      if (!el) return;
      el.style.transform = `translateY(${-(last - travelled) * 100}%)`;
      el.style.filter = speed > 0.02 ? `blur(${Math.min(5, speed * 9).toFixed(2)}px)` : "none";
    },
    [last],
  );

  const go = useCallback((next: State) => {
    stateRef.current = next;
    setState(next);
  }, []);
  const later = (fn: () => void, ms: number) => timers.current.push(setTimeout(fn, ms));

  const leave = useCallback(() => {
    if (stateRef.current === "leaving") return;
    go("leaving");
    sound.current?.close();
    timers.current.push(setTimeout(() => done.current(), LEAVE_MS));
  }, [go]);

  const land = useCallback(() => {
    cancelAnimationFrame(frame.current);
    place(last - 1);
    go("landed");
    sound.current?.ding();
    timers.current.push(setTimeout(leave, HOLD_MS));
  }, [go, last, leave, place]);

  const spin = useCallback(() => {
    if (stateRef.current !== "loading") return;
    go("spinning");
    const distance = last - 1; // from the bottom of the strip up to today's photo
    const start = performance.now();
    let lastIndex = 0;
    let prev = 0;
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / SPIN_MS);
      if (t < 1) {
        // Fast at first, slowing steadily, running slightly past today's photo.
        const travelled = (distance + OVERSHOOT) * (1 - Math.pow(1 - t, 3));
        if (Math.floor(travelled) !== lastIndex && Math.floor(travelled) <= distance) {
          lastIndex = Math.floor(travelled);
          sound.current?.tick();
        }
        place(travelled, travelled - prev);
        prev = travelled;
        frame.current = requestAnimationFrame(step);
        return;
      }
      // Then it eases back onto today's photo.
      const back = Math.min(1, (now - start - SPIN_MS) / SETTLE_MS);
      place(distance + OVERSHOOT * (1 - (0.5 - 0.5 * Math.cos(back * Math.PI))));
      if (back < 1) frame.current = requestAnimationFrame(step);
      else land();
    };
    frame.current = requestAnimationFrame(step);
  }, [go, land, last, place]);

  // Begin once today's photo is ready (or after a short wait), so it never lands on an empty frame.
  useEffect(() => {
    sound.current = createReelSound();
    place(0);
    const image = new Image();
    image.onload = image.onerror = () => spin();
    image.src = photo.src;
    later(spin, LOAD_WAIT_MS);
    const pending = timers.current;
    return () => {
      cancelAnimationFrame(frame.current);
      pending.forEach(clearTimeout);
      sound.current?.close();
    };
    // Runs once, when the reel opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A click or any key skips ahead: to the landing if still spinning, then straight to the page.
  const skip = useCallback(() => {
    if (stateRef.current === "spinning" || stateRef.current === "loading") land();
    else if (stateRef.current === "landed") {
      timers.current.forEach(clearTimeout);
      leave();
    }
  }, [land, leave]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      skip();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [skip]);

  const landed = state === "landed" || state === "leaving";
  return (
    <div className="reel" data-state={state} onClick={skip} role="status" aria-live="polite">
      <p className="label">{landed ? `Photo of ${date}` : "Picking today’s photo"}</p>
      <Heading as="p" size="lg" className="mt-1">
        {landed ? "Today’s photo" : "Spinning…"}
      </Heading>
      <div className="reel-window">
        <div className="reel-viewport">
          <div className="reel-strip" ref={strip}>
            {items.map((src, i) => (
              // eslint-disable-next-line @next/next/no-img-element -- small thumbnails flicked past at speed; no need for next/image here
              <img key={i} src={src} alt={i === 1 ? "Today’s photograph" : ""} draggable={false} decoding="async" />
            ))}
          </div>
        </div>
      </div>
      <p className="fine mt-4">{landed ? "The clock starts when you start typing." : "Click or press any key to skip"}</p>
    </div>
  );
}
