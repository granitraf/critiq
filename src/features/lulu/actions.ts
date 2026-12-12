"use server";

import { interiorPdf } from "@/features/book/files.server";
import { toPrinterAddress, type AddressField, type AddressInput } from "./address";
import { bookPrice } from "./price";
import { getCurrentUser, getSession } from "@/server/current-user";
import { LULU_READY, LuluError, quoteBook, SHIPPING_LEVELS, shippingOptions, type ShippingLevel } from "@/server/lulu";

/** One way the book can be sent, with what a copy costs delivered that way. */
export type DeliveryOption = {
  level: ShippingLevel;
  label: string;
  carrier: string;
  /** Expected arrival, earliest and latest ("2026-12-28"), or "" if the printer did not say. */
  from: string;
  to: string;
  price: string;
  currency: string;
};

export type DeliveryState = { error?: string; field?: AddressField; options?: DeliveryOption[]; pages?: number };

/** Lulu names the field it dislikes; this is the form's name for it. */
const FIELDS: Record<string, AddressField> = {
  postcode: "postcode",
  state: "state",
  state_code: "state",
  city: "city",
  street1: "street1",
  street2: "street2",
  phone_number: "phone",
  recipient_tax_id: "taxId",
  country_code: "country",
  name: "name",
};

/**
 * The ways the writer's book, as it stands, can be sent to an address, each
 * with its price delivered. Only the speeds the printer really offers there
 * come back. Orders nothing, and only prices go to the page: what the
 * printer charges stays on the server.
 */
export async function deliveryAction(input: AddressInput): Promise<DeliveryState> {
  if (!(await getSession())) return { error: "Sign in to price your book." };
  if (!LULU_READY) return { error: "Ordering is not set up yet." };
  const checked = toPrinterAddress(input ?? {});
  if ("error" in checked) return checked;
  const { address } = checked;

  // Priced on the pages the book really comes to once it is laid out, not an estimate.
  const { pages } = await interiorPdf((await getCurrentUser()).id);
  try {
    const ways = await shippingOptions({ pages, address });
    if (!ways.length) return { error: "The printer does not deliver to that address.", field: "country" };
    // The address is checked by the printer here, so a wrong postcode or state fails every speed alike.
    const quotes = await Promise.allSettled(ways.map((way) => quoteBook({ pages, address, shipping: way.level })));
    const options = ways.flatMap((way, index): DeliveryOption[] => {
      const quote = quotes[index];
      if (quote.status !== "fulfilled") return [];
      const label = SHIPPING_LEVELS.find((l) => l.id === way.level)!.label;
      return [
        { level: way.level, label, carrier: way.carrier, from: way.from, to: way.to, price: bookPrice(quote.value.total), currency: quote.value.currency },
      ];
    });
    if (options.length) return { options, pages };
    const refused = quotes.find((q) => q.status === "rejected")?.reason;
    throw refused instanceof LuluError ? refused : new LuluError("The printer could not price that address.", 0);
  } catch (err) {
    if (err instanceof LuluError) return { error: err.message, field: err.field ? FIELDS[err.field] : undefined };
    throw err;
  }
}
