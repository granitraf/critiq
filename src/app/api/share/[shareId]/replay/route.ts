import { getPhoto } from "@/features/game/daily";
import { getDocumentByShareId, loadEvents } from "@/features/documents/store";

type Ctx = { params: Promise<{ shareId: string }> };

/** Public: the full event log for the replay page, keyed by share id. */
export async function GET(_request: Request, { params }: Ctx) {
  const { shareId } = await params;
  const doc = await getDocumentByShareId(shareId);
  if (!doc) return Response.json({ error: "not-found" }, { status: 404 });
  return Response.json({ title: doc.title, photo: getPhoto(doc.photoId), events: await loadEvents(doc.id) });
}
