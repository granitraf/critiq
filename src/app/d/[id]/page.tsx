import { Suspense } from "react";
import { EditorScreen, EditorSkeleton } from "@/features/editor/EditorScreen";

type Props = { params: Promise<{ id: string }> };

export default function DocumentPage({ params }: Props) {
  return (
    <Suspense fallback={<EditorSkeleton />}>
      <Open params={params} />
    </Suspense>
  );
}

async function Open({ params }: Props) {
  const { id } = await params;
  return <EditorScreen id={id} />;
}
