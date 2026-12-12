"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Time left, in milliseconds, re-read a few times a second.
 * `deadline` is on the page's own steady clock (performance.now()), or null
 * before the first keystroke, when the full time is still there.
 */
function useTimeLeft(deadline: number | null, fullMs: number): number {
  const [left, setLeft] = useState(fullMs);
  useEffect(() => {
    if (deadline === null) return;
    const tick = () => setLeft(Math.max(0, deadline - performance.now()));
    const timer = setInterval(tick, 200);
    return () => clearInterval(timer);
  }, [deadline]);
  return deadline === null ? fullMs : Math.min(left, fullMs);
}

const clock = (ms: number) => {
  const total = Math.ceil(ms / 1000);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
};

type TimerProps = {
  deadline: number | null;
  /** What to show until the first tick: the full time, or what the server says is left. */
  fullMs: number;
  /** In the last stretch the clock turns over: white on black. It does not flash. */
  lastStretchMs: number;
};

type FaceState = "waiting" | "running" | "last";

/**
 * The clock as it looks: big digits in a box in the corner of the
 * editor bar. Before the first keystroke it shows the full time in grey, so
 * it is plainly not running yet.
 */
export function TimerFace({ ms, state }: { ms: number; state: FaceState }) {
  return (
    <time
      className="timer-clock"
      data-state={state}
      dateTime={`PT${Math.ceil(ms / 1000)}S`}
      role="timer"
      aria-label={state === "waiting" ? `${clock(ms)}. The clock starts when you start typing` : `${clock(ms)} left`}
      title={state === "waiting" ? "The clock starts when you start typing" : "Time left"}
    >
      <span className="timer-digits">{clock(ms)}</span>
    </time>
  );
}

/** The clock, counting down. Calls `onZero` once, when the time runs out. */
export function TimerClock({ deadline, fullMs, lastStretchMs, onZero }: TimerProps & { onZero: () => void }) {
  const left = useTimeLeft(deadline, fullMs);
  const fired = useRef(false);
  const onZeroRef = useRef(onZero);
  useEffect(() => {
    onZeroRef.current = onZero;
  });
  useEffect(() => {
    if (deadline !== null && left <= 0 && !fired.current) {
      fired.current = true;
      onZeroRef.current();
    }
  }, [deadline, left]);

  const last = deadline !== null && left <= lastStretchMs;
  return <TimerFace ms={left} state={deadline === null ? "waiting" : last ? "last" : "running"} />;
}

/** The thin line under the header that fills as the time goes. */
export function TimerLine({ deadline, fullMs, durationMs, lastStretchMs }: TimerProps & { durationMs: number }) {
  const left = useTimeLeft(deadline, fullMs);
  const gone = deadline === null ? 0 : Math.max(0, Math.min(1, 1 - left / durationMs));
  const last = deadline !== null && left <= lastStretchMs;
  return (
    <div className="timer-line" data-state={last ? "last" : "running"} aria-hidden>
      <span style={{ width: `${gone * 100}%` }} />
    </div>
  );
}
