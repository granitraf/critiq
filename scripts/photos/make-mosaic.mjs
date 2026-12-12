// Lays every photo in the game out as a square of small square tiles, with
// gaps between them, in one image: public/photos/mosaic.jpg. The home page
// shows it blurred behind everything (.home-mosaic in globals.css).
//
// It is baked into one file because the page would otherwise load every
// photo just to blur it. Rerun it after adding or dropping photos:
//
//   node scripts/photos/make-mosaic.mjs

import { readFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";

const TILE = 44; // each photo, square, in pixels
const GAP = 10; // white space between tiles
const QUALITY = 70;

const root = path.join(import.meta.dirname, "../..");
const photos = JSON.parse(readFileSync(path.join(root, "src/features/game/photos.json"), "utf8"));

// As near a square as the number of photos allows; the last row may be short.
const columns = Math.ceil(Math.sqrt(photos.length));
const rows = Math.ceil(photos.length / columns);
const width = columns * TILE + (columns - 1) * GAP;
const height = rows * TILE + (rows - 1) * GAP;

const tiles = await Promise.all(
  photos.map(async (photo, i) => ({
    input: await sharp(path.join(root, "public/photos/thumb", `${photo.id}.jpg`))
      .resize(TILE, TILE, { fit: "cover" })
      .toBuffer(),
    left: (i % columns) * (TILE + GAP),
    top: Math.floor(i / columns) * (TILE + GAP),
  })),
);

await sharp({ create: { width, height, channels: 3, background: "#ffffff" } })
  .composite(tiles)
  .jpeg({ quality: QUALITY, mozjpeg: true })
  .toFile(path.join(root, "public/photos/mosaic.jpg"));

console.log(`${photos.length} photos in a ${columns} x ${rows} square, ${width} x ${height} px.`);
