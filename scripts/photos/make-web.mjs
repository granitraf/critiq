// Draws every photo in the game as a web, in one image: public/photos/web.jpg.
// Each photo is a small card (a grey strip with its name over the picture),
// joined by thin lines to the photos it shares the rarest keywords with, each
// line labelled with the word, like a note-taking app's graph view. The home
// page shows it blurred behind everything (.home-web in globals.css).
//
// The layout is src/features/web/graph.ts, the same one the account page
// uses for a writer's own pieces. Rerun after adding or dropping photos:
//
//   node scripts/photos/make-web.mjs [--preview out.png]
//
// (The older background, every photo in a square, is make-mosaic.mjs.)

import { readFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { layoutWeb, linkByTerms } from "../../src/features/web/graph.ts";

const WIDTH = 3200;
const HEIGHT = 2000;
const HEADER = 13; // the grey strip at the top of each card
const PAD = 3; // white round the picture
const QUALITY = 62;
// Saved smaller than it is drawn: the page blurs it, so the detail would be wasted bytes.
const SAVED_WIDTH = 2000;

const root = path.join(import.meta.dirname, "../..");
const photos = JSON.parse(readFileSync(path.join(root, "src/features/game/photos.json"), "utf8"));
const previewAt = process.argv.indexOf("--preview");
const out = previewAt > 0 ? process.argv[previewAt + 1] : path.join(root, "public/photos/web.jpg");

const edges = linkByTerms(
  photos.map((p) => p.keywords),
  2,
);

// Better-linked photos get bigger cards, as in the reference.
const degree = photos.map(() => 0);
for (const { a, b } of edges) {
  degree[a]++;
  degree[b]++;
}
const pictures = photos.map((_, i) => {
  const w = Math.round(62 + 11 * Math.min(Math.max(0, degree[i] - 1), 4));
  return { w, h: Math.round((w * 2) / 3) };
});
const cards = pictures.map((p) => ({ w: p.w + PAD * 2, h: p.h + HEADER + PAD * 2 }));
const centres = layoutWeb(cards, edges, { width: WIDTH, height: HEIGHT, margin: 60, gap: 56, seed: 7 });

const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const corner = (i) => ({ x: Math.round(centres[i].x - cards[i].w / 2), y: Math.round(centres[i].y - cards[i].h / 2) });

let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" font-family="Helvetica Neue, Helvetica, Arial, sans-serif">`;
svg += `<rect width="100%" height="100%" fill="#ffffff"/>`;
for (const { a, b } of edges) {
  svg += `<line x1="${centres[a].x}" y1="${centres[a].y}" x2="${centres[b].x}" y2="${centres[b].y}" stroke="#7d7d7d" stroke-width="2.2"/>`;
}
for (const { a, b, label } of edges) {
  const x = (centres[a].x + centres[b].x) / 2;
  const y = (centres[a].y + centres[b].y) / 2;
  const w = label.length * 6.2 + 8;
  svg += `<rect x="${x - w / 2}" y="${y - 7}" width="${w}" height="14" fill="#ffffff"/>`;
  svg += `<text x="${x}" y="${y + 4}" font-size="11" fill="#6a6a6a" text-anchor="middle">${esc(label)}</text>`;
}
photos.forEach((photo, i) => {
  const { x, y } = corner(i);
  const { w, h } = cards[i];
  svg += `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#ffffff" stroke="#9a9a9a" stroke-width="1.6"/>`;
  svg += `<rect x="${x}" y="${y}" width="${w}" height="${HEADER}" fill="#e9e9e9"/>`;
  svg += `<rect x="${x + 3}" y="${y + 3}" width="7" height="7" fill="#4a4a4a"/>`;
  svg += `<text x="${x + 13}" y="${y + 10}" font-size="8" fill="#555">${esc(`${photo.keywords.slice(0, 2).join(" ")}.jpg`)}</text>`;
});
svg += `</svg>`;

const tiles = await Promise.all(
  photos.map(async (photo, i) => {
    const { x, y } = corner(i);
    return {
      input: await sharp(path.join(root, "public/photos/thumb", `${photo.id}.jpg`))
        .resize(pictures[i].w, pictures[i].h, { fit: "cover" })
        .toBuffer(),
      left: x + PAD,
      top: y + HEADER + PAD,
    };
  }),
);

// Drawn whole first, then the pictures laid on (sharp resizes before it composites).
const base = await sharp(Buffer.from(svg)).png().toBuffer();
const image = sharp(base).composite(tiles);
if (previewAt > 0) await image.png().toFile(out);
else {
  // Composited first, then resized (sharp resizes before it composites in one pipeline).
  const full = await image.png().toBuffer();
  await sharp(full).resize(SAVED_WIDTH).jpeg({ quality: QUALITY, mozjpeg: true }).toFile(out);
}

const lone = degree.filter((d) => d === 0).length;
console.log(`${photos.length} photos, ${edges.length} links (${lone} on their own), ${WIDTH} x ${HEIGHT} px -> ${path.relative(root, out)}`);
