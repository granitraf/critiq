import { describe, expect, it } from "vitest";
import { toPrinterAddress } from "@/features/lulu/address";
import { countries, isCountry } from "@/features/lulu/countries";
import { POSTCODE_EXAMPLE, REGIONS, STATE_REQUIRED, TAX_ID, toRegion } from "@/features/lulu/places";

const toronto = {
  name: "Test Reader",
  country: "CA",
  street1: "100 Queen St W",
  street2: "",
  city: "Toronto",
  state: "ON",
  postcode: "M5H 2N2",
  phone: "416 392 2489",
  taxId: "",
};

describe("a delivery address", () => {
  it("becomes the printer's shape", () => {
    expect(toPrinterAddress(toronto)).toEqual({
      address: {
        name: "Test Reader",
        street1: "100 Queen St W",
        city: "Toronto",
        state_code: "ON",
        postcode: "M5H 2N2",
        country_code: "CA",
        phone_number: "416 392 2489",
      },
    });
  });

  it("takes a state by name, and refuses one that is not on the list", () => {
    expect(toPrinterAddress({ ...toronto, state: "ontario" })).toMatchObject({ address: { state_code: "ON" } });
    expect(toPrinterAddress({ ...toronto, state: "Québec" })).toMatchObject({ address: { state_code: "QC" } });
    expect(toPrinterAddress({ ...toronto, state: "Texas" })).toMatchObject({ field: "state" });
    expect(toPrinterAddress({ ...toronto, state: "" })).toMatchObject({ field: "state" });
  });

  it("leaves the state out where the printer does not want one, and keeps it as typed where there is no list", () => {
    const london = { ...toronto, country: "GB", state: "England", postcode: "E16 1ZE", city: "London" };
    expect(toPrinterAddress(london)).not.toHaveProperty("address.state_code");
    expect(toPrinterAddress({ ...toronto, country: "IT", state: "Roma", postcode: "00186", city: "Roma" })).toMatchObject({ address: { state_code: "Roma" } });
  });

  it("asks for a tax number only where customs do", () => {
    const rio = { ...toronto, country: "BR", state: "RJ", postcode: "20040-020", city: "Rio de Janeiro" };
    expect(toPrinterAddress(rio)).toMatchObject({ field: "taxId" });
    expect(toPrinterAddress({ ...rio, taxId: "123.456.789-09" })).toMatchObject({ address: { recipient_tax_id: "123.456.789-09" } });
    expect(toPrinterAddress({ ...toronto, taxId: "ignored" })).not.toHaveProperty("address.recipient_tax_id");
  });

  it("says which field is missing", () => {
    for (const field of ["name", "street1", "city", "postcode", "phone"] as const)
      expect(toPrinterAddress({ ...toronto, [field]: " " })).toMatchObject({ field });
    expect(toPrinterAddress({ ...toronto, country: "RU" })).toMatchObject({ field: "country" });
    expect(toPrinterAddress({ ...toronto, country: "zz" })).toMatchObject({ field: "country" });
  });

  it("cuts overlong and odd input down", () => {
    const out = toPrinterAddress({ ...toronto, street1: `  12   Long   ${"x".repeat(300)}`, street2: 42, city: ["Tor", "onto"] });
    expect(out).toMatchObject({ address: { street2: "42", city: "Tor,onto" } });
    expect("address" in out && out.address.street1.length).toBe(120);
  });
});

describe("what is known about each country", () => {
  it("only lists countries that can be chosen", () => {
    for (const code of [...STATE_REQUIRED, ...Object.keys(REGIONS), ...Object.keys(TAX_ID), ...Object.keys(POSTCODE_EXAMPLE)])
      expect(isCountry(code), code).toBe(true);
    expect(countries()).toHaveLength(208);
  });

  it("has a list only for countries that need a state, with no value twice", () => {
    for (const [country, list] of Object.entries(REGIONS)) {
      expect(STATE_REQUIRED.has(country), country).toBe(true);
      expect(new Set(list.map(([value]) => value)).size, country).toBe(list.length);
      for (const [value, label] of list) expect(toRegion(country, label), `${country} ${label}`).toBe(value);
    }
    expect(REGIONS.US).toHaveLength(62);
    expect(toRegion("CN", "Beijing")).toBe("北京市");
  });
});
