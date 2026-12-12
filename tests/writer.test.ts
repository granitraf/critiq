/**
 * Anonymous writers: every browser gets its own random id in a cookie,
 * handed out by the proxy before any page renders.
 */
import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { proxy } from "@/proxy";
import { isWriterId, newWriterId, WRITER_COOKIE, WRITER_COOKIE_MAX_AGE, writerCookieOptions } from "@/server/writer";

describe("writer ids", () => {
  it("are 32 URL-safe characters", () => {
    for (let i = 0; i < 200; i++) expect(newWriterId()).toMatch(/^[A-Za-z0-9_-]{32}$/);
  });

  it("are never the same twice", () => {
    expect(new Set(Array.from({ length: 2000 }, newWriterId)).size).toBe(2000);
  });

  it("refuse anything else, including the old shared user", () => {
    expect(isWriterId(newWriterId())).toBe(true);
    for (const bad of ["local-user", "", "short", "x".repeat(33), "has spaces in it and is 32 chars!", "a/b+c=".padEnd(32, "a"), null, undefined, 42]) {
      expect(isWriterId(bad), String(bad)).toBe(false);
    }
  });

  it("live in a cookie scripts cannot read, kept as long as browsers allow", () => {
    expect(writerCookieOptions(false)).toEqual({ httpOnly: true, sameSite: "lax", secure: false, path: "/", maxAge: WRITER_COOKIE_MAX_AGE });
    expect(writerCookieOptions(true).secure).toBe(true);
    expect(WRITER_COOKIE_MAX_AGE).toBe(400 * 86_400);
  });
});

describe("the proxy", () => {
  const visit = (cookie?: string, url = "http://localhost:3000/") => proxy(new NextRequest(url, { headers: cookie ? { cookie } : {} }));

  it("gives a browser without one a new id, for the browser to keep", () => {
    const response = visit();
    const set = response.cookies.get(WRITER_COOKIE);
    expect(isWriterId(set?.value)).toBe(true);
    expect(set).toMatchObject({ httpOnly: true, sameSite: "lax", path: "/", maxAge: WRITER_COOKIE_MAX_AGE });
    expect(set?.secure).toBeFalsy();
  });

  it("passes the new id on to the page being rendered, keeping the browser's other cookies", () => {
    const response = visit("theme=dark");
    const id = response.cookies.get(WRITER_COOKIE)!.value;
    // Next carries the rewritten request cookies to the page in this header.
    const forwarded = response.headers.get("x-middleware-request-cookie") ?? "";
    expect(forwarded).toContain(`${WRITER_COOKIE}=${id}`);
    expect(forwarded).toContain("theme=dark");
  });

  it("leaves a browser that already has one alone", () => {
    const id = newWriterId();
    const response = visit(`${WRITER_COOKIE}=${id}`);
    expect(response.cookies.get(WRITER_COOKIE)).toBeUndefined();
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("replaces an id that has been tampered with", () => {
    const response = visit(`${WRITER_COOKIE}=local-user`);
    const id = response.cookies.get(WRITER_COOKIE)?.value;
    expect(isWriterId(id)).toBe(true);
    expect(response.headers.get("x-middleware-request-cookie")).not.toContain("local-user");
  });

  it("marks the cookie secure on https", () => {
    expect(visit(undefined, "https://critiq.example/").cookies.get(WRITER_COOKIE)?.secure).toBe(true);
  });
});
