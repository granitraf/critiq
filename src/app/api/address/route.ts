import type { NextRequest } from "next/server";
import { isCountry } from "@/features/lulu/countries";
import { toRegion } from "@/features/lulu/places";
import { getSession } from "@/server/current-user";

/**
 * Likely addresses for what has been typed so far, for the delivery form.
 *   /api/address?q=100+queen+st&country=CA&session=…   suggestions
 *   /api/address?place=<id>&country=CA&session=…       the parts of one picked suggestion
 *
 * With GOOGLE_PLACES_API_KEY set these come from Google's Places API (New).
 * Its suggestions carry only an id, so picking one asks for its parts in a
 * second call; `session` ties the typing and the pick together, which is how
 * Google bills them as one lookup. Without the key, or if Google fails,
 * suggestions come from Photon (photon.komoot.io), a free search over
 * OpenStreetMap, which sends the parts with each suggestion.
 *
 * Only the typed text and the country leave this server: nothing about who
 * is asking, and the key never reaches the browser. Signed-in writers only,
 * so this cannot be used as an open relay. If every lookup is down the form
 * simply has no suggestions; the address can always be typed in full.
 */

const GOOGLE_KEY = process.env.GOOGLE_PLACES_API_KEY ?? "";

/** Countries that write the house number before the street. Elsewhere it follows. */
const NUMBER_FIRST = new Set("US CA GB IE AU NZ IN ZA SG HK MY PH FR LU JM KE NG".split(" "));

export type AddressParts = { street1: string; city: string; state: string; postcode: string };
/** A suggestion either carries its parts (Photon) or the id to ask for them with (Google). */
export type AddressSuggestion = { label: string; placeId?: string } & Partial<AddressParts>;

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
const street = (country: string, number: string, name: string) => (!number ? name : NUMBER_FIRST.has(country) ? `${number} ${name}` : `${name} ${number}`);
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

/**
 * How many lookups one account may make: enough to fill in an address many
 * times over, far too few to run up a bill. Counted in memory, so each
 * running copy of the server keeps its own count; the hard ceiling is the
 * daily quota set on the key at Google.
 */
const PER_MINUTE = 40;
const PER_DAY = 300;
const used = new Map<string, { minute: number; minuteCount: number; day: number; dayCount: number }>();

function allowed(userId: string): boolean {
  const now = Date.now();
  const minute = Math.floor(now / 60_000);
  const day = Math.floor(now / 86_400_000);
  if (used.size > 5000) used.clear();
  const u = used.get(userId) ?? { minute, minuteCount: 0, day, dayCount: 0 };
  if (u.minute !== minute) Object.assign(u, { minute, minuteCount: 0 });
  if (u.day !== day) Object.assign(u, { day, dayCount: 0 });
  u.minuteCount++;
  u.dayCount++;
  used.set(userId, u);
  return u.minuteCount <= PER_MINUTE && u.dayCount <= PER_DAY;
}

export async function GET(request: NextRequest) {
  const account = await getSession();
  if (!account) return json({ suggestions: [] }, 401);
  if (!allowed(account.user.id)) return json({ suggestions: [], parts: null }, 429);
  const query = request.nextUrl.searchParams;
  const country = (query.get("country") ?? "").toUpperCase();
  if (!isCountry(country)) return json({ suggestions: [] });
  const session = /^[A-Za-z0-9-]{8,64}$/.test(query.get("session") ?? "") ? query.get("session")! : "";

  const place = query.get("place");
  if (place !== null) {
    if (!GOOGLE_KEY || !/^[A-Za-z0-9_-]{10,300}$/.test(place)) return json({ parts: null });
    return json({ parts: await googleParts(place, country, session).catch(() => null) });
  }

  const q = (query.get("q") ?? "").trim().slice(0, 120);
  if (q.length < 3) return json({ suggestions: [] });
  const fromGoogle = GOOGLE_KEY ? await googleSuggestions(q, country, session).catch(() => null) : null;
  return json({ suggestions: fromGoogle ?? (await photonSuggestions(q, country).catch(() => [])) });
}

/* ---- Google Places API (New) -------------------------------------------------------- */

/** Up to five addresses in the country. Null if Google would not answer, so the other lookup is tried. */
async function googleSuggestions(q: string, country: string, session: string): Promise<AddressSuggestion[] | null> {
  const res = await fetch("https://places.googleapis.com/v1/places:autocomplete", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Goog-Api-Key": GOOGLE_KEY },
    body: JSON.stringify({
      input: q,
      includedRegionCodes: [country.toLowerCase()],
      // Places a parcel can be sent to: not towns, shops or stations.
      includedPrimaryTypes: ["street_address", "premise", "subpremise", "route"],
      languageCode: "en",
      ...(session ? { sessionToken: session } : {}),
    }),
    signal: AbortSignal.timeout(4000),
    cache: "no-store",
  });
  if (!res.ok) return null;
  const body = (await res.json()) as { suggestions?: { placePrediction?: { placeId?: unknown; text?: { text?: unknown } } }[] };
  return (body.suggestions ?? [])
    .flatMap((s) => {
      const placeId = text(s.placePrediction?.placeId);
      const label = text(s.placePrediction?.text?.text);
      return placeId && label ? [{ label, placeId }] : [];
    })
    .slice(0, 5);
}

/** The street, city, state and postcode of a picked suggestion. */
async function googleParts(placeId: string, country: string, session: string): Promise<AddressParts | null> {
  const url = new URL(`https://places.googleapis.com/v1/places/${placeId}`);
  url.searchParams.set("languageCode", "en");
  if (session) url.searchParams.set("sessionToken", session);
  const res = await fetch(url, {
    headers: { "X-Goog-Api-Key": GOOGLE_KEY, "X-Goog-FieldMask": "addressComponents" },
    signal: AbortSignal.timeout(4000),
    cache: "no-store",
  });
  if (!res.ok) return null;
  const parts = ((await res.json()) as { addressComponents?: { longText?: unknown; shortText?: unknown; types?: unknown }[] }).addressComponents ?? [];
  const find = (...types: string[]) => {
    for (const type of types) {
      const part = parts.find((p) => Array.isArray(p.types) && p.types.includes(type));
      if (part) return { long: text(part.longText), short: text(part.shortText) };
    }
    return { long: "", short: "" };
  };
  if (find("country").short.toUpperCase() !== country) return null;
  const region = find("administrative_area_level_1");
  return {
    street1: street(country, find("street_number").long, find("route").long),
    city: find("locality", "postal_town", "sublocality_level_1", "administrative_area_level_3", "administrative_area_level_2").long,
    // As the form wants it: a value from the country's list (by code, then by name), or the name as it is.
    state: toRegion(country, region.short) || toRegion(country, region.long),
    postcode: find("postal_code").long,
  };
}

/* ---- Photon, over OpenStreetMap: the fallback ---------------------------------------- */

async function photonSuggestions(q: string, country: string): Promise<AddressSuggestion[]> {
  const url = new URL("https://photon.komoot.io/api/");
  url.searchParams.set("q", q);
  url.searchParams.set("limit", "8");
  url.searchParams.set("lang", "en");
  url.searchParams.set("countrycode", country);
  url.searchParams.append("layer", "house");
  url.searchParams.append("layer", "street");
  const res = await fetch(url, { signal: AbortSignal.timeout(4000), cache: "no-store", headers: { "User-Agent": "address-form-lookup" } });
  if (!res.ok) return [];
  const places = ((await res.json()) as { features?: { properties?: Record<string, unknown> }[] }).features ?? [];

  const seen = new Set<string>();
  const suggestions: AddressSuggestion[] = [];
  for (const place of places) {
    const p = place.properties ?? {};
    if (text(p.countrycode).toUpperCase() !== country) continue;
    const road = text(p.street) || (p.type === "street" ? text(p.name) : "");
    const city = text(p.city) || text(p.town) || text(p.village) || text(p.district) || text(p.county);
    if (!road || !city) continue;
    const street1 = street(country, text(p.housenumber), road);
    const stateName = text(p.state);
    const postcode = text(p.postcode);
    const label = [street1, city, [stateName, postcode].filter(Boolean).join(" ")].filter(Boolean).join(", ");
    if (seen.has(label)) continue;
    seen.add(label);
    suggestions.push({ label, street1, city, state: toRegion(country, stateName), postcode });
    if (suggestions.length === 5) break;
  }
  return suggestions;
}
