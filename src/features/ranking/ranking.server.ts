import { db } from "@/server/db";
import { RANKING_PIECES } from "./ranking";

export type WriterAverage = { ownerId: string; average: number; pieces: number };

/**
 * Every writer's average score over their latest pieces (up to
 * RANKING_PIECES). Only finished, scored pieces count, and not ones whose
 * writing reached the server after the deadline, whose timing rests on the
 * browser's word.
 */
export async function writerAverages(): Promise<WriterAverage[]> {
  // Read through Prisma rather than with SQL of our own, so it follows whichever schema the connection names.
  // Every scored piece is read, newest first; if there come to be very many, this is the query to move into the database.
  const rows = await db.challenge.findMany({
    where: { completedAt: { not: null }, score: { not: null }, late: false },
    orderBy: { completedAt: "desc" },
    select: { ownerId: true, score: true },
  });
  const latest = new Map<string, number[]>();
  for (const row of rows) {
    const scores = latest.get(row.ownerId) ?? [];
    if (scores.length < RANKING_PIECES) latest.set(row.ownerId, [...scores, row.score ?? 0]);
  }
  return [...latest].map(([ownerId, scores]) => ({ ownerId, average: scores.reduce((a, b) => a + b, 0) / scores.length, pieces: scores.length }));
}

/** One writer's latest scores, newest first. */
export async function latestScores(ownerId: string): Promise<{ score: number; gameDay: string }[]> {
  const rows = await db.challenge.findMany({
    where: { ownerId, completedAt: { not: null }, score: { not: null }, late: false },
    orderBy: { completedAt: "desc" },
    take: RANKING_PIECES,
    select: { score: true, gameDay: true },
  });
  return rows.map((row) => ({ score: row.score ?? 0, gameDay: row.gameDay }));
}
