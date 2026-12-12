/**
 * The countries a book can be posted to (the 208 Lulu delivers to, asked
 * December 2026), for the address form: ISO two-letter
 * codes (what the printer asks for), named in English and sorted by name.
 * Built on the server and handed to the form, so the names are the same in
 * the page as sent and in the browser.
 */
const CODES =
  "AD AE AG AI AL AM AO AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BW BZ CA CC CD CG CH CI CK CL CM CN CO CR CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG ER ES ET FI FJ FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GR GT GU GY HK HN HR HT HU ID IE IL IM IN IQ IS IT JE JM JO JP KE KG KH KN KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NZ OM PA PE PF PG PH PK PL PR PS PT PW PY QA RE RO RS RW SA SC SE SG SI SK SM SN SR SV SX SZ TC TD TG TH TL TN TO TR TT TW TZ UG US UY UZ VA VC VG VI VN VU WF WS YT ZA ZM ZW".split(
    " ",
  );

export type Country = { code: string; name: string };

export function countries(): Country[] {
  const names = new Intl.DisplayNames(["en"], { type: "region" });
  return CODES.map((code) => ({ code, name: names.of(code) ?? code })).sort((a, b) => a.name.localeCompare(b.name, "en"));
}

export const isCountry = (code: string) => CODES.includes(code);
