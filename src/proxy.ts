/**
 * Gives every browser its writer id (see src/server/writer.ts).
 *
 * Pages can read cookies but not set them, so the id is handed out here,
 * before anything renders. A browser arriving without one gets a new one:
 * it is set on the response for the browser to keep, and also added to this
 * request so the page being rendered already knows who it is talking to.
 */
import { NextResponse, type NextRequest } from "next/server";
import { isWriterId, newWriterId, WRITER_COOKIE, writerCookieOptions } from "@/server/writer";

export function proxy(request: NextRequest) {
  if (isWriterId(request.cookies.get(WRITER_COOKIE)?.value)) return NextResponse.next();

  const id = newWriterId();
  request.cookies.set(WRITER_COOKIE, id);
  const headers = new Headers(request.headers);
  headers.set("cookie", request.cookies.toString());

  const response = NextResponse.next({ request: { headers } });
  response.cookies.set(WRITER_COOKIE, id, writerCookieOptions(request.nextUrl.protocol === "https:"));
  return response;
}

export const config = {
  // Everything except the build's own files and the photographs.
  matcher: ["/((?!_next/static|_next/image|photos/|favicon\\.ico|icon\\.png|apple-icon\\.png).*)"],
};
