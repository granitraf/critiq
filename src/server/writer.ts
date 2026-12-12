/**
 * Who is writing, without accounts: each browser gets a random id in a
 * cookie the first time it visits (src/proxy.ts hands it out), and that id
 * is its user. Clearing cookies, or using another browser or device, starts
 * a new writer.
 *
 * The id is long and random because it is the only key to a writer's
 * pieces: anyone holding it can edit them. Pure: no Next, no database, so
 * both the proxy and the tests can use it.
 */

export const WRITER_COOKIE = "critiq_writer";

/** Browsers keep a cookie for at most 400 days. */
export const WRITER_COOKIE_MAX_AGE = 400 * 24 * 60 * 60;

/** 24 random bytes, written as 32 URL-safe characters. */
const ID_PATTERN = /^[A-Za-z0-9_-]{32}$/;

export const isWriterId = (value: unknown): value is string => typeof value === "string" && ID_PATTERN.test(value);

export function newWriterId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

/**
 * The cookie can't be read by scripts on the page (httpOnly), is only sent to
 * this site from its own pages and from links followed to it (lax), and over
 * https only when the site is served over https.
 */
export function writerCookieOptions(https: boolean) {
  return { httpOnly: true, sameSite: "lax" as const, secure: https, path: "/", maxAge: WRITER_COOKIE_MAX_AGE };
}
