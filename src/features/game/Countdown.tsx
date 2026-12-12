"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

function clock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const two = (n: number) => String(n).padStart(2, "0");
  return `${two(Math.floor(total / 3600))}:${two(Math.floor((total % 3600) / 60))}:${two(total % 60)}`;
}

/**
 * Time left until the next photo, ticking once a second. The server says how
 * long is left when the page is made (`initialMs`); from then on the clock
 * runs against this device's own timer, so a wrong system clock cannot throw
 * it off. When it reaches zero the page asks the server for the new day.
 */
export function Countdown({ initialMs, className = "" }: { initialMs: number; className?: string }) {
  const router = useRouter();
  const [left, setLeft] = useState(initialMs);

  useEffect(() => {
    const start = performance.now();
    let done = false;
    const tick = () => {
      const next = initialMs - (performance.now() - start);
      setLeft(next);
      if (next <= 0 && !done) {
        done = true;
        router.refresh();
      }
    };
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [initialMs, router]);

  return (
    <time className={`tabular-nums ${className}`} dateTime={`PT${Math.max(0, Math.ceil(left / 1000))}S`}>
      {clock(left)}
    </time>
  );
}
