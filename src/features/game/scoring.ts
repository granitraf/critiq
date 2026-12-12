/**
 * The game score: a number out of 100 for one timed piece.
 *
 * Everything that can be tuned is in GAME_SCORING. The module is pure
 * (measurements in, score out) and no AI model is involved anywhere: every
 * measurement is counted from the text or from the writing log (metrics.ts).
 *
 * This is separate from the "process score" in provenance/score.ts, which
 * only asks whether the typing looks like a person composing.
 */
import type { ChallengeMetrics } from "./metrics";

export const GAME_SCORING = {
  /** Points available for each part. They add up to 100. */
  weights: { flow: 20, revision: 15, finish: 15, vocabulary: 15, photoUse: 15, originality: 20 },

  flow: {
    /** The time allowed is cut into stretches this long. */
    bucketMs: 10_000,
    /** Finishing very early does not make a piece "steady": flow is judged over at least this long. */
    minSpanMs: 120_000,
    /** Writing in this share of the stretches earns full marks. */
    fullActiveShare: 0.85,
    /** Very uneven output (bursts and long stalls) costs up to `unevenCost` of the marks. */
    unevenFrom: 0.6,
    unevenTo: 1.4,
    unevenCost: 0.4,
  },

  revision: {
    /** Each separate burst of deleting, and each return to earlier text, earns this much. */
    perDeletion: 1,
    perReturn: 2,
    /** This much earns full marks. More earns nothing extra, so deleting for its own sake is pointless. */
    full: 6,
  },

  /** Share of the marks for each way a piece can end. */
  finish: { completeAndPressed: 1, completeSentenceOnly: 0.5, pressedOnly: 0.25 },

  vocabulary: {
    /** Distinct words are counted in a sliding window of this many words, so long pieces are not marked down. */
    window: 40,
    /** The windowed share of distinct words that earns nothing, and the share that earns full marks. */
    from: 0.6,
    to: 0.82,
    /** Words shorter than this are not offered as "most unusual". */
    unusualMinLength: 4,
  },

  /** This many of the photo's words earn full marks. More earns nothing extra. */
  photoUse: { fullMatches: 3 },

  originality: {
    /** With fewer earlier pieces than this on the photo, originality is left out. */
    minEarlier: 5,
    /** At most this many earlier pieces are compared against (the most recent). */
    poolLimit: 300,
    /** How overlap between two pieces is weighed: shared words, shared pairs, shared runs of three. */
    mix: { words: 0.2, pairs: 0.4, triples: 0.4 },
    /** How much the single closest piece counts, against the average of all. */
    closestShare: 0.5,
  },

  /**
   * Is it writing at all? Below these the whole score is scaled down, so
   * that keyboard noise, lists of rare words and three-word pieces cannot
   * score well on the counts above.
   */
  prose: {
    /** Fewer words than this scales the score in proportion. */
    minWords: 40,
    /** Share of words found in the word list: below `realFrom` scores nothing, `realTo` and above is fine. */
    realFrom: 0.5,
    realTo: 0.8,
    /** Ordinary sentences are about a third small words (the, of, and). Below this share the score is scaled. */
    functionShareFull: 0.2,
  },

  /**
   * The rules of the game: no pasting, no leaving the page.
   * One small offence multiplies the score by `halve`. Anything more (a
   * large offence, or a small one of each kind) caps it at `cap`.
   */
  penalties: {
    halve: 0.5,
    cap: 10,
    /** Pasted characters up to this count as a small offence. */
    smallPasteChars: 15,
    /** Leaving once, for no longer than this, is a small offence. */
    smallLeaves: 1,
    smallAwayMs: 3_000,
  },
} as const;

export type ScoringConfig = typeof GAME_SCORING;
export type PartId = keyof ScoringConfig["weights"];

export const PART_LABELS: Record<PartId, string> = {
  flow: "flow",
  revision: "revision",
  finish: "finish",
  vocabulary: "vocabulary",
  photoUse: "photo",
  originality: "originality",
};

export type ScorePart = {
  id: PartId;
  /** 0 to 1: how much of this part was earned. Null when it could not be measured. */
  value: number | null;
  points: number;
  /** Points available, after sharing out any part that could not be measured. */
  max: number;
};

export type Offence = { kind: "paste" | "away"; size: "small" | "large" };

export type ScoreBreakdown = {
  parts: ScorePart[];
  /** The parts added up. */
  subtotal: number;
  /** 0 to 1. Below 1 when the piece is very short or not mostly real words. */
  proseScale: number;
  proseReasons: ("short" | "not-words" | "not-sentences")[];
  /** After the prose scale, before penalties. */
  beforePenalty: number;
  offences: Offence[];
  penalty: "none" | "halved" | "capped";
  total: number;
};

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/** Which rules were broken, and how badly. */
export function findOffences(m: Pick<ChallengeMetrics, "paste" | "focus">, config: ScoringConfig = GAME_SCORING): Offence[] {
  const p = config.penalties;
  const offences: Offence[] = [];
  if (m.paste.chars > 0) offences.push({ kind: "paste", size: m.paste.chars <= p.smallPasteChars ? "small" : "large" });
  if (m.focus.leaves > 0 || m.focus.awayMs > 0) {
    offences.push({ kind: "away", size: m.focus.leaves <= p.smallLeaves && m.focus.awayMs <= p.smallAwayMs ? "small" : "large" });
  }
  return offences;
}

export function penaltyFor(offences: Offence[]): ScoreBreakdown["penalty"] {
  if (offences.length === 0) return "none";
  if (offences.length > 1 || offences.some((o) => o.size === "large")) return "capped";
  return "halved";
}

export function applyPenalty(score: number, penalty: ScoreBreakdown["penalty"], config: ScoringConfig = GAME_SCORING): number {
  if (penalty === "halved") return Math.round(score * config.penalties.halve);
  if (penalty === "capped") return Math.min(score, config.penalties.cap);
  return score;
}

/** How much of each part was earned, 0 to 1. */
export function partValues(m: ChallengeMetrics, config: ScoringConfig = GAME_SCORING): Record<PartId, number | null> {
  const { flow, revision, finish, vocabulary, photoUse } = config;

  const uneven = clamp01((m.flow.unevenness - flow.unevenFrom) / (flow.unevenTo - flow.unevenFrom));
  const flowValue = clamp01(m.flow.activeShare / flow.fullActiveShare) * (1 - flow.unevenCost * uneven);

  const revisionValue = clamp01((m.revision.deletions * revision.perDeletion + m.revision.returns * revision.perReturn) / revision.full);

  const finishValue =
    m.finish.completeSentence && m.finish.pressedComplete
      ? finish.completeAndPressed
      : m.finish.completeSentence
        ? finish.completeSentenceOnly
        : m.finish.pressedComplete
          ? finish.pressedOnly
          : 0;

  const vocabularyValue = clamp01((m.vocabulary.windowedShare - vocabulary.from) / (vocabulary.to - vocabulary.from));
  const photoValue = clamp01(m.photoUse.matched.length / photoUse.fullMatches);
  const originalityValue = m.originality.percentile === null ? null : clamp01(m.originality.percentile / 100);

  return { flow: flowValue, revision: revisionValue, finish: finishValue, vocabulary: vocabularyValue, photoUse: photoValue, originality: originalityValue };
}

/**
 * Share 100 points among the parts that could be measured, in proportion to
 * their weights, as whole numbers that still add up to 100.
 */
export function shareOutWeights(measured: PartId[], config: ScoringConfig = GAME_SCORING): Record<PartId, number> {
  const out = { flow: 0, revision: 0, finish: 0, vocabulary: 0, photoUse: 0, originality: 0 } as Record<PartId, number>;
  const totalWeight = measured.reduce((sum, id) => sum + config.weights[id], 0);
  if (totalWeight === 0) return out;
  const exact = measured.map((id) => ({ id, share: (config.weights[id] / totalWeight) * 100 }));
  let left = 100;
  for (const e of exact) {
    out[e.id] = Math.floor(e.share);
    left -= out[e.id];
  }
  // Hand the leftover points to the parts that lost most in rounding down.
  exact.sort((a, b) => b.share - Math.floor(b.share) - (a.share - Math.floor(a.share)));
  for (let i = 0; i < left; i++) out[exact[i % exact.length].id]++;
  return out;
}

export function scoreChallenge(m: ChallengeMetrics, config: ScoringConfig = GAME_SCORING): ScoreBreakdown {
  const values = partValues(m, config);
  const ids = Object.keys(config.weights) as PartId[];
  const measured = ids.filter((id) => values[id] !== null);
  const max = shareOutWeights(measured, config);

  const parts: ScorePart[] = ids.map((id) => {
    const value = values[id];
    return { id, value, max: max[id], points: value === null ? 0 : Math.round(max[id] * value) };
  });
  const subtotal = parts.reduce((sum, part) => sum + part.points, 0);

  const { prose } = config;
  const lengthScale = clamp01(m.words / prose.minWords);
  const realScale = clamp01((m.prose.realShare - prose.realFrom) / (prose.realTo - prose.realFrom));
  const sentenceScale = clamp01(m.prose.functionShare / prose.functionShareFull);
  const proseScale = m.words === 0 ? 0 : lengthScale * realScale * sentenceScale;
  const proseReasons: ScoreBreakdown["proseReasons"] = [];
  if (lengthScale < 1) proseReasons.push("short");
  if (m.words > 0 && realScale < 1) proseReasons.push("not-words");
  if (m.words > 0 && sentenceScale < 1) proseReasons.push("not-sentences");

  const beforePenalty = Math.round(subtotal * proseScale);
  const offences = findOffences(m, config);
  const penalty = penaltyFor(offences);
  return { parts, subtotal, proseScale, proseReasons, beforePenalty, offences, penalty, total: applyPenalty(beforePenalty, penalty, config) };
}
