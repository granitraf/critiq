import type { NextRequest } from "next/server";
import { coverPdf, interiorPdf, readBookToken } from "@/features/book/files.server";
import { toCoverDesign } from "@/features/book/pdf";
import { getCurrentUser, getSession } from "@/server/current-user";

/** Drawing a book reads every photo in it; give it room. */
export const maxDuration = 60;

/**
 * A writer's book as a PDF.
 *   /api/book/pdf?part=interior          the pages
 *   /api/book/pdf?part=cover&design=photo|type|grid   the cover sheet
 * For the signed-in writer, or for anyone holding a link signed for one
 * writer (&token=…), which is how the printer fetches the files.
 */
export async function GET(request: NextRequest) {
  const query = request.nextUrl.searchParams;
  const token = query.get("token");
  const writerId = token ? readBookToken(token) : (await getSession()) ? (await getCurrentUser()).id : null;
  if (!writerId) return new Response("Sign in to see your book.", { status: 401 });

  const cover = query.get("part") === "cover";
  const pdf = cover ? await coverPdf(writerId, toCoverDesign(query.get("design"))) : (await interiorPdf(writerId)).pdf;
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${cover ? "cover" : "pages"}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
