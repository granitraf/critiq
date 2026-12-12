/**
 * Lulu's Print API (https://api.lulu.com/docs/): the printer for the book.
 * Server only. Lulu prints a book from two PDFs (the pages and the cover),
 * posts it, and bills the account these keys belong to: the reader pays
 * critiq, and critiq pays Lulu.
 *
 * Keys come from Lulu's developer portal, "Client Keys & Secret":
 *   LULU_CLIENT_KEY, LULU_CLIENT_SECRET
 *   LULU_ENV: "sandbox" (the default; nothing is printed, test cards only,
 *     keys from developers.sandbox.lulu.com) or "production".
 */

const key = process.env.LULU_CLIENT_KEY;
const secret = process.env.LULU_CLIENT_SECRET;

/** Whether prices can be asked for and orders placed. */
export const LULU_READY = Boolean(key && secret);
export const LULU_SANDBOX = process.env.LULU_ENV !== "production";

const BASE = LULU_SANDBOX ? "https://api.sandbox.lulu.com" : "https://api.lulu.com";

/**
 * The book as Lulu makes it: A5 (5.83 x 8.27 in), full colour at standard
 * quality, paperback (perfect bound), 60# uncoated white paper, matte cover.
 * In Lulu's dotted format: trim.ink.quality.binding.paper.finish.
 */
export const BOOK_PACKAGE = "0583X0827.FC.STD.PB.060UW444.MXX";
/** A perfect-bound paperback needs at least this many pages; a shorter book is padded with blanks. */
export const MIN_PAGES = 32;

/** The speeds Lulu posts at, slowest first. Which of them a country has is asked each time (shippingOptions). */
export const SHIPPING_LEVELS = [
  { id: "MAIL", label: "Standard post" },
  { id: "PRIORITY_MAIL", label: "Priority post" },
  { id: "GROUND", label: "Ground courier" },
  { id: "EXPEDITED", label: "Expedited courier" },
  { id: "EXPRESS", label: "Express courier" },
] as const;
export type ShippingLevel = (typeof SHIPPING_LEVELS)[number]["id"];
export const toShippingLevel = (value: unknown): ShippingLevel => SHIPPING_LEVELS.find((l) => l.id === value)?.id ?? "MAIL";

/** Where a book goes, in Lulu's own field names. Made from the form by features/lulu/address.ts. */
export type LuluAddress = {
  name?: string;
  street1: string;
  street2?: string;
  city: string;
  /** Needed for some countries (US, CA, AU, JP…): see features/lulu/places.ts. */
  state_code?: string;
  postcode: string;
  /** Two letters: "US", "GB". */
  country_code: string;
  /** The carriers ask for one. */
  phone_number: string;
  /** Needed by customs in a few countries (BR, MX, AR, CL, PE). */
  recipient_tax_id?: string;
};

/** Something Lulu said no to, in words fit to show. */
export class LuluError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** The address field Lulu found fault with ("postcode", "state"), if it named one. */
    readonly field?: string,
  ) {
    super(message);
  }
}

let token: { value: string; expires: number } | null = null;

/** A bearer token, asked for with the keys and reused until shortly before it runs out. */
async function accessToken(): Promise<string> {
  if (!LULU_READY) throw new LuluError("Lulu's keys are not set.", 0);
  if (token && token.expires > Date.now()) return token.value;
  const res = await fetch(`${BASE}/auth/realms/glasstree/protocol/openid-connect/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Authorization: `Basic ${Buffer.from(`${key}:${secret}`).toString("base64")}` },
    body: "grant_type=client_credentials",
    cache: "no-store",
  });
  if (!res.ok) throw new LuluError(res.status === 401 ? "Lulu did not accept the keys." : "Lulu could not be reached.", res.status);
  const body = (await res.json()) as { access_token: string; expires_in: number };
  token = { value: body.access_token, expires: Date.now() + Math.max(30, body.expires_in - 60) * 1000 };
  return token.value;
}

async function lulu<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const send = async () =>
    fetch(`${BASE}${path}`, {
      method: init.method ?? "GET",
      headers: { Authorization: `Bearer ${await accessToken()}`, "Content-Type": "application/json" },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      cache: "no-store",
    });
  let res = await send();
  if (res.status === 401) {
    // The token ran out early: ask for a fresh one, once.
    token = null;
    res = await send();
  }
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new LuluError(explain(body, res.status), res.status, faultyField(body));
  }
  return (await res.json()) as T;
}

/** The address field named in Lulu's complaint: {"shipping_address":{"detail":{"errors":[{"path":"postcode",…}]}}}. */
function faultyField(body: unknown): string | undefined {
  const errors = (body as { shipping_address?: { detail?: { errors?: { path?: unknown }[] } } } | null)?.shipping_address?.detail?.errors;
  const path = Array.isArray(errors) ? errors[0]?.path : undefined;
  return typeof path === "string" ? path : undefined;
}

/** Lulu's errors come as nested lists of messages by field; this picks out the first few. */
function explain(body: unknown, status: number): string {
  if (status === 429) return "Too many requests to the printer just now. Try again in a minute.";
  // A fault in the address comes with a sentence of its own: use that.
  const address = (body as { shipping_address?: { detail?: { errors?: { message?: unknown; path?: unknown }[] } } } | null)?.shipping_address?.detail?.errors;
  if (Array.isArray(address) && typeof address[0]?.message === "string") {
    const { message, path } = address[0];
    if (path === "state" && /is required/.test(message)) return "Add the state or region.";
    if (path === "recipient_tax_id" && /is required/.test(message)) return "Customs there ask for the recipient’s tax number.";
    return message.length > 240 ? `${message.slice(0, 240)}…` : message;
  }
  const found: string[] = [];
  const walk = (value: unknown, field?: string) => {
    if (found.length >= 3) return;
    if (typeof value === "string") found.push(field && !/^(detail|errors|non_field_errors|\d+)$/.test(field) ? `${field.replace(/_/g, " ")}: ${value}` : value);
    else if (Array.isArray(value)) value.forEach((v) => walk(v, field));
    else if (value && typeof value === "object") Object.entries(value).forEach(([k, v]) => walk(v, k));
  };
  walk(body);
  return found.length ? found.join(" ") : "The printer could not answer that.";
}

type Cost = { total_cost_excl_tax: string; total_cost_incl_tax: string; total_tax: string };

export type Quote = {
  currency: string;
  /** Printing, before tax. */
  printing: string;
  shipping: string;
  /** Lulu's handling fee, before tax. */
  handling: string;
  tax: string;
  total: string;
};

/** What one or more copies cost to print and deliver to an address. Nothing is ordered. */
export async function quoteBook(input: { pages: number; quantity?: number; address: LuluAddress; shipping: ShippingLevel }): Promise<Quote> {
  const cost = await lulu<{
    currency: string;
    line_item_costs: { total_cost_excl_discounts?: string; total_cost_excl_tax: string }[];
    shipping_cost: Cost;
    fulfillment_cost?: Cost;
    total_tax: string;
    total_cost_incl_tax: string;
  }>("/print-job-cost-calculations/", {
    method: "POST",
    body: {
      line_items: [{ pod_package_id: BOOK_PACKAGE, page_count: Math.max(MIN_PAGES, input.pages), quantity: input.quantity ?? 1 }],
      shipping_address: input.address,
      shipping_option: input.shipping,
    },
  });
  const printing = cost.line_item_costs.reduce((sum, line) => sum + Number(line.total_cost_excl_tax), 0);
  return {
    currency: cost.currency,
    printing: printing.toFixed(2),
    shipping: cost.shipping_cost.total_cost_excl_tax,
    handling: cost.fulfillment_cost?.total_cost_excl_tax ?? "0.00",
    tax: cost.total_tax,
    total: cost.total_cost_incl_tax,
  };
}

export type ShippingOption = {
  level: ShippingLevel;
  /** "FedEx International Priority". */
  carrier: string;
  /** When it should arrive, earliest and latest: "2026-12-28". Printing time is included. */
  from: string;
  to: string;
};

/** The ways a book of this many pages can be sent to an address, slowest first. Different countries have different ones. */
export async function shippingOptions(input: { pages: number; address: LuluAddress }): Promise<ShippingOption[]> {
  const a = input.address;
  const found = await lulu<{ level: string; carrier_service_name?: string; min_delivery_date?: string; max_delivery_date?: string; is_active?: boolean }[]>(
    "/shipping-options/",
    {
      method: "POST",
      body: {
        line_items: [{ pod_package_id: BOOK_PACKAGE, page_count: Math.max(MIN_PAGES, input.pages), quantity: 1 }],
        shipping_address: {
          street1: a.street1,
          city: a.city,
          postcode: a.postcode,
          country: a.country_code,
          ...(a.state_code ? { state_code: a.state_code } : {}),
        },
      },
    },
  );
  const order = SHIPPING_LEVELS.map((l) => l.id as string);
  const seen = new Set<string>();
  return found
    .filter((o) => o.is_active !== false && order.includes(o.level) && !seen.has(o.level) && seen.add(o.level))
    .sort((x, y) => order.indexOf(x.level) - order.indexOf(y.level))
    .map((o) => ({ level: o.level as ShippingLevel, carrier: o.carrier_service_name ?? "", from: o.min_delivery_date ?? "", to: o.max_delivery_date ?? "" }));
}

export type PrintJob = { id: number; status: { name: string; message?: string }; external_id?: string };

/**
 * Sends a book to be printed and posted. Lulu fetches the two PDFs from the
 * addresses given, so they must be reachable from the internet. Lulu then
 * bills the account the keys belong to, so this must only ever be called
 * once the reader's own payment has gone through.
 */
export async function createPrintJob(input: {
  /** Our own order number, to find the job again. */
  orderId: string;
  title: string;
  interiorUrl: string;
  coverUrl: string;
  quantity?: number;
  address: LuluAddress & { name: string };
  shipping: ShippingLevel;
  /** Who Lulu writes to about the job: the shop's address, not the reader's. */
  contactEmail: string;
}): Promise<PrintJob> {
  return lulu<PrintJob>("/print-jobs/", {
    method: "POST",
    body: {
      contact_email: input.contactEmail,
      external_id: input.orderId,
      line_items: [
        {
          external_id: input.orderId,
          title: input.title,
          quantity: input.quantity ?? 1,
          printable_normalization: {
            pod_package_id: BOOK_PACKAGE,
            interior: { source_url: input.interiorUrl },
            cover: { source_url: input.coverUrl },
          },
        },
      ],
      shipping_address: input.address,
      shipping_level: input.shipping,
    },
  });
}

/** How a print job is getting on: CREATED, UNPAID, IN_PRODUCTION, SHIPPED… */
export async function getPrintJob(id: number): Promise<PrintJob> {
  return lulu<PrintJob>(`/print-jobs/${id}/`);
}

/** The size of the cover sheet (back, spine and front, with bleed) for a book of this many pages, in points. */
export async function coverDimensions(pages: number): Promise<{ width: number; height: number }> {
  const size = await lulu<{ width: string; height: string }>("/cover-dimensions/", {
    method: "POST",
    body: { pod_package_id: BOOK_PACKAGE, interior_page_count: Math.max(MIN_PAGES, pages), unit: "pt" },
  });
  return { width: Number(size.width), height: Number(size.height) };
}
