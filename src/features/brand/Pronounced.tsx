"use client";

import { useEffect, useState } from "react";

const TEXT = "pronounced /crit-ik/";
/** Before the first letter, so the page has settled. */
const START_MS = 550;

/** A typist's rhythm: about 60ms a key, a little uneven, with a beat after a space or a slash. */
function delayAfter(i: number) {
  const ch = TEXT[i];
  const wobble = ((i * 37) % 11) * 4; // the same unevenness every time
  return 48 + wobble + (ch === " " ? 90 : ch === "/" ? 60 : 0);
}

/**
 * Under the logo, in small grey: how to say it, typed out once each time the
 * page loads, with a caret that blinks a few times and goes. Screen readers
 * get the whole line at once; anyone with "reduce motion" on sees it already
 * typed.
 */
export function Pronounced() {
  const [shown, setShown] = useState(0);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const type = (i: number) => {
      setShown(i);
      if (i < TEXT.length) timer = setTimeout(() => type(i + 1), delayAfter(i));
    };
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) timer = setTimeout(() => setShown(TEXT.length), 0);
    else timer = setTimeout(() => type(1), START_MS);
    return () => clearTimeout(timer);
  }, []);

  const done = shown === TEXT.length;
  return (
    <p className="pronounce">
      <span className="sr-only">{TEXT}</span>
      <span aria-hidden>
        {TEXT.slice(0, shown)}
        <span className={done ? "pronounce-caret pronounce-caret-done" : "pronounce-caret"} />
      </span>
    </p>
  );
}
