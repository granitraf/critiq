/**
 * A writer's book, gathered from the database and drawn as PDFs. Server only.
 * Used by /api/book/pdf: for the writer to look at, and for the printer to
 * fetch when a copy is ordered.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { listDocuments } from "@/features/documents/store";
import { pieceTitle } from "@/features/documents/WritingList";
import { challengeDurationMs } from "@/features/game/challenge";
import { formatGameDay, getPhoto, PHOTOS, type GamePhoto } from "@/features/game/daily";
import { spellLength } from "@/lib/format";
import { db } from "@/server/db";
import { coverDimensions, LULU_READY, MIN_PAGES } from "@/server/lulu";
import { bookStats } from "./book";
import { buildCover, buildInterior, coverSize, type CoverDesign } from "./pdf";

/** A photo's JPEG from public/photos, or null if the file is gone. Ids come from photos.json, never from a request. */
const photoFile = (photo: GamePhoto) => readFile(path.join(process.cwd(), "public", photo.src)).catch(() => null);

/** The writer's pieces for the book: one per game day, oldest first, with words in them. */
async function gather(writerId: string) {
  const [writer, docs] = await Promise.all([db.user.findUnique({ where: { id: writerId }, select: { name: true } }), listDocuments(writerId)]);
  const written = docs.filter((d) => d.gameDay && d.words > 0).sort((a, b) => a.gameDay!.localeCompare(b.gameDay!));
  const stats = bookStats(written.map((d) => ({ gameDay: d.gameDay!, words: d.words, chars: d.chars, pastedPct: d.pastedPct })));
  return { author: writer?.name || "Writer", written, stats };
}

/** The pages. Returns the PDF and how many pages it came to, which the cover's spine and the price depend on. */
export async function interiorPdf(writerId: string) {
  const { author, written, stats } = await gather(writerId);
  const pieces = await Promise.all(
    written.map(async (doc) => {
      const photo = getPhoto(doc.photoId);
      return {
        title: pieceTitle(doc),
        day: formatGameDay(doc.gameDay!),
        text: doc.text,
        photo: photo ? await photoFile(photo) : null,
        photographer: photo?.author ?? null,
      };
    }),
  );
  return buildInterior({
    author,
    pieces,
    length: spellLength(challengeDurationMs()),
    words: stats.words,
    typedPct: stats.typedPct === null ? null : Math.round(stats.typedPct),
    minPages: MIN_PAGES,
  });
}

/** The cover sheet, sized by the printer for the number of pages the book came to. */
export async function coverPdf(writerId: string, design: CoverDesign) {
  const [{ author, written }, { pages }] = await Promise.all([gather(writerId), interiorPdf(writerId)]);
  // The writer's own photos, newest first, filled out with others from the game until there are twelve.
  const own = [...written]
    .reverse()
    .map((d) => getPhoto(d.photoId))
    .filter((p): p is GamePhoto => Boolean(p));
  const chosen = [...new Set([...own, ...PHOTOS])].slice(0, design === "grid" ? 12 : 1);
  const photos = (await Promise.all(chosen.map(photoFile))).flatMap((p) => (p ? [p] : []));
  const size = LULU_READY ? await coverDimensions(pages).catch(() => coverSize(pages)) : coverSize(pages);
  return buildCover({ author, design, count: written.length, photos, ...size });
}

/* ---- Links the printer can open ------------------------------------------------------ */

const secret = () => process.env.BETTER_AUTH_SECRET || "";
const sign = (writerId: string, expires: number) => createHmac("sha256", secret()).update(`book:${writerId}:${expires}`).digest("base64url");

/**
 * A token that lets whoever holds it fetch one writer's book files for a
 * while: the printer has no account, so an order hands it links carrying
 * this. Signed with the server's secret, so it cannot be made up or altered.
 */
export function bookToken(writerId: string, hours = 72): string {
  const expires = Date.now() + hours * 3_600_000;
  return `${writerId}.${expires}.${sign(writerId, expires)}`;
}

/** The writer a token is for, or null if it is false or has run out. */
export function readBookToken(token: string): string | null {
  const [writerId, expires, mac] = token.split(".");
  if (!writerId || !mac || !secret() || !(Number(expires) > Date.now())) return null;
  const given = Buffer.from(mac);
  const real = Buffer.from(sign(writerId, Number(expires)));
  return given.length === real.length && timingSafeEqual(given, real) ? writerId : null;
}
