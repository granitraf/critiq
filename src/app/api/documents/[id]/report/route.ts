import { getCurrentUser } from "@/server/current-user";
import { getDocument, getReport } from "@/features/documents/store";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Ctx) {
  const { id } = await params;
  const user = await getCurrentUser();
  const doc = await getDocument(id);
  if (!doc || doc.ownerId !== user.id) return Response.json({ error: "not-found" }, { status: 404 });
  return Response.json(await getReport(doc));
}
