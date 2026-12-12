// Rebuilds the brain in the "why write" panel on the home page:
//
//   public/brain.png              the brain, 1-bit black and white, with a clear background
//   src/features/brand/brain.ts   its size, and the outline of the caudate nucleus laid over it
//
// The picture comes from scripts/brand/brain-source.jpg: a dithered photo of
// a brain from its left side (forehead to the left) on a flat grey ground.
// The grey is found by flooding in from the edges and made clear, the rest is
// snapped back to pure black and white (the JPEG blurs the dots a little),
// and the picture is cropped to the brain.
//
// The caudate nucleus is placed from where it sits in a standard brain
// (MNI coordinates, millimetres: y runs front to back, z bottom to top) and
// mapped onto the picture through the brain's own front, back, top and
// bottom. The head is wide and sits deep under the front end of the lateral
// fissure; the body arches back over the middle of the brain; the tail
// curls down behind and runs forward into the temporal lobe. It is a
// C-shaped tube, drawn as a centre line with a half-width at each point.
//
//   node scripts/brand/make-brain.mjs
//   node scripts/brand/make-brain.mjs --preview out.png   (writes a check picture only)

import { writeFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";

const ROOT = path.resolve(import.meta.dirname, "../..");
const SOURCE = path.join(ROOT, "scripts/brand/brain-source.jpg");

// ---- Settings ----------------------------------------------------------------
/** Grey values of the flat ground around the brain in the source. */
const GROUND = [94, 120];
/** Clear space kept round the brain after cropping, in pixels. */
const PAD = 6;

// Where the brain's extremes sit in a standard brain (MNI, mm).
const MNI = { front: 70, back: -104, top: 75, bottom: -45 };
// ...and where the same points sit in the source picture (pixels).
const PICTURE = { front: 62, back: 510, top: 85, bottom: 405 };

/** The caudate's centre line, front to tail, as MNI [y, z] with a half-width in mm. */
const CAUDATE = [
  [28, 6, 4],
  [23, 8, 8.5],
  [15, 10, 10.5],
  [6, 14, 7.5],
  [-5, 18, 4.5],
  [-16, 20, 3.6],
  [-26, 18, 3],
  [-33, 11, 2.5],
  [-35, 2, 2.2],
  [-31, -6, 1.9],
  [-24, -12, 1.6],
  [-15, -16, 1.3],
  [-9, -17, 1],
];

// ---- The picture -----------------------------------------------------------------
const { data, info } = await sharp(SOURCE).greyscale().raw().toBuffer({ resolveWithObject: true });
const W = info.width;
const H = info.height;

// Flood the grey ground in from the edges.
const ground = new Uint8Array(W * H);
const stack = [];
for (let x = 0; x < W; x++) stack.push(x, (H - 1) * W + x);
for (let y = 0; y < H; y++) stack.push(y * W, y * W + W - 1);
while (stack.length) {
  const i = stack.pop();
  if (ground[i] || data[i] < GROUND[0] || data[i] > GROUND[1]) continue;
  ground[i] = 1;
  const x = i % W;
  if (x > 0) stack.push(i - 1);
  if (x < W - 1) stack.push(i + 1);
  if (i >= W) stack.push(i - W);
  if (i < W * (H - 1)) stack.push(i + W);
}
// A pixel of the brain needs at least 5 brain neighbours, which strips the
// thin halo the JPEG leaves round the edge.
const brain = new Uint8Array(W * H);
for (let y = 1; y < H - 1; y++) {
  for (let x = 1; x < W - 1; x++) {
    const i = y * W + x;
    if (ground[i]) continue;
    let n = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (!ground[i + dy * W + dx]) n++;
    if (n >= 6) brain[i] = 1;
  }
}

let x0 = W,
  y0 = H,
  x1 = 0,
  y1 = 0;
for (let i = 0; i < W * H; i++) {
  if (!brain[i]) continue;
  const x = i % W,
    y = (i / W) | 0;
  x0 = Math.min(x0, x);
  x1 = Math.max(x1, x);
  y0 = Math.min(y0, y);
  y1 = Math.max(y1, y);
}
x0 = Math.max(0, x0 - PAD);
y0 = Math.max(0, y0 - PAD);
x1 = Math.min(W - 1, x1 + PAD);
y1 = Math.min(H - 1, y1 + PAD);
const w = x1 - x0 + 1;
const h = y1 - y0 + 1;

// Black, white or clear.
const out = Buffer.alloc(w * h * 2);
for (let y = 0; y < h; y++) {
  for (let x = 0; x < w; x++) {
    const i = (y + y0) * W + (x + x0);
    const o = (y * w + x) * 2;
    out[o] = data[i] >= 128 ? 255 : 0;
    out[o + 1] = brain[i] ? 255 : 0;
  }
}

// ---- The caudate -------------------------------------------------------------------
const toPicture = ([my, mz, r]) => {
  const sx = (PICTURE.back - PICTURE.front) / (MNI.front - MNI.back);
  const sz = (PICTURE.bottom - PICTURE.top) / (MNI.top - MNI.bottom);
  return [PICTURE.front + (MNI.front - my) * sx - x0, PICTURE.top + (MNI.top - mz) * sz - y0, (r * (sx + sz)) / 2];
};
const line = CAUDATE.map(toPicture);

// Smooth the centre line (Catmull-Rom), then walk both sides of it.
const smooth = [];
for (let i = 0; i < line.length - 1; i++) {
  const p0 = line[Math.max(0, i - 1)],
    p1 = line[i],
    p2 = line[i + 1],
    p3 = line[Math.min(line.length - 1, i + 2)];
  for (let s = 0; s < 8; s++) {
    const t = s / 8,
      t2 = t * t,
      t3 = t2 * t;
    smooth.push(
      [0, 1, 2].map(
        (k) => 0.5 * (2 * p1[k] + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3),
      ),
    );
  }
}
smooth.push(line[line.length - 1]);
const left = [],
  right = [];
smooth.forEach(([x, y, r], i) => {
  const a = smooth[Math.max(0, i - 1)],
    b = smooth[Math.min(smooth.length - 1, i + 1)];
  const dx = b[0] - a[0],
    dy = b[1] - a[1],
    len = Math.hypot(dx, dy) || 1;
  left.push([x - (dy / len) * r, y + (dx / len) * r]);
  right.push([x + (dy / len) * r, y - (dx / len) * r]);
});
const head = line[0],
  tail = line[line.length - 1];
const f = (n) => Math.round(n * 10) / 10;
const pt = ([x, y]) => `${f(x)} ${f(y)}`;
const caudate =
  `M${pt(left[0])}` +
  left
    .slice(1)
    .map((p) => `L${pt(p)}`)
    .join("") +
  `A${f(tail[2])} ${f(tail[2])} 0 0 1 ${pt(right[right.length - 1])}` +
  right
    .slice(0, -1)
    .reverse()
    .map((p) => `L${pt(p)}`)
    .join("") +
  `A${f(head[2])} ${f(head[2])} 0 0 0 ${pt(left[0])}Z`;

// ---- Write -------------------------------------------------------------------------
const png = await sharp(out, { raw: { width: w, height: h, channels: 2 } })
  .png({ palette: true, colours: 4, compressionLevel: 9 })
  .toBuffer();
const preview = process.argv.indexOf("--preview");
if (preview > 0) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><path d="${caudate}" fill="#1f2fd0" fill-opacity="0.75"/></svg>`;
  // (sharp resizes before it composites, so the two steps are separate.)
  const flat = await sharp({ create: { width: w, height: h, channels: 3, background: "#6b6b6b" } })
    .composite([{ input: png }, { input: Buffer.from(svg) }])
    .png()
    .toBuffer();
  await sharp(flat)
    .resize({ width: w * 2, kernel: "nearest" })
    .toFile(process.argv[preview + 1]);
  console.log(`preview written: ${w} x ${h}`);
} else {
  writeFileSync(path.join(ROOT, "public/brain.png"), png);
  writeFileSync(
    path.join(ROOT, "src/features/brand/brain.ts"),
    `/**
 * The brain in the "why write" panel: public/brain.png is ${w} x ${h} pixels,
 * and CAUDATE outlines the caudate nucleus on the same pixels.
 *
 * GENERATED by scripts/brand/make-brain.mjs. Do not edit by hand.
 */
export const BRAIN_SIZE = { w: ${w}, h: ${h} };

export const CAUDATE = "${caudate}";
`,
  );
  console.log(`public/brain.png (${w} x ${h}, ${png.length} bytes) and src/features/brand/brain.ts written`);
}
