/**
 * A delivery address as the buyer fills it in, and as the printer wants it.
 * One shape for both pricing a book and ordering it, so what was priced is
 * exactly what gets sent. Pure: tests/address.test.ts checks it.
 */
import { isCountry } from "./countries";
import { REGIONS, regionLabel, STATE_REQUIRED, TAX_ID, toRegion } from "./places";

/** The form's fields. All text, as typed. */
export type AddressInput = {
  name: string;
  country: string;
  street1: string;
  street2: string;
  city: string;
  state: string;
  postcode: string;
  phone: string;
  taxId: string;
};

export const EMPTY_ADDRESS: AddressInput = { name: "", country: "US", street1: "", street2: "", city: "", state: "", postcode: "", phone: "", taxId: "" };

/** The address in the printer's own field names (src/server/lulu.ts). */
export type PrinterAddress = {
  name: string;
  street1: string;
  street2?: string;
  city: string;
  state_code?: string;
  postcode: string;
  country_code: string;
  phone_number: string;
  recipient_tax_id?: string;
};

export type AddressField = keyof AddressInput;

const clean = (value: unknown, max: number) =>
  String(value ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

/**
 * Checks what was typed and turns it into the printer's shape, or says what
 * is missing and in which field. Whatever arrives is treated as untrusted:
 * every field is cut to length, and the country and state must be ones the
 * printer takes.
 */
export function toPrinterAddress(input: Partial<Record<AddressField, unknown>>): { address: PrinterAddress } | { error: string; field: AddressField } {
  const country = clean(input.country, 2).toUpperCase();
  if (!isCountry(country)) return { error: "Choose the country the book is going to.", field: "country" };
  const name = clean(input.name, 80);
  if (name.length < 2) return { error: "Add the name of the person the book is for.", field: "name" };
  const street1 = clean(input.street1, 120);
  if (!street1) return { error: "Add the street address.", field: "street1" };
  const city = clean(input.city, 80);
  if (!city) return { error: "Add the city or town.", field: "city" };

  let state: string | undefined;
  if (STATE_REQUIRED.has(country)) {
    state = toRegion(country, clean(input.state, 40));
    if (!state) return { error: `${REGIONS[country] ? "Choose" : "Add"} the ${regionLabel(country).toLowerCase()}.`, field: "state" };
  }
  const postcode = clean(input.postcode, 16);
  if (!postcode) return { error: "Add the postcode.", field: "postcode" };
  const phone = clean(input.phone, 24);
  if (phone.replace(/\D/g, "").length < 6) return { error: "Add a phone number: the carrier asks for one.", field: "phone" };
  let taxId: string | undefined;
  if (TAX_ID[country]) {
    taxId = clean(input.taxId, 32);
    if (!taxId) return { error: `Customs there ask for the recipient’s tax number (${TAX_ID[country]}).`, field: "taxId" };
  }
  const street2 = clean(input.street2, 120);

  return {
    address: {
      name,
      street1,
      ...(street2 ? { street2 } : {}),
      city,
      ...(state ? { state_code: state } : {}),
      postcode,
      country_code: country,
      phone_number: phone,
      ...(taxId ? { recipient_tax_id: taxId } : {}),
    },
  };
}
