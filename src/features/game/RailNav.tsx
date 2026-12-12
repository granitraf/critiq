"use client";

import { useEffect, useState } from "react";

export type RailItem = { id: string; label: string };

/**
 * The small list of sections at the top left. The section being read is the
 * one in blue. `row` lays it out in a line, for narrow screens.
 */
export function RailNav({ items, row = false, className = "" }: { items: RailItem[]; row?: boolean; className?: string }) {
  const [current, setCurrent] = useState(items[0]?.id);

  useEffect(() => {
    const sections = items.map((item) => document.getElementById(item.id)).filter((el): el is HTMLElement => el !== null);
    if (sections.length === 0) return;
    let frame = 0;
    // The current section is the last one whose top has passed a line a third of the way down the window.
    const update = () => {
      const line = window.innerHeight * 0.35;
      let found = sections[0].id;
      for (const section of sections) {
        if (section.getBoundingClientRect().top <= line) found = section.id;
      }
      // At the very bottom the last section may be too short to reach the line.
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) found = sections[sections.length - 1].id;
      setCurrent(found);
    };
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(update);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [items]);

  return (
    <nav aria-label="On this page" className={className}>
      <ul className={`rail-nav ${row ? "rail-nav-row" : ""}`}>
        {items.map((item) => (
          <li key={item.id}>
            <a href={`#${item.id}`} aria-current={current === item.id ? "true" : undefined}>
              {item.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
