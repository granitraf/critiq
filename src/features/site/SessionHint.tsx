"use client";

import Link from "next/link";
import { useEffect, useSyncExternalStore } from "react";
import { PageNav } from "./PageNav";

/**
 * What this tab last learned about who is signed in. The server decides it on
 * every page; this only remembers the answer, so that while the next page is
 * still asking, the left-hand column can go on showing what it showed before
 * instead of emptying for a moment. Unknown until a page has answered once.
 */
type Hint = { signedIn: boolean | undefined; name: string | undefined };
let hint: Hint = { signedIn: undefined, name: undefined };
const UNKNOWN: Hint = hint;
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
const useHint = () =>
  useSyncExternalStore(
    subscribe,
    () => hint,
    () => UNKNOWN,
  );

/** Rendered by the server once it knows: records the answer for the next page change. Draws nothing. */
export function SessionHint({ signedIn, name }: { signedIn: boolean; name?: string }) {
  useEffect(() => {
    const next = { signedIn, name: signedIn ? (name ?? hint.name) : undefined };
    if (next.signedIn === hint.signedIn && next.name === hint.name) return;
    hint = next;
    listeners.forEach((listener) => listener());
  }, [signedIn, name]);
  return null;
}

/** The home page's list down the left while the server is still answering: the pages, for someone last seen signed in. */
export function HomeNavFallback({ row = false, className = "", guest }: { row?: boolean; className?: string; guest: React.ReactNode }) {
  const { signedIn } = useHint();
  if (signedIn) return <PageNav current="home" row={row} className={className} />;
  if (signedIn === false) return guest;
  return <div className={`${className} ${row ? "h-6" : "h-[8.4rem]"}`} />;
}

/** Under it: "Your account" or "Log in", likewise. */
export function RailAccountFallback() {
  return useHint().signedIn ? <Link href="/account">Your account</Link> : <Link href="/account?mode=sign-in">Log in</Link>;
}

/** Bottom left: who was signed in, likewise. Nothing for anyone else, so the prompt to make an account does not flash at an account holder. */
export function AccountChipFallback() {
  const { signedIn, name } = useHint();
  return signedIn && name ? (
    <Link href="/account" className="account-chip">
      Signed in as {name}
    </Link>
  ) : null;
}
