/**
 * A web of things joined by the words they share, laid out the way a
 * note-taking app draws its graph: cards scattered over the page, pulled
 * together where they are linked and pushed apart everywhere else, with a
 * thin line for each link labelled with the word behind it.
 *
 * Used twice: scripts/photos/make-web.mjs bakes every photo in the game into
 * the picture behind the home page (linked by their keywords), and the
 * account page draws a writer's own pieces as one of its archive views.
 *
 * Pure and self-contained (no imports, nothing but erasable TypeScript), so
 * the script can load it with plain Node. The same input always gives the
 * same picture: the only randomness is a seeded generator.
 */

export type Size = { w: number; h: number };
export type Point = { x: number; y: number };

/** A link between nodes `a` and `b` (a < b), named after the rarest word they share. */
export type Edge = { a: number; b: number; label: string; strength: number };

/**
 * Joins each node to the few others it has most in common with. Shared words
 * count for more the rarer they are (a word every node has counts for almost
 * nothing), so "driftwood" makes a link where "blue" would not. Each node
 * keeps its best `perNode` partners; a link either side picks is kept once.
 * A node that shares nothing with anything stays on its own.
 */
export function linkByTerms(terms: string[][], perNode = 2): Edge[] {
  const n = terms.length;
  const sets = terms.map((t) => new Set(t));
  const count = new Map<string, number>();
  for (const set of sets) for (const term of set) count.set(term, (count.get(term) ?? 0) + 1);
  const weight = (term: string) => Math.log((n + 1) / (count.get(term) ?? 1));

  const partners: { other: number; score: number; label: string }[][] = sets.map(() => []);
  for (let a = 0; a < n; a++) {
    for (let b = a + 1; b < n; b++) {
      let score = 0;
      let label = "";
      let top = -1;
      for (const term of sets[a]) {
        if (!sets[b].has(term)) continue;
        const w = weight(term);
        score += w;
        if (w > top || (w === top && term < label)) {
          top = w;
          label = term;
        }
      }
      if (score > 0) {
        partners[a].push({ other: b, score, label });
        partners[b].push({ other: a, score, label });
      }
    }
  }

  const edges = new Map<string, Edge>();
  partners.forEach((list, a) => {
    list.sort((x, y) => y.score - x.score || x.other - y.other);
    for (const { other, score, label } of list.slice(0, perNode)) {
      const lo = Math.min(a, other);
      const hi = Math.max(a, other);
      const key = `${lo}-${hi}`;
      if (!edges.has(key)) edges.set(key, { a: lo, b: hi, label, strength: score });
    }
  });
  return [...edges.values()].sort((x, y) => x.a - y.a || x.b - y.b);
}

export type LayoutOptions = {
  width: number;
  height: number;
  /** Space kept clear round the edge of the canvas. */
  margin?: number;
  /** The least space between two cards. */
  gap?: number;
  seed?: number;
  iterations?: number;
};

/**
 * Where to put each card: the centre of each, inside a width x height canvas.
 * A spring layout (linked cards attract, all cards repel, a soft pull keeps
 * loose ones from drifting off), stretched to fill the canvas, and then
 * nudged until no two cards overlap.
 */
export function layoutWeb(sizes: Size[], edges: Edge[], options: LayoutOptions): Point[] {
  const { width, height, margin = 20, gap = 16, seed = 1, iterations = 320 } = options;
  const n = sizes.length;
  const cx = width / 2;
  const cy = height / 2;
  if (n === 0) return [];
  if (n === 1) return [{ x: cx, y: cy }];

  const rand = seeded(seed);
  const pos: Point[] = sizes.map(() => {
    const r = Math.sqrt(rand()) * 0.45;
    const t = rand() * Math.PI * 2;
    return { x: cx + Math.cos(t) * r * width, y: cy + Math.sin(t) * r * height };
  });

  // The natural distance between two cards, from the room each one gets.
  const k = Math.sqrt((width * height) / n) * 0.8;
  const springs = [...edges, ...tethers(n, edges)];
  let step = Math.max(width, height) / 10;
  for (let it = 0; it < iterations; it++) {
    const dx = new Float64Array(n);
    const dy = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        let x = pos[i].x - pos[j].x;
        let y = pos[i].y - pos[j].y;
        let d = Math.hypot(x, y);
        if (d < 0.01) {
          // Two cards on the same spot: part them in a fixed direction.
          x = 0.01 * (i - j);
          y = 0.01;
          d = Math.hypot(x, y);
        }
        const push = (k * k) / d;
        dx[i] += (x / d) * push;
        dy[i] += (y / d) * push;
        dx[j] -= (x / d) * push;
        dy[j] -= (y / d) * push;
      }
    }
    for (const { a, b } of springs) {
      const x = pos[a].x - pos[b].x;
      const y = pos[a].y - pos[b].y;
      const d = Math.max(0.01, Math.hypot(x, y));
      const pull = (d * d) / k;
      dx[a] -= (x / d) * pull;
      dy[a] -= (y / d) * pull;
      dx[b] += (x / d) * pull;
      dy[b] += (y / d) * pull;
    }
    for (let i = 0; i < n; i++) {
      // The pull to the middle grows toward the edge of an ellipse the shape
      // of the canvas, so the web fills a wide canvas rather than a circle.
      dx[i] -= ((pos[i].x - cx) / (width / 2)) * k * 0.9;
      dy[i] -= ((pos[i].y - cy) / (height / 2)) * k * 0.9;
      const d = Math.hypot(dx[i], dy[i]);
      if (d > 0) {
        const move = Math.min(d, step);
        pos[i].x += (dx[i] / d) * move;
        pos[i].y += (dy[i] / d) * move;
      }
    }
    step = Math.max(1, step * 0.985);
  }

  fit(pos, sizes, width, height, margin);
  separate(pos, sizes, width, height, margin, gap);
  return pos;
}

/**
 * Invisible springs that keep loose groups near the main web. Without them a
 * group that shares no word with the rest is pushed off to the edge of the
 * canvas, and stretching the layout to fit then leaves a wide empty gap. Each
 * smaller group is tied by one of its cards to an outlying card (one with few
 * links) of the biggest group, so it settles at the web's edge. These are
 * never drawn.
 */
function tethers(n: number, edges: Edge[]): { a: number; b: number }[] {
  const group = Array.from({ length: n }, (_, i) => i);
  const find = (i: number): number => (group[i] === i ? i : (group[i] = find(group[i])));
  const degree = new Array<number>(n).fill(0);
  for (const { a, b } of edges) {
    group[find(a)] = find(b);
    degree[a]++;
    degree[b]++;
  }
  const members = new Map<number, number[]>();
  for (let i = 0; i < n; i++) members.set(find(i), [...(members.get(find(i)) ?? []), i]);
  const groups = [...members.values()].sort((x, y) => y.length - x.length || x[0] - y[0]);
  if (groups.length < 2) return [];
  const outliers = [...groups[0]].sort((x, y) => degree[x] - degree[y] || x - y);
  return groups.slice(1).map((g, i) => ({ a: g[0], b: outliers[(i * 7) % outliers.length] }));
}

/** Stretches the layout to fill the canvas, inside the margin. */
function fit(pos: Point[], sizes: Size[], width: number, height: number, margin: number) {
  const maxW = Math.max(...sizes.map((s) => s.w));
  const maxH = Math.max(...sizes.map((s) => s.h));
  const left = margin + maxW / 2;
  const right = width - margin - maxW / 2;
  const top = margin + maxH / 2;
  const bottom = height - margin - maxH / 2;
  const xs = pos.map((p) => p.x);
  const ys = pos.map((p) => p.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  for (const p of pos) {
    p.x = x1 > x0 ? left + ((p.x - x0) / (x1 - x0)) * (right - left) : (left + right) / 2;
    p.y = y1 > y0 ? top + ((p.y - y0) / (y1 - y0)) * (bottom - top) : (top + bottom) / 2;
  }
}

/** Pushes overlapping cards apart, along whichever way they overlap less, and keeps them on the canvas. */
function separate(pos: Point[], sizes: Size[], width: number, height: number, margin: number, gap: number) {
  const n = pos.length;
  for (let pass = 0; pass < 400; pass++) {
    let moved = false;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const x = pos[j].x - pos[i].x;
        const y = pos[j].y - pos[i].y;
        const ox = (sizes[i].w + sizes[j].w) / 2 + gap - Math.abs(x);
        const oy = (sizes[i].h + sizes[j].h) / 2 + gap - Math.abs(y);
        if (ox <= 0 || oy <= 0) continue;
        moved = true;
        if (ox < oy) {
          const s = (x >= 0 ? 1 : -1) * (ox / 2 + 0.01);
          pos[i].x -= s;
          pos[j].x += s;
        } else {
          const s = (y >= 0 ? 1 : -1) * (oy / 2 + 0.01);
          pos[i].y -= s;
          pos[j].y += s;
        }
      }
    }
    for (let i = 0; i < n; i++) {
      pos[i].x = clamp(pos[i].x, margin + sizes[i].w / 2, width - margin - sizes[i].w / 2);
      pos[i].y = clamp(pos[i].y, margin + sizes[i].h / 2, height - margin - sizes[i].h / 2);
    }
    if (!moved) break;
  }
}

const clamp = (v: number, lo: number, hi: number) => (lo > hi ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v)));

/** A small seeded random number generator (mulberry32): the same seed, the same numbers. */
function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
