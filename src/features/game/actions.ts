"use server";

import { redirect } from "next/navigation";
import { getOrCreateDailyDocument } from "@/features/documents/store";
import { getCurrentUser } from "@/server/current-user";
import { challengeDurationMs, getChallenge } from "./challenge";
import { dayKey, todaysPhoto } from "./daily";

/**
 * Start (or go back to) today's piece. The server decides what today is.
 * A piece that is already finished opens on its results. One whose clock has
 * not started opens with the photo reel first (`?spin=1`, see PhotoReel.tsx).
 */
export async function startDailyAction() {
  const user = await getCurrentUser();
  const now = Date.now();
  const doc = await getOrCreateDailyDocument(user.id, dayKey(now), todaysPhoto(now).id, challengeDurationMs());
  const challenge = await getChallenge(doc.id);
  if (challenge?.completedAt) redirect(`/d/${doc.id}/results`);
  redirect(challenge && !challenge.startedAt ? `/d/${doc.id}?spin=1` : `/d/${doc.id}`);
}
