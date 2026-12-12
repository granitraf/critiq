/**
 * The daily game: one photo a day, the same for everyone.
 *
 * Pure functions (time in, photo out) so they can be tested and so the
 * server alone decides what "today" is.
 */
import photos from "./photos.json";

export type GamePhoto = {
  id: string;
  /** Path of the file under /public. */
  src: string;
  /** The photographer, and the photo's original page. */
  author: string;
  source: string;
  /**
   * Words for what is in the photo and what it feels like. The game checks
   * a piece against these to see whether the photo made it into the writing.
   * Single lower-case words; edit them freely in photos.json.
   */
  keywords?: string[];
};

export const PHOTOS: GamePhoto[] = photos;

const DAY_MS = 86_400_000;

/**
 * The game day changes at midnight Eastern Time (New York, daylight saving
 * included): one instant for the whole world, so everybody is writing about
 * the same photo at the same time. (The home page shows a countdown, so
 * nobody has to work out when that is for them.)
 */
export const GAME_TIME_ZONE = "America/New_York";

const EASTERN = new Intl.DateTimeFormat("en-US", {
  timeZone: GAME_TIME_ZONE,
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "numeric",
  minute: "numeric",
  second: "numeric",
  hourCycle: "h23",
});

/** The date and time on a New York clock at `now`. */
function eastern(now: number) {
  const part: Record<string, number> = {};
  for (const p of EASTERN.formatToParts(now)) if (p.type !== "literal") part[p.type] = Number(p.value);
  return { year: part.year, month: part.month, day: part.day, hour: part.hour % 24, minute: part.minute, second: part.second };
}

/** Days since 1 Jan 1970, counted by the calendar in New York. */
export function dayNumber(now: number): number {
  const t = eastern(now);
  return Date.UTC(t.year, t.month - 1, t.day) / DAY_MS;
}

/** The day as text, "2026-12-10". This is what a piece is filed under. */
export const dayKey = (now: number) => new Date(dayNumber(now) * DAY_MS).toISOString().slice(0, 10);

/** How long until the next midnight in New York. */
export function msUntilNextDay(now: number): number {
  const t = eastern(now);
  const sinceMidnight = ((t.hour * 60 + t.minute) * 60 + t.second) * 1000 + (((now % 1000) + 1000) % 1000);
  let next = now - sinceMidnight + DAY_MS;
  // On the two days a year the clocks change, the day is 23 or 25 hours long: land on the real midnight.
  const at = eastern(next).hour;
  if (at === 23) next += 3_600_000;
  else if (at === 1) next -= 3_600_000;
  return next - now;
}

/** A fixed shuffle of the list, so the photos do not come up in file order. */
function shuffledOrder(count: number, seed: number): number[] {
  let state = seed >>> 0;
  const random = () => {
    // mulberry32
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const order = Array.from({ length: count }, (_, i) => i);
  for (let i = count - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

const ORDER = shuffledOrder(PHOTOS.length, 20261210);

/**
 * The photo for a given day. Every photo is used once before any repeats.
 * A piece remembers its own photo, so changing the list later never changes
 * what an old piece was written about.
 */
export function photoForDay(day: number): GamePhoto {
  const n = PHOTOS.length;
  return PHOTOS[ORDER[((day % n) + n) % n]];
}

export const todaysPhoto = (now: number) => photoForDay(dayNumber(now));

/** Where a day falls in the run of photos, counted from 1 ("no. 37 of 194"). */
export function photoNumberForDay(day: number): number {
  const n = PHOTOS.length;
  return (((day % n) + n) % n) + 1;
}

/** The small copy of a photo, for lists. */
export const thumbSrc = (photo: GamePhoto) => photo.src.replace("/photos/", "/photos/thumb/");

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * A game day ("2026-12-10") as a short date, "Thu 10 Dec 2026". Written out
 * by hand so the server and every browser produce exactly the same text.
 */
export function formatGameDay(key: string): string {
  const date = new Date(`${key}T00:00:00Z`);
  return `${WEEKDAYS[date.getUTCDay()]} ${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

/** A game day as it is printed at the foot of a book page: "Thu Dec 10". */
export function formatFolio(key: string): string {
  const date = new Date(`${key}T00:00:00Z`);
  return `${WEEKDAYS[date.getUTCDay()]} ${MONTHS[date.getUTCMonth()]} ${date.getUTCDate()}`;
}

export function getPhoto(id: string | null | undefined): GamePhoto | null {
  return (id && PHOTOS.find((p) => p.id === id)) || null;
}
