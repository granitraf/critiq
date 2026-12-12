import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { getDocument } from "@/features/documents/store";
import { getChallenge, resultOf } from "@/features/game/challenge";
import { getPhoto } from "@/features/game/daily";
import { Results } from "@/features/game/Results";
import { getToday } from "@/features/game/today";
import { getCurrentUser } from "@/server/current-user";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ play?: string }> };

/** How a finished challenge went: the screens straight after finishing, the card any time later. */
export default function ResultsPage(props: Props) {
  return (
    <Suspense fallback={<p className="mx-auto max-w-[39rem] px-5 pt-24 text-ink-faint">Adding it up…</p>}>
      <Open {...props} />
    </Suspense>
  );
}

async function Open({ params, searchParams }: Props) {
  const [{ id }, { play }] = await Promise.all([params, searchParams]);
  const [doc, user] = await Promise.all([getDocument(id), getCurrentUser()]);
  if (!doc || doc.ownerId !== user.id) notFound();
  const challenge = await getChallenge(id);
  const result = challenge ? resultOf(challenge) : null;
  // Not a challenge, or not finished yet: the piece itself is the place to be.
  if (!result) redirect(`/d/${id}`);
  const today = await getToday();
  return <Results result={result} photo={getPhoto(result.photoId)} shareId={doc.shareId} msToNextPhoto={today.msLeft} play={play === "1"} />;
}
