"use client";

import { useId, useRef, useState, useTransition } from "react";
import type { AddressParts, AddressSuggestion } from "@/app/api/address/route";
import { deliveryAction, type DeliveryState } from "./actions";
import { EMPTY_ADDRESS, type AddressField, type AddressInput } from "./address";
import { POSTCODE_EXAMPLE, REGIONS, regionLabel, STATE_REQUIRED, TAX_ID } from "./places";

/** "28 Dec" from "2026-12-28". */
const day = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const arrival = (from: string, to: string) => (!from || !to ? "" : from === to ? `Expected about ${day(to)}` : `Expected ${day(from)} to ${day(to)}`);

/**
 * Step four of the book builder: where the book goes, and what a copy costs
 * delivered there. Country first, because everything else follows from it:
 * whether a state is asked for (and the list to pick it from), whether
 * customs want a tax number, and which delivery speeds exist. The street
 * suggests likely addresses as it is typed (/api/address) and fills in the
 * rest when one is picked.
 *
 * "See delivery options" asks the printer, and each speed it really offers
 * for that address comes back with its price. Changing the address clears
 * the prices, so a price on screen always belongs to the address on screen.
 * The fields keep what was typed however often the price is asked for.
 */
export function DeliveryForm({ countries, minPages, sandbox }: { countries: { code: string; name: string }[]; minPages: number; sandbox: boolean }) {
  const id = useId();
  const [address, setAddress] = useState<AddressInput>(EMPTY_ADDRESS);
  const [result, setResult] = useState<DeliveryState>({});
  const [level, setLevel] = useState("");
  const [pending, startTransition] = useTransition();

  const [suggestions, setSuggestions] = useState<AddressSuggestion[]>([]);
  const [active, setActive] = useState(-1);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lookup = useRef<AbortController | null>(null);
  /** Ties one spell of typing to the pick that ends it (see /api/address). Made on the first keystroke, dropped on a pick. */
  const session = useRef("");

  const country = address.country;
  const regions = REGIONS[country];
  const needsState = STATE_REQUIRED.has(country);
  const taxName = TAX_ID[country];
  const options = result.options ?? [];
  const chosen = options.find((o) => o.level === level) ?? options[0];

  const set = (field: AddressField, value: string) => {
    setAddress((a) => ({ ...a, [field]: value, ...(field === "country" ? { state: "", taxId: "" } : {}) }));
    // What was priced no longer matches what is typed.
    setResult({});
  };

  const stopLookup = () => {
    if (timer.current) clearTimeout(timer.current);
    lookup.current?.abort();
    setSuggestions([]);
    setActive(-1);
  };

  const typeStreet = (value: string) => {
    set("street1", value);
    if (timer.current) clearTimeout(timer.current);
    lookup.current?.abort();
    if (value.trim().length < 3) return setSuggestions([]);
    timer.current = setTimeout(async () => {
      const control = new AbortController();
      lookup.current = control;
      try {
        session.current ||= crypto.randomUUID();
        const res = await fetch(`/api/address?q=${encodeURIComponent(value)}&country=${country}&session=${session.current}`, { signal: control.signal });
        const found = res.ok ? ((await res.json()) as { suggestions: AddressSuggestion[] }).suggestions : [];
        if (!control.signal.aborted) {
          setSuggestions(found);
          setActive(-1);
        }
      } catch {
        // Typed on, or the lookup is down: no suggestions.
      }
    }, 250);
  };

  const fill = (parts: Partial<AddressParts>) => {
    setAddress((a) => ({
      ...a,
      street1: parts.street1 || a.street1,
      city: parts.city || a.city,
      postcode: parts.postcode || a.postcode,
      state: parts.state || a.state,
    }));
    setResult({});
  };

  const pick = async (s: AddressSuggestion) => {
    stopLookup();
    const token = session.current;
    session.current = "";
    if (!s.placeId) return fill(s);
    // Where an address has no street name and number (Japan), the street stays as it was typed.
    try {
      const res = await fetch(`/api/address?place=${encodeURIComponent(s.placeId)}&country=${country}&session=${token}`);
      const parts = res.ok ? ((await res.json()) as { parts: AddressParts | null }).parts : null;
      if (parts) fill(parts);
    } catch {
      // The rest can be typed.
    }
  };

  const ask = () => {
    stopLookup();
    startTransition(async () => {
      const next = await deliveryAction(address);
      setResult(next);
      setLevel(next.options?.[0]?.level ?? "");
      if (next.field) document.getElementById(`${id}-${next.field}`)?.focus();
    });
  };

  const field = (name: AddressField) => ({
    id: `${id}-${name}`,
    name,
    value: address[name],
    "aria-invalid": result.field === name ? true : undefined,
    className: "line-field mt-1 text-[1.2rem]",
  });
  const typed = (name: AddressField) => ({
    ...field(name),
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => set(name, e.target.value),
  });
  const open = suggestions.length > 0;

  return (
    <form
      className="mt-6 space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        ask();
      }}
    >
      <div className="grid gap-5 sm:grid-cols-2">
        <label className="block">
          <span className="label">Country</span>
          <select {...typed("country")} required autoComplete="country">
            {countries.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="label">Full name</span>
          <input {...typed("name")} required autoComplete="name" maxLength={80} />
        </label>
      </div>

      <div className="address-lookup">
        <label className="block">
          <span className="label">Street address</span>
          <input
            {...field("street1")}
            required
            autoComplete="address-line1"
            maxLength={120}
            placeholder="Start typing and pick your address"
            role="combobox"
            aria-expanded={open}
            aria-controls={`${id}-suggestions`}
            aria-autocomplete="list"
            aria-activedescendant={open && active >= 0 ? `${id}-suggestion-${active}` : undefined}
            onChange={(e) => typeStreet(e.target.value)}
            onBlur={stopLookup}
            onKeyDown={(e) => {
              if (!open) return;
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                setActive((i) => (i + (e.key === "ArrowDown" ? 1 : suggestions.length - 1) + (i < 0 && e.key === "ArrowUp" ? 1 : 0)) % suggestions.length);
              } else if (e.key === "Enter" && active >= 0) {
                e.preventDefault();
                void pick(suggestions[active]);
              } else if (e.key === "Escape") stopLookup();
            }}
          />
        </label>
        {open ? (
          <ul id={`${id}-suggestions`} role="listbox" aria-label="Likely addresses" className="address-suggestions">
            {suggestions.map((s, index) => (
              <li
                key={s.label}
                id={`${id}-suggestion-${index}`}
                role="option"
                aria-selected={index === active}
                // Before the field loses focus, so the pick is not lost with it.
                onMouseDown={(e) => {
                  e.preventDefault();
                  void pick(s);
                }}
                onMouseEnter={() => setActive(index)}
              >
                {s.label}
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <label className="block">
          <span className="label">Flat, suite or unit (if any)</span>
          <input {...typed("street2")} autoComplete="address-line2" maxLength={120} />
        </label>
        <label className="block">
          <span className="label">City or town</span>
          <input {...typed("city")} required autoComplete="address-level2" maxLength={80} />
        </label>
        {needsState ? (
          <label className="block">
            <span className="label">{regionLabel(country)}</span>
            {regions ? (
              <select {...typed("state")} required autoComplete="address-level1">
                <option value="">Choose…</option>
                {regions.map(([value, name]) => (
                  <option key={value} value={value}>
                    {name}
                  </option>
                ))}
              </select>
            ) : (
              <input {...typed("state")} required autoComplete="address-level1" maxLength={40} />
            )}
          </label>
        ) : null}
        <label className="block">
          <span className="label">Postcode</span>
          <input
            {...typed("postcode")}
            required
            autoComplete="postal-code"
            maxLength={16}
            placeholder={POSTCODE_EXAMPLE[country] ? `Like ${POSTCODE_EXAMPLE[country]}` : undefined}
          />
        </label>
        <label className="block">
          <span className="label">Phone, for the carrier</span>
          <input {...typed("phone")} type="tel" required autoComplete="tel" maxLength={24} />
        </label>
        {taxName ? (
          <label className="block">
            <span className="label">Tax number ({taxName}), for customs</span>
            <input {...typed("taxId")} required autoComplete="off" maxLength={32} />
          </label>
        ) : null}
      </div>

      {result.error ? (
        <p role="alert" className="rule-note text-left">
          {result.error}
        </p>
      ) : null}

      {options.length ? (
        <fieldset className="delivery-options" aria-live="polite">
          <legend className="label">Delivery to {countries.find((c) => c.code === country)?.name}</legend>
          {options.map((option) => (
            <label key={option.level} className="delivery-option">
              <input type="radio" name="delivery" value={option.level} checked={chosen?.level === option.level} onChange={() => setLevel(option.level)} />
              <span className="delivery-option-name">
                {option.label}
                <span className="delivery-option-note">{arrival(option.from, option.to)}</span>
              </span>
              <span className="delivery-option-price">
                {option.price} {option.currency}
              </span>
            </label>
          ))}
        </fieldset>
      ) : null}

      {chosen ? (
        <dl className="quote" aria-live="polite">
          <div className="quote-total">
            <dt>
              One copy, {Math.max(minPages, result.pages ?? 0)} pages, by {chosen.label.toLowerCase()}
            </dt>
            <dd>
              {chosen.price} {chosen.currency}
            </dd>
          </div>
        </dl>
      ) : null}

      <div className="pt-1">
        <button type="submit" className="btn btn-go" disabled={pending}>
          {pending ? "Asking the printer" : options.length ? "Check again" : "See delivery options"}
        </button>
      </div>
      <p className="fine">
        Prices are in Canadian dollars and include printing, delivery and tax. For most countries one copy comes to roughly 30 to 45 by standard post. Asking
        orders nothing.
        {sandbox ? " Connected to the printer’s test system." : ""}
      </p>
    </form>
  );
}
