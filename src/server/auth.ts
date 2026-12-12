import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { nextCookies } from "better-auth/next-js";
import { db } from "./db";

/**
 * Accounts, through Better Auth (https://www.better-auth.com). It keeps its
 * own four tables in our database (AuthUser, AuthSession, AuthAccount,
 * AuthVerification in prisma/schema.prisma) and answers everything under
 * /api/auth (src/app/api/auth/[...all]/route.ts).
 *
 * Two ways in:
 *   - Google, when GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are set: one
 *     click, and the account is made on the first sign-in.
 *   - An email and a password, always. The password is hashed; there is no
 *     email check or reset yet, because nothing here sends email.
 *
 * An account never owns pieces itself. Pieces belong to a writer (User), and
 * signing in links the browser's writer to the account: see
 * src/server/current-user.ts.
 */

const googleId = process.env.GOOGLE_CLIENT_ID;
const googleSecret = process.env.GOOGLE_CLIENT_SECRET;

/** Whether "Continue with Google" can be offered. */
export const GOOGLE_SIGN_IN = Boolean(googleId && googleSecret);

export const MIN_PASSWORD = 8;

export const auth = betterAuth({
  database: prismaAdapter(db, { provider: "postgresql" }),
  user: { modelName: "authUser" },
  session: {
    modelName: "authSession",
    // A year, renewed once a day while in use: people write here daily.
    expiresIn: 60 * 60 * 24 * 365,
    updateAge: 60 * 60 * 24,
    // The session is also kept, signed, in a cookie for five minutes at a time, so most pages need not ask the database who is reading.
    cookieCache: { enabled: true, maxAge: 5 * 60 },
  },
  account: { modelName: "authAccount" },
  verification: { modelName: "authVerification" },
  emailAndPassword: { enabled: true, minPasswordLength: MIN_PASSWORD, autoSignIn: true },
  socialProviders: GOOGLE_SIGN_IN ? { google: { clientId: googleId!, clientSecret: googleSecret!, prompt: "select_account" } } : {},
  // Lets server actions set and clear the sign-in cookies. Must stay last.
  plugins: [nextCookies()],
});

export type AuthUser = typeof auth.$Infer.Session.user;
