"use server";

import { APIError } from "better-auth/api";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth, GOOGLE_SIGN_IN, MIN_PASSWORD } from "@/server/auth";
import { newWriterId, WRITER_COOKIE, writerCookieOptions } from "@/server/writer";

export type EmailFormState = { error?: string; email?: string; name?: string };

/** Better Auth's error codes, said plainly. */
const MESSAGES: Record<string, string> = {
  USER_ALREADY_EXISTS: "There is already an account with that email. Sign in instead.",
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: "There is already an account with that email. Sign in instead.",
  INVALID_EMAIL_OR_PASSWORD: "That email and password don't match an account.",
  INVALID_EMAIL: "That doesn't look like an email address.",
  PASSWORD_TOO_SHORT: `The password needs at least ${MIN_PASSWORD} characters.`,
  PASSWORD_TOO_LONG: "That password is too long.",
};

/**
 * Makes an account, or signs in to one, with an email and a password. Either
 * way the visitor ends up signed in, and the pieces this browser has written
 * go with the account (see getCurrentUser).
 */
export async function emailAction(_: EmailFormState, form: FormData): Promise<EmailFormState> {
  const mode = form.get("mode") === "sign-in" ? "sign-in" : "sign-up";
  const email = String(form.get("email") ?? "").trim();
  const password = String(form.get("password") ?? "");
  const name = String(form.get("name") ?? "").trim() || email.split("@")[0] || "Writer";
  if (!email || !password) return { error: "Fill in your email and a password.", email, name };

  try {
    if (mode === "sign-up") {
      if (password.length < MIN_PASSWORD) return { error: MESSAGES.PASSWORD_TOO_SHORT, email, name };
      await auth.api.signUpEmail({ body: { email, password, name: name.slice(0, 80) }, headers: await headers() });
    } else {
      await auth.api.signInEmail({ body: { email, password }, headers: await headers() });
    }
  } catch (err) {
    if (err instanceof APIError) {
      const code = (err.body as { code?: string } | undefined)?.code ?? "";
      return { error: MESSAGES[code] ?? err.message ?? "That didn't work. Try again.", email, name };
    }
    throw err;
  }
  redirect("/account?welcome=1");
}

/** Sends the visitor to Google; Google sends them back to /api/auth/callback/google, signed in. */
export async function googleAction() {
  if (!GOOGLE_SIGN_IN) redirect("/account");
  const result = await auth.api.signInSocial({ body: { provider: "google", callbackURL: "/account?welcome=1" }, headers: await headers() });
  redirect(result.url ?? "/account");
}

/**
 * Signs out, and gives this browser a fresh writer: the account's pieces stay
 * with the account, not with whoever uses this browser next.
 */
export async function signOutAction() {
  const requestHeaders = await headers();
  await auth.api.signOut({ headers: requestHeaders });
  const https = requestHeaders.get("x-forwarded-proto") === "https" || (process.env.BETTER_AUTH_URL ?? "").startsWith("https:");
  (await cookies()).set(WRITER_COOKIE, newWriterId(), writerCookieOptions(https));
  redirect("/");
}
