import Image from "next/image";
import { BRAIN_SIZE, CAUDATE } from "./brain";
import { Mark } from "./Mark";

/**
 * The logo: the word "critiq" set in Helvetica Neue, tightly tracked.
 * sm sits in top bars, md in page headers, lg is the home page's big mark.
 */
export function Logo({ size = "sm", className = "" }: { size?: "sm" | "md" | "lg"; className?: string }) {
  return <span className={`logo logo-${size} ${className}`}>critiq</span>;
}

/** The big logo with the mark at the top right of its q, like a power: the top left of the home page and of the pages reached from it. */
export function LogoWithMark() {
  return (
    <span className="logo-pair">
      <Logo size="lg" />
      <Mark />
    </span>
  );
}

/** Kept for older call sites: the same as the logo. */
export function Brand({ size = "sm" }: { size?: "sm" | "lg" }) {
  return <Logo size={size} />;
}

/**
 * The brain from its left side, as a dithered photograph (public/brain.png),
 * with the caudate nucleus laid over it in blue, pulsing slowly (see .brain in
 * globals.css). Both come from scripts/brand/make-brain.mjs. It fills the
 * width it is given, up to its own size in pixels. Now only the stand-in for
 * the 3D brain where WebGL is missing, drawn there without the caudate.
 */
export function Brain({ className = "", caudate = true }: { className?: string; caudate?: boolean }) {
  return (
    <span
      className={`brain ${className}`}
      style={{ maxWidth: BRAIN_SIZE.w, aspectRatio: `${BRAIN_SIZE.w} / ${BRAIN_SIZE.h}` }}
      role="img"
      aria-label="A brain seen from the left side, with the caudate nucleus, deep in the middle, highlighted in blue"
    >
      <Image src="/brain.png" alt="" width={BRAIN_SIZE.w} height={BRAIN_SIZE.h} unoptimized className="brain-picture" />
      {caudate ? (
        <svg viewBox={`0 0 ${BRAIN_SIZE.w} ${BRAIN_SIZE.h}`} className="brain-caudate" aria-hidden>
          <path d={CAUDATE} />
        </svg>
      ) : null}
    </span>
  );
}
