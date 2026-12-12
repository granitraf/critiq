import { toNextJsHandler } from "better-auth/next-js";
import { auth } from "@/server/auth";

// Everything accounts need from the browser: Google's callback, sign-out, sessions.
export const { GET, POST } = toNextJsHandler(auth);
