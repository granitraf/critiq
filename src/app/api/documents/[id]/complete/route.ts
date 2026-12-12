import { completeChallenge } from "@/features/game/challenge";
import { getCurrentUser } from "@/server/current-user";

type Ctx = { params: Promise<{ id: string }> };

/**
 * Complete a timed piece: the writer pressed Complete, or the time ran out.
 * The browser says which; the server's clock decides whether to believe it.
 */
export async function POST(request: Request, { params }: Ctx) {
  const { id } = await params;
  const user = await getCurrentUser();
  const body = (await request.json().catch(() => null)) as { endedBy?: unknown; elapsedMs?: unknown; title?: unknown } | null;
  const endedBy = body?.endedBy === "button" ? "button" : "timer";
  const elapsedMs = typeof body?.elapsedMs === "number" && Number.isFinite(body.elapsedMs) ? Math.max(0, body.elapsedMs) : undefined;

  // The title as it stood when the piece was locked, so one typed in the last second is not lost.
  const title = typeof body?.title === "string" ? body.title : undefined;

  const challenge = await completeChallenge(id, user.id, { endedBy, elapsedMs }, title);
  if (!challenge) return Response.json({ error: "not-found" }, { status: 404 });
  if (!challenge.completedAt) return Response.json({ error: "not-started" }, { status: 409 });
  return Response.json({ completed: true, score: challenge.score });
}
