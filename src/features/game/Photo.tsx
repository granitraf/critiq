"use client";

import { useEffect, useRef, useState } from "react";
import { thumbSrc, type GamePhoto } from "./daily";

/**
 * How every photo is treated, so that two hundred pictures by two hundred
 * photographers look like one set. Nothing is baked into the files: the
 * picture is redrawn in the browser each time, so these can be changed freely.
 */
export const LOOK = {
  /** 0 keeps the photo's own colour, 1 is black and white. */
  desaturate: 0.22,
  /** The darkest and lightest tone allowed (0-255). Pulling them in gives a flat, printed look. */
  black: 16,
  white: 240,
  /** How strong the grain is, in tones either side (0 turns it off). */
  grain: 11,
  /** Tones per colour channel after dithering. Fewer = a more visible dither. 256 turns it off. */
  levels: 20,
};

/** The classic 4x4 ordered-dither pattern. */
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

/** The same "random" grain for the same spot every time, so the photo never shimmers. */
function noise(x: number, y: number): number {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Flatten the tones, add grain, then dither down to a few levels. One cell per CSS pixel. */
export function treat(data: Uint8ClampedArray, width: number, height: number, look = LOOK) {
  const range = (look.white - look.black) / 255;
  const step = 255 / (Math.max(2, look.levels) - 1);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const luma = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      const grain = (noise(x, y) - 0.5) * 2 * look.grain;
      const threshold = (BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16 - 0.5;
      for (let c = 0; c < 3; c++) {
        let v = data[i + c];
        v += (luma - v) * look.desaturate;
        v = look.black + v * range + grain;
        data[i + c] = Math.round(v / step + threshold) * step;
      }
    }
  }
}

/**
 * A game photo in its thin blue frame. The plain image is shown first (and is what a screen
 * reader or a browser without scripts gets); the treated copy is drawn over
 * it as soon as the image has loaded.
 */
export function Photo({
  photo,
  alt,
  size = "full",
  priority = false,
  className = "",
}: {
  photo: GamePhoto;
  alt: string;
  size?: "full" | "thumb";
  priority?: boolean;
  className?: string;
}) {
  const imgRef = useRef<HTMLImageElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [drawn, setDrawn] = useState(false);

  useEffect(() => {
    const img = imgRef.current;
    const canvas = canvasRef.current;
    if (!img || !canvas) return;
    let frame = 0;

    const draw = () => {
      const width = Math.round(canvas.clientWidth);
      const height = Math.round(canvas.clientHeight);
      if (!width || !height || !img.complete || !img.naturalWidth) return;
      if (canvas.width === width && canvas.height === height && canvas.dataset.src === img.currentSrc) return;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return;
      canvas.width = width;
      canvas.height = height;
      // Cover the canvas, like object-fit: cover.
      const scale = Math.max(width / img.naturalWidth, height / img.naturalHeight);
      const w = img.naturalWidth * scale;
      const h = img.naturalHeight * scale;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, (width - w) / 2, (height - h) / 2, w, h);
      const pixels = ctx.getImageData(0, 0, width, height);
      treat(pixels.data, width, height);
      ctx.putImageData(pixels, 0, 0);
      canvas.dataset.src = img.currentSrc;
      setDrawn(true);
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(draw);
    };

    schedule();
    img.addEventListener("load", schedule);
    const observer = new ResizeObserver(schedule);
    observer.observe(canvas);
    return () => {
      cancelAnimationFrame(frame);
      img.removeEventListener("load", schedule);
      observer.disconnect();
    };
  }, [photo.id, size]);

  return (
    <figure className={`photo photo-${size} ${className}`}>
      <div className="photo-frame">
        <div className="photo-picture">
          {/* A plain <img>: the canvas needs the element itself to draw from. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            ref={imgRef}
            src={size === "thumb" ? thumbSrc(photo) : photo.src}
            alt={alt}
            width={size === "thumb" ? 360 : 1200}
            height={size === "thumb" ? 240 : 800}
            loading={priority ? "eager" : "lazy"}
            fetchPriority={priority ? "high" : undefined}
            decoding="async"
          />
          <canvas ref={canvasRef} aria-hidden style={{ opacity: drawn ? 1 : 0 }} />
        </div>
      </div>
    </figure>
  );
}
