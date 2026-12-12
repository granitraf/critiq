"use client";

import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { Brain } from "./Brand";
import { Brain3D } from "./Brain3D";
import { REGION_MS, REGIONS } from "./brain-regions";

/**
 * The "Why write" box: the turning brain, with five regions that work while
 * you write lighting up one after another, a new one every REGION_MS. The key
 * under the brain names all five in their colours, the lit one in ink; the
 * note under `intro` says where the lit one is and what it does, beside a bar
 * in the same colour. As the regions change, the old note fades away while
 * the new one rises into its place. Choosing a name in the key jumps to it,
 * and the cycle carries on from there.
 */
export function BrainRegions({ intro }: { intro: ReactNode }) {
  const [{ index, previous }, setShown] = useState({ index: 0, previous: -1 });
  const region = REGIONS[index];
  const choose = (next: number) => setShown((s) => (s.index === next ? s : { index: next, previous: s.index }));

  // Restarts whenever the region changes, so a chosen one also gets its full time.
  useEffect(() => {
    const timer = setTimeout(() => setShown((s) => ({ index: (s.index + 1) % REGIONS.length, previous: s.index })), REGION_MS);
    return () => clearTimeout(timer);
  }, [index]);

  return (
    <div className="box mt-7">
      <div className="brain-panel">
        <Brain3D
          region={index}
          className="mx-auto"
          label={`A brain, turning slowly, with the ${region.name.toLowerCase()} lit up inside it`}
          fallback={<Brain className="mx-auto" caudate={false} />}
        />
        <ul className="brain-key" aria-label="The regions, in the order they light up">
          {REGIONS.map((r, i) => (
            <li key={r.name}>
              <button type="button" aria-pressed={i === index} onClick={() => choose(i)} style={{ "--swatch": r.colour } as CSSProperties}>
                <span className="brain-key-swatch" aria-hidden />
                {r.short}
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div className="px-5 py-6 sm:px-7">
        {intro}
        {/* All five notes share one spot, so the box keeps the height of the longest as they change. */}
        <div className="brain-region-notes mt-4" style={{ "--region": region.colour } as CSSProperties}>
          {REGIONS.map((r, i) => (
            <p
              key={r.name}
              className="brain-region-note leading-[1.4] text-ink"
              data-state={i === index ? "shown" : i === previous ? "leaving" : undefined}
              aria-hidden={i !== index}
            >
              <strong className="font-bold">{r.name}.</strong> {r.where} {r.does}
            </p>
          ))}
        </div>
      </div>
    </div>
  );
}
