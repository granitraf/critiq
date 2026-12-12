"use server";

import { bookStats } from "@/features/book/book";
import { listDocuments } from "@/features/documents/store";
import { isCountry } from "./countries";
import { getCurrentUser, getSession } from "@/server/current-user";
import { LULU_READY, LuluError, quoteBook, toShippingLevel, type Quote } from "@/server/lulu";

/** `values` is what was typed, handed back so the form keeps it after asking. */
export type QuoteState = { error?: string; quote?: Quote; pages?: number; values?: Record<string, string> };

const field = (form: FormData, name: string, max = 120) =>
  String(form.get(name) ?? "")
    .trim()
    .slice(0, max);

/** What a printed copy of the writer's book, as it stands, would cost delivered to the address given. Orders nothing. */
export async function quoteAction(_: QuoteState, form: FormData): Promise<QuoteState> {
  const values = Object.fromEntries(["street1", "city", "state", "postcode", "country", "phone", "shipping"].map((name) => [name, field(form, name)]));
  if (!(await getSession())) return { values, error: "Sign in to price your book." };
  if (!LULU_READY) return { values, error: "Ordering is not set up yet." };

  const address = {
    street1: field(form, "street1"),
    city: field(form, "city"),
    state_code: field(form, "state", 3).toUpperCase() || undefined,
    postcode: field(form, "postcode", 16),
    country_code: field(form, "country", 2).toUpperCase(),
    phone_number: field(form, "phone", 24),
  };
  if (!address.street1 || !address.city || !address.postcode || !isCountry(address.country_code) || !address.phone_number) {
    return { values, error: "Fill in the street, city, postcode, country and a phone number." };
  }

  const docs = await listDocuments((await getCurrentUser()).id);
  const written = docs.filter((d) => d.gameDay && d.words > 0);
  const { pages } = bookStats(written.map((d) => ({ gameDay: d.gameDay!, words: d.words, chars: d.chars, pastedPct: d.pastedPct })));
  try {
    return { values, quote: await quoteBook({ pages, address, shipping: toShippingLevel(form.get("shipping")) }), pages };
  } catch (err) {
    if (err instanceof LuluError) return { values, error: err.message };
    throw err;
  }
}
