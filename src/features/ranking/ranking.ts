/**
 * The ranking: every writer's average score over their latest pieces, and
 * where one writer stands among them. Pure: the numbers come from
 * ranking.server.ts, and tests/ranking.test.ts checks the sums.
 */

/** How many of a writer's latest scored pieces the average is taken over. */
export const RANKING_PIECES = 10;

/** How many bars the spread of averages is drawn with, from 0 to 100. */
export const RANKING_BINS = 20;

export type Standing = {
  /** 1 is the highest average. Writers with the same average share a place. */
  place: number;
  /** How many writers are ranked. */
  writers: number;
  /** The share of the other writers with a lower average, 0 to 100, or null when there are no others. */
  aheadOfPct: number | null;
};

/** Where an average stands among everyone's (the writer's own included in `all`). */
export function standing(mine: number, all: number[]): Standing {
  const higher = all.filter((a) => a > mine).length;
  const lower = all.filter((a) => a < mine).length;
  const others = all.length - 1;
  return { place: higher + 1, writers: all.length, aheadOfPct: others > 0 ? (lower / others) * 100 : null };
}

/** How many writers' averages fall in each of the bars from 0 to 100. A perfect 100 goes in the last one. */
export function spread(all: number[], bins = RANKING_BINS): number[] {
  const counts = Array.from({ length: bins }, () => 0);
  for (const average of all) counts[Math.min(bins - 1, Math.max(0, Math.floor((average / 100) * bins)))]++;
  return counts;
}
