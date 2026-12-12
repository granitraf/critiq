"use client";

import { useActionState, useState } from "react";
import { emailAction, type EmailFormState } from "./actions";

/** Make an account, or sign in, with an email and a password. `start` is which of the two it opens on. */
export function EmailForm({ minPassword, start = "sign-up" }: { minPassword: number; start?: "sign-up" | "sign-in" }) {
  const [mode, setMode] = useState<"sign-up" | "sign-in">(start);
  const [state, action, pending] = useActionState<EmailFormState, FormData>(emailAction, {});
  const signUp = mode === "sign-up";

  return (
    <form action={action} className="space-y-5">
      <input type="hidden" name="mode" value={mode} />
      {signUp ? (
        <label className="block">
          <span className="label">Your name, for the cover of your book</span>
          <input name="name" autoComplete="name" defaultValue={state.name} className="line-field mt-1 text-[1.2rem]" maxLength={80} />
        </label>
      ) : null}
      <label className="block">
        <span className="label">Email</span>
        <input name="email" type="email" required autoComplete="email" defaultValue={state.email} className="line-field mt-1 text-[1.2rem]" />
      </label>
      <label className="block">
        <span className="label">{signUp ? `Password, at least ${minPassword} characters` : "Password"}</span>
        <input
          name="password"
          type="password"
          required
          minLength={signUp ? minPassword : undefined}
          autoComplete={signUp ? "new-password" : "current-password"}
          className="line-field mt-1 text-[1.2rem]"
        />
      </label>
      {state.error ? (
        <p role="alert" className="rule-note text-left">
          {state.error}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3 pt-1">
        <button type="submit" className="btn btn-go" disabled={pending}>
          {pending ? "One moment" : signUp ? "Make my account" : "Sign in"}
        </button>
        <button type="button" className="link" onClick={() => setMode(signUp ? "sign-in" : "sign-up")}>
          {signUp ? "I already have an account" : "I need to make an account"}
        </button>
      </div>
    </form>
  );
}
