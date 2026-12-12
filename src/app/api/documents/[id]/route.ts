import { getCurrentUser } from "@/server/current-user";
import { challengeState, getChallenge } from "@/features/game/challenge";
import { getPhoto, PHOTOS, thumbSrc } from "@/features/game/daily";

/** How many photos spin past in the reel before today's lands. */
const REEL_LENGTH = 26;

/** Photos for the reel, other than today's, in a fresh random order each time. */
function reelFor(photoId: string | null): string[] {
  const others = PHOTOS.filter((p) => p.id !== photoId);
  for (let i = others.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [others[i], others[j]] = [others[j], others[i]];
  }
  return others.slice(0, REEL_LENGTH).map(thumbSrc);
}
import { getDocument, parseContent, updateDocumentSettings } from "@/features/documents/store";

type Ctx = { params: Promise<{ id: string }> };

/** The editor loads its document here, always fresh from the database. */
export async function GET(_request: Request, { params }: Ctx) {
  const { id } = await params;
  const user = await getCurrentUser();
  const doc = await getDocument(id);
  if (!doc || doc.ownerId !== user.id) return Response.json({ error: "not-found" }, { status: 404 });
  const challenge = await getChallenge(doc.id);
  const state = challenge ? challengeState(challenge, Date.now()) : null;
  return Response.json({
    id: doc.id,
    title: doc.title,
    photo: getPhoto(doc.photoId),
    gameDay: doc.gameDay,
    content: parseContent(doc.content),
    version: doc.version,
    // The id of the last batch stored, so a browser holding unsent work can tell whether it arrived.
    lastBatchId: doc.lastBatchId,
    shareId: doc.shareId,
    challenge: state,
    // Only a challenge that has not begun can open with the reel.
    reel: state && !state.started && !state.completed && doc.photoId ? reelFor(doc.photoId) : null,
  });
}

/** Change the title. The body text can only change through the event log. */
export async function PATCH(request: Request, { params }: Ctx) {
  const { id } = await params;
  const user = await getCurrentUser();
  const doc = await getDocument(id);
  if (!doc || doc.ownerId !== user.id) return Response.json({ error: "not-found" }, { status: 404 });
  const body = (await request.json().catch(() => null)) as { title?: unknown } | null;
  const title = typeof body?.title === "string" ? body.title : undefined;
  if (title === undefined) return Response.json({ error: "bad-request" }, { status: 400 });
  // A finished challenge keeps the title it was finished with.
  if ((await getChallenge(id))?.completedAt) return Response.json({ error: "closed" }, { status: 423 });
  const updated = await updateDocumentSettings(id, { title });
  return Response.json({ title: updated.title });
}
