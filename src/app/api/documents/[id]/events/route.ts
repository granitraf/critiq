import { getCurrentUser } from "@/server/current-user";
import { appendBatch } from "@/features/documents/store";
import { parseBatch, type Batch } from "@/features/provenance/protocol";

type Ctx = { params: Promise<{ id: string }> };

/**
 * Append a batch of writing events. This is the only way a document's text
 * changes: the server replays the edits itself and refuses the batch if any
 * rule is broken (see features/provenance/server/apply.ts).
 */
export async function POST(request: Request, { params }: Ctx) {
  const { id } = await params;
  const user = await getCurrentUser();

  let batch: Batch;
  try {
    batch = parseBatch(await request.json());
  } catch (err) {
    return Response.json({ error: "bad-request", message: (err as Error).message }, { status: 400 });
  }

  const result = await appendBatch(id, user.id, batch);
  if (result.ok) return Response.json({ version: result.version, closed: result.closed === true });
  // A timed piece that has ended. The browser stops sending; nothing is wrong.
  if (result.status === 423) return Response.json({ error: "closed" }, { status: 423 });
  if (result.status === 404) return Response.json({ error: "not-found" }, { status: 404 });
  if (result.status === 409) return Response.json({ error: "version-conflict", version: result.version }, { status: 409 });
  // Worth seeing in the server log: either a bug or someone tampering.
  console.warn(`[critiq] refused a batch for document ${id}: ${result.code}: ${result.message}`);
  return Response.json({ error: "rejected", code: result.code, message: result.message }, { status: 422 });
}
