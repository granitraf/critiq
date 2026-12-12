/**
 * The mark: a head in profile, solid black. This traces the outer edge of
 * the drawing in scripts/brand/mark-source.jpg, keeping its corners, and
 * writes it as one shape, twice over with the same number of points:
 *   closed  the head at rest
 *   open    the same head with its mouth open: the lower lip, chin and jaw
 *           swung down a little about the jaw's joint by the ear, the skin
 *           of the throat stretching to follow, and the lips parted as far
 *           back as the corner of the mouth
 * Because both have the same points, the site can move from one to the other
 * (see src/features/brand/Mark.tsx). At rest there is one shape and no join.
 * Run with: node scripts/brand/make-mark.mjs
 *
 * Writes:
 *   src/features/brand/mark-path.ts            the two shapes and the three dashes
 *   src/app/icon.png, src/app/apple-icon.png   the head at rest on white (the favicon)
 */
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");
const SRC = path.join(root, "scripts/brand/mark-source.jpg");
const SCALE = 2;
/** The head is drawn 100 units tall; the dashes over it are lines this thick. */
const DASH = 8;

const meta = await sharp(SRC).metadata();
const { data: grey, info } = await sharp(SRC)
  .greyscale()
  .resize({ width: meta.width * SCALE, kernel: "lanczos3" })
  .raw()
  .toBuffer({ resolveWithObject: true });
const W = info.width;
const H = info.height;
const N = W * H;
const black = (i) => grey[i] < 110;

// The white round the drawing: everything reached from the top-left corner without crossing a line.
const outside = new Uint8Array(N);
let stack = [0];
outside[0] = 1;
while (stack.length) {
  const p = stack.pop();
  const x = p % W;
  for (const q of [p - 1, p + 1, p - W, p + W]) {
    if (q < 0 || q >= N || outside[q] || black(q)) continue;
    if ((q === p - 1 && x === 0) || (q === p + 1 && x === W - 1)) continue;
    outside[q] = 1;
    stack.push(q);
  }
}
// The head: the largest patch that is not outside (the screenshot's dark corners are small patches of their own).
const patch = new Int32Array(N).fill(-1);
let best = { size: 0 };
for (let s = 0; s < N; s++) {
  if (outside[s] || patch[s] !== -1) continue;
  const r = { id: s, size: 0, x0: W, y0: H, x1: 0, y1: 0 };
  patch[s] = s;
  stack = [s];
  while (stack.length) {
    const p = stack.pop();
    const x = p % W;
    const y = (p / W) | 0;
    r.size++;
    r.x0 = Math.min(r.x0, x);
    r.x1 = Math.max(r.x1, x);
    r.y0 = Math.min(r.y0, y);
    r.y1 = Math.max(r.y1, y);
    for (const q of [p - 1, p + 1, p - W, p + W]) {
      if (q < 0 || q >= N || outside[q] || patch[q] !== -1) continue;
      patch[q] = s;
      stack.push(q);
    }
  }
  if (r.size > best.size) best = r;
}
const inside = (x, y) => x >= 0 && y >= 0 && x < W && y < H && patch[y * W + x] === best.id;

// Walk the edge of the head clockwise from its topmost point.
const DIRS = [
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [-1, -1],
  [0, -1],
  [1, -1],
];
let start = null;
for (let y = best.y0; y <= best.y1 && !start; y++) for (let x = best.x0; x <= best.x1; x++) if (inside(x, y)) { start = [x, y]; break; } // prettier-ignore
const edge = [];
let [x, y] = start;
let dir = 0;
do {
  edge.push([x, y]);
  let found = false;
  for (let k = 0; k < 8; k++) {
    const d = (dir + 6 + k) % 8;
    const [nx, ny] = [x + DIRS[d][0], y + DIRS[d][1]];
    if (inside(nx, ny)) {
      [x, y, dir, found] = [nx, ny, d, true];
      break;
    }
  }
  if (!found) break;
} while ((x !== start[0] || y !== start[1]) && edge.length < 200000);

// Average each point with its neighbours: a little for the outline (its corners stay), more for finding landmarks.
const n = edge.length;
const averaged = (R) =>
  edge.map((_, i) => {
    let sx = 0;
    let sy = 0;
    for (let k = -R; k <= R; k++) {
      const p = edge[(i + k + n) % n];
      sx += p[0];
      sy += p[1];
    }
    return [sx / (2 * R + 1), sy / (2 * R + 1)];
  });
const smooth = averaged(3 * SCALE);
const outline = averaged(1);

// Landmarks. Clockwise from the top: back of the skull, back of the neck, the neck's two feet, throat, chin, lips, nose, brow.
const at = (f) => smooth.reduce((b, p, i) => (f(p) > f(smooth[b]) ? i : b), 0);
const footBack = at((p) => p[0] + p[1]); // lowest, furthest back
const nose = at((p) => -p[0]); // furthest forward
// Going down the face from the nose (backwards along the walk): the dip under the nose, then the dip between the lips.
const dips = [];
const SPAN = 7 * SCALE;
for (let i = nose - SPAN; i > footBack && dips.length < 2; i--) {
  const x0 = smooth[i][0];
  if (
    x0 > smooth[i - SPAN][0] + 0.6 &&
    x0 > smooth[i + SPAN][0] + 0.6 &&
    Array.from({ length: SPAN * 2 + 1 }, (_, k) => smooth[i - SPAN + k][0]).every((v) => v <= x0)
  ) {
    dips.push(i);
    i -= SPAN * 2;
  }
}
const mouth = dips[1] ?? dips[0];
if (mouth === undefined) throw new Error("Could not find the mouth in the outline.");

// To units: the head 100 tall, with its top-left at (0, 0).
const k = 100 / (best.y1 - best.y0);
const unit = (p) => [(p[0] - best.x0) * k, (p[1] - best.y0) * k];
/** Drops points that sit on a straight run (Ramer–Douglas–Peucker). */
function thin(points, eps) {
  if (points.length < 3) return points;
  const [a, b] = [points[0], points[points.length - 1]];
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  let far = 0;
  let index = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const d = Math.abs((b[0] - a[0]) * (a[1] - points[i][1]) - (a[0] - points[i][0]) * (b[1] - a[1])) / len;
    if (d > far) [far, index] = [d, i];
  }
  return far <= eps ? [a, b] : [...thin(points.slice(0, index + 1), eps).slice(0, -1), ...thin(points.slice(index), eps)];
}
const run = (from, to) =>
  thin(
    outline.slice(from, to + 1).map((p, i) => [...unit(p), from + i]),
    0.07,
  );
const toPath = (points) => `${points.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(2)} ${p[1].toFixed(2)}`).join("")}Z`;
/** The same points as a flat list of numbers, x then y, for moving between the two shapes. */
const toList = (points) => `[${points.flatMap((p) => [Number(p[0].toFixed(2)), Number(p[1].toFixed(2))]).join(", ")}]`;

// How far each point of the lower face goes with the jaw: all the way from the lips to the chin, less and less down the throat, not at all at the foot of the neck.
const footFront = at((p) => p[1]); // the lowest point: the front foot of the neck
const lips = unit(outline[mouth]);
const along = [0];
for (let i = footFront + 1; i <= mouth; i++)
  along.push(along[along.length - 1] + Math.hypot(outline[i][0] - outline[i - 1][0], outline[i][1] - outline[i - 1][1]));
const ease = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const follow = (index) => ease((along[index - footFront] / along[along.length - 1]) * 1.25);

// Clockwise from the top: skull, back of the neck, its base, up the throat and chin to the lower lip; in to the corner of the mouth; out again along the upper lip, and up the face.
const CORNER = [lips[0] + 11, lips[1] + 0.6];
const ring = [
  ...run(0, footFront).map(([x, y]) => [x, y, 0]),
  ...run(footFront, mouth)
    .slice(1)
    .map(([x, y, index]) => [x, y, follow(index)]),
  [...CORNER, 0.12],
  ...run(mouth, n - 1).map(([x, y]) => [x, y, 0]),
];
// The jaw turns about its joint, just in front of the ear.
const JOINT = [50, 53];
const SWING = (10 * Math.PI) / 180;
const opened = ring.map(([x, y, w]) => {
  const a = SWING * w;
  const [dx, dy] = [x - JOINT[0], y - JOINT[1]];
  // Anticlockwise as drawn: the chin goes down and a little back.
  return [JOINT[0] + dx * Math.cos(a) + dy * Math.sin(a), JOINT[1] - dx * Math.sin(a) + dy * Math.cos(a)];
});
const closed = toPath(ring);
const width = (best.x1 - best.x0) * k;

// Three dashes fanned over the crown.
const crown = unit(outline[0]);
const centre = [crown[0], 38];
const dashes = [-30, 0, 30].map((deg) => {
  const a = ((deg - 90) * Math.PI) / 180;
  const r0 = centre[1] - crown[1] + 13;
  const r1 = r0 + 14;
  return [centre[0] + Math.cos(a) * r0, centre[1] + Math.sin(a) * r0, centre[0] + Math.cos(a) * r1, centre[1] + Math.sin(a) * r1].map((v) =>
    Number(v.toFixed(1)),
  );
});

await writeFile(
  path.join(root, "src/features/brand/mark-path.ts"),
  `/** Written by scripts/brand/make-mark.mjs: the head in profile, 100 units tall, at rest and with its mouth open (the same points in both). */
export const MARK = {
  w: ${width.toFixed(1)},
  h: 100,
  /** The outline at rest, as x, y, x, y… */
  closed: ${toList(ring)},
  /** The same points with the mouth open. */
  open: ${toList(opened)},
  /** Three short lines over the crown, each [x1, y1, x2, y2], and how thick they are. */
  dashes: ${JSON.stringify(dashes)},
  dash: ${DASH},
};
`,
);

// The favicon: the head at rest, centred on a white square.
const box = Math.max(width, 100);
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-(box - width) / 2} 0 ${box} ${box}"><rect x="-100" y="-100" width="400" height="400" fill="#fff"/><path fill="#211f1c" d="${closed}"/></svg>`;
const icon = async (px, file) => {
  const inner = Math.round(px * 0.74);
  const mark = await sharp(Buffer.from(svg), { density: 600 }).resize(inner, inner).toBuffer();
  await sharp({ create: { width: px, height: px, channels: 4, background: "#ffffff" } })
    .composite([{ input: mark, gravity: "centre" }])
    .png()
    .toFile(path.join(root, file));
};
await icon(256, "src/app/icon.png");
await icon(180, "src/app/apple-icon.png");
console.log({ edge: n, mouth: lips, points: ring.length, width });
