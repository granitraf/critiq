"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { BrainScene } from "./brain-scene";

/**
 * The brain on the home page as a 3D model, turning slowly, with one region
 * (`region`, an index into REGIONS) glowing inside it (brain-scene.ts); a new
 * region fades in as the old one fades out. three.js is only fetched once
 * the brain is about to scroll into view, and the drawing stops while it is
 * off screen. With "reduce motion" on it holds still, seen from the left.
 * Where WebGL is not available, `fallback` (the flat drawing) is shown instead.
 */
export function Brain3D({ region, label, fallback, className = "" }: { region: number; label: string; fallback: ReactNode; className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene3d = useRef<BrainScene | null>(null);
  const shown = useRef(region);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    shown.current = region;
    scene3d.current?.show(region);
  }, [region]);

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    let scene: BrainScene | null = null;
    let visible = false;
    let cancelled = false;
    let loading = false;

    const load = async () => {
      loading = true;
      try {
        const { createBrainScene } = await import("./brain-scene");
        if (cancelled) return;
        scene = createBrainScene(el, { still: window.matchMedia("(prefers-reduced-motion: reduce)").matches });
        scene3d.current = scene;
        scene.show(shown.current);
        if (visible) scene.start();
      } catch {
        if (!cancelled) setFailed(true);
      }
    };

    const watch = new IntersectionObserver(
      ([entry]) => {
        visible = entry.isIntersecting;
        if (visible && !loading) void load();
        if (visible) scene?.start();
        else scene?.stop();
      },
      { rootMargin: "300px 0px" },
    );
    watch.observe(el);
    const sized = new ResizeObserver(() => scene?.resize());
    sized.observe(el);

    return () => {
      cancelled = true;
      watch.disconnect();
      sized.disconnect();
      scene?.dispose();
      scene3d.current = null;
    };
  }, []);

  if (failed) return <>{fallback}</>;
  return (
    <div className={`brain-3d ${className}`} role="img" aria-label={label}>
      <canvas ref={canvas} />
    </div>
  );
}
