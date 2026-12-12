/**
 * What "today" is, as the server sees it. Server only.
 *
 * The time is read once per visit, never when the site is built, so a page
 * made yesterday can never show yesterday's photo.
 */
import { connection } from "next/server";
import { dayKey, dayNumber, msUntilNextDay, photoForDay, photoNumberForDay, PHOTOS } from "./daily";

export async function getToday() {
  await connection();
  const now = Date.now();
  const day = dayNumber(now);
  return {
    /** The moment this visit was answered. */
    now,
    /** "2026-12-10": what today's piece is filed under. */
    key: dayKey(now),
    photo: photoForDay(day),
    /** Today's place in the run of photos, from 1. */
    number: photoNumberForDay(day),
    total: PHOTOS.length,
    msLeft: msUntilNextDay(now),
  };
}
