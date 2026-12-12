// Brings the game's photos into the site: public/photos/*.jpg and the list
// in src/features/game/photos.json.
//
// The photos come from Lorem Picsum (https://picsum.photos), which serves a
// catalogue of Unsplash photographs. They are free to use under the Unsplash
// licence; the photographer and the original page are kept for each one and
// shown next to the photo. The ids below were chosen by hand: things that
// suggest a feeling, an object or the start of a story.
//
// Every photo is cropped to the same 3:2 shape and saved at 1200x800, with a
// 360x240 copy in public/photos/thumb for lists. The
// grain and dither are NOT baked in here; they are laid over the photo when
// it is shown (src/features/game/Photo.tsx), so they can be tuned later
// without fetching anything again.
//
// Each photo in the list also has a few "keywords": plain words for what is
// in it, written by hand and used by the game to see whether a piece is
// about its photo. They live only in photos.json; edit them there. This
// script carries them over when it rewrites the list (a new photo starts
// with none).
//
//   node scripts/photos/import-photos.mjs          fetch anything missing
//   node scripts/photos/import-photos.mjs --force  fetch everything again

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";

const IDS = [
  11, 12, 16, 17, 21, 25, 27, 32, 34, 36, 39, 40, 42, 44, 45, 47, 50, 51, 55, 56, 59, 61, 63, 65, 68, 69, 70, 71, 73, 74, 76, 77, 80, 81, 82, 83, 91, 96, 99,
  100, 101, 102, 103, 104, 108, 109, 110, 111, 113, 116, 117, 120, 122, 124, 129, 130, 132, 133, 135, 137, 141, 142, 144, 145, 146, 149, 151, 152, 153, 154,
  155, 157, 158, 161, 163, 167, 169, 170, 171, 172, 175, 177, 178, 179, 181, 183, 184, 186, 188, 189, 190, 193, 194, 196, 199, 200, 202, 203, 204, 206, 208,
  209, 211, 212, 213, 214, 217, 219, 220, 221, 222, 223, 225, 228, 229, 232, 236, 237, 239, 240, 242, 244, 248, 249, 250, 254, 255, 257, 258, 259, 261, 264,
  265, 266, 268, 270, 271, 274, 275, 276, 281, 284, 288, 289, 291, 292, 293, 295, 299, 301, 302, 304, 305, 308, 310, 312, 315, 316, 318, 320, 322, 325, 326,
  328, 331, 334, 336, 338, 339, 342, 345, 348, 349, 351, 352, 355, 357, 360, 361, 363, 364, 365, 367, 372, 375, 376, 378, 379, 383, 384, 387, 388, 389, 390,
];
const WIDTH = 1200;
const HEIGHT = 800;
const QUALITY = 72;
const THUMB_WIDTH = 360;
const THUMB_HEIGHT = 240;

const root = path.join(import.meta.dirname, "../..");
const outDir = path.join(root, "public/photos");
const thumbDir = path.join(outDir, "thumb");
mkdirSync(thumbDir, { recursive: true });
const force = process.argv.includes("--force");

async function getJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} for ${url}`);
  return res.json();
}

async function one(id) {
  const info = await getJson(`https://picsum.photos/id/${id}/info`);
  const file = path.join(outDir, `${id}.jpg`);
  if (force || !existsSync(file)) {
    const res = await fetch(`https://picsum.photos/id/${id}/${WIDTH}/${HEIGHT}`);
    if (!res.ok) throw new Error(`${res.status} for photo ${id}`);
    const jpg = await sharp(Buffer.from(await res.arrayBuffer()))
      .resize(WIDTH, HEIGHT, { fit: "cover" })
      .jpeg({ quality: QUALITY, progressive: true, mozjpeg: true })
      .toBuffer();
    writeFileSync(file, jpg);
  }
  const thumb = path.join(thumbDir, `${id}.jpg`);
  if (force || !existsSync(thumb)) {
    await sharp(file).resize(THUMB_WIDTH, THUMB_HEIGHT, { fit: "cover" }).jpeg({ quality: QUALITY, mozjpeg: true }).toFile(thumb);
  }
  return { id: String(id), src: `/photos/${id}.jpg`, author: info.author, source: info.url };
}

const photos = [];
const failed = [];
const queue = [...IDS];
await Promise.all(
  Array.from({ length: 8 }, async () => {
    while (queue.length) {
      const id = queue.shift();
      try {
        photos.push(await one(id));
      } catch (err) {
        failed.push(`${id}: ${err.message}`);
      }
    }
  }),
);
photos.sort((a, b) => Number(a.id) - Number(b.id));

// Keep the hand-written keywords, and keep any photo that could not be reached this time.
const listFile = path.join(root, "src/features/game/photos.json");
const before = existsSync(listFile) ? JSON.parse(readFileSync(listFile, "utf8")) : [];
const beforeById = new Map(before.map((photo) => [photo.id, photo]));
for (const photo of photos) photo.keywords = beforeById.get(photo.id)?.keywords ?? [];
for (const id of IDS) {
  const old = beforeById.get(String(id));
  if (old && !photos.some((photo) => photo.id === old.id)) photos.push(old);
}
photos.sort((a, b) => Number(a.id) - Number(b.id));

// One photo per line, so the keywords are easy to read and edit.
writeFileSync(listFile, "[\n" + photos.map((photo) => " " + JSON.stringify(photo)).join(",\n") + "\n]\n");
const bare = photos.filter((photo) => photo.keywords.length === 0).map((photo) => photo.id);
if (bare.length) console.log(`No keywords yet for: ${bare.join(", ")}. Add them in src/features/game/photos.json.`);
console.log(`${photos.length} photos in the list.`, failed.length ? `Failed: ${failed.join("; ")}` : "None failed.");
