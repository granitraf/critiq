import { notFound } from "next/navigation";
import { Suspense } from "react";
import { getDocumentByShareId } from "@/features/documents/store";
import { ReplayPlayer } from "@/features/replay/ReplayPlayer";

type Props = { params: Promise<{ shareId: string }> };

export default function ReplayPage({ params }: Props) {
  return (
    <Suspense fallback={<p className="mx-auto max-w-[44rem] px-5 pt-24 text-center text-ink-faint">Loading the replay…</p>}>
      <Open params={params} />
    </Suspense>
  );
}

async function Open({ params }: Props) {
  const { shareId } = await params;
  const doc = await getDocumentByShareId(shareId);
  if (!doc) notFound();
  return <ReplayPlayer shareId={shareId} />;
}
