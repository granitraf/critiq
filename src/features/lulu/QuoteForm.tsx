"use client";

import { useActionState } from "react";
import { quoteAction, type QuoteState } from "./actions";

type Level = { id: string; label: string };

/**
 * Where should the book go? Prices a copy delivered there (the
 * printer's charge plus the margin in price.ts) and shows it. Paying, and so ordering, is not open yet.
 */
export function QuoteForm({
  levels,
  countries,
  minPages,
  sandbox,
}: {
  levels: readonly Level[];
  countries: { code: string; name: string }[];
  minPages: number;
  sandbox: boolean;
}) {
  const [state, action, pending] = useActionState<QuoteState, FormData>(quoteAction, {});
  const { price, values = {} } = state;

  return (
    <form action={action} className="mt-6 space-y-5">
      <label className="block">
        <span className="label">Street address</span>
        <input name="street1" defaultValue={values.street1} required autoComplete="address-line1" className="line-field mt-1 text-[1.2rem]" maxLength={120} />
      </label>
      <div className="grid gap-5 sm:grid-cols-2">
        <label className="block">
          <span className="label">City</span>
          <input name="city" defaultValue={values.city} required autoComplete="address-level2" className="line-field mt-1 text-[1.2rem]" maxLength={120} />
        </label>
        <label className="block">
          <span className="label">State or province, two letters (if any)</span>
          <input name="state" defaultValue={values.state} autoComplete="address-level1" className="line-field mt-1 text-[1.2rem] uppercase" maxLength={3} />
        </label>
        <label className="block">
          <span className="label">Postcode</span>
          <input name="postcode" defaultValue={values.postcode} required autoComplete="postal-code" className="line-field mt-1 text-[1.2rem]" maxLength={16} />
        </label>
        <label className="block">
          <span className="label">Country</span>
          <select name="country" required autoComplete="country" defaultValue={values.country ?? "US"} className="line-field mt-1 text-[1.2rem]">
            {countries.map((country) => (
              <option key={country.code} value={country.code}>
                {country.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="label">Phone, for the carrier</span>
          <input name="phone" defaultValue={values.phone} type="tel" required autoComplete="tel" className="line-field mt-1 text-[1.2rem]" maxLength={24} />
        </label>
        <label className="block">
          <span className="label">Delivery</span>
          <select name="shipping" defaultValue={values.shipping ?? "MAIL"} className="line-field mt-1 text-[1.2rem]">
            {levels.map((level) => (
              <option key={level.id} value={level.id}>
                {level.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {state.error ? (
        <p role="alert" className="rule-note text-left">
          {state.error}
        </p>
      ) : null}

      {price ? (
        <dl className="quote" aria-live="polite">
          <div className="quote-total">
            <dt>One copy, {Math.max(minPages, state.pages ?? 0)} pages, delivered</dt>
            <dd>
              {price.amount} {price.currency}
            </dd>
          </div>
        </dl>
      ) : null}

      <div className="flex flex-wrap items-center gap-x-5 gap-y-3 pt-1">
        <button type="submit" className="btn btn-go" disabled={pending}>
          {pending ? "Asking the printer" : price ? "Price it again" : "See the price"}
        </button>
        <button type="button" className="btn" disabled>
          Order your book
        </button>
      </div>
      <p className="fine">
        Printing, delivery and tax are included. Paying is not open yet, so nothing is ordered.
        {sandbox ? " Connected to the printer’s test system." : ""}
      </p>
    </form>
  );
}
