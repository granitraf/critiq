/**
 * The game score. Hand-built measurements in, points out: the weights, the
 * sharing-out of originality's points, the "is it writing at all" scale and
 * the penalties for pasting and for leaving the page.
 */
import { describe, expect, it } from "vitest";
import type { ChallengeMetrics } from "@/features/game/metrics";
import {
  applyPenalty,
  findOffences,
  GAME_SCORING,
  partValues,
  penaltyFor,
  scoreChallenge,
  shareOutWeights,
  type PartId,
  type ScoringConfig,
} from "@/features/game/scoring";

type Overrides = { [K in keyof ChallengeMetrics]?: ChallengeMetrics[K] extends object ? Partial<ChallengeMetrics[K]> : ChallengeMetrics[K] };

/** A piece that earns everything: steady, revised, finished, varied, about the photo, unlike the rest. */
function metrics(over: Overrides = {}): ChallengeMetrics {
  const base: ChallengeMetrics = {
    words: 180,
    durationMs: 300_000,
    usedMs: 280_000,
    endedBy: "button",
    typed: { chars: 900, pct: 100 },
    paste: { chars: 0, finalChars: 0, finalPct: 0, count: 0 },
    focus: { leaves: 0, awayMs: 0 },
    flow: { buckets: [], bucketMs: 10_000, spanBuckets: 28, activeBuckets: 28, activeShare: 1, unevenness: 0.3, longestStallMs: 4000 },
    revision: { deletions: 4, returns: 2, deletedChars: 60, typedChars: 960 },
    finish: { completeSentence: true, pressedComplete: true, msToSpare: 20_000 },
    vocabulary: { total: 180, distinct: 120, share: 0.67, windowedShare: 0.9, unusualWord: "lichen" },
    photoUse: { matched: ["barn", "field", "orchard"], keywords: 8 },
    originality: { earlier: 12, percentile: 100, distinctness: 0.97 },
    prose: { realShare: 0.98, functionShare: 0.4 },
  };
  const out = { ...base } as Record<string, unknown>;
  for (const [k, v] of Object.entries(over)) {
    const current = (base as Record<string, unknown>)[k];
    out[k] = v && typeof v === "object" && !Array.isArray(v) ? { ...(current as object), ...v } : v;
  }
  return out as ChallengeMetrics;
}

const part = (m: ChallengeMetrics, id: PartId) => scoreChallenge(m).parts.find((p) => p.id === id)!;

describe("the weights", () => {
  it("are flow 20, revision 15, finish 15, vocabulary 15, photo 15, originality 20", () => {
    expect(GAME_SCORING.weights).toEqual({ flow: 20, revision: 15, finish: 15, vocabulary: 15, photoUse: 15, originality: 20 });
    expect(Object.values(GAME_SCORING.weights).reduce((a, b) => a + b, 0)).toBe(100);
  });

  it("give a piece that earns everything 100", () => {
    const b = scoreChallenge(metrics());
    expect(b.parts.map((p) => [p.id, p.points, p.max])).toEqual([
      ["flow", 20, 20],
      ["revision", 15, 15],
      ["finish", 15, 15],
      ["vocabulary", 15, 15],
      ["photoUse", 15, 15],
      ["originality", 20, 20],
    ]);
    expect(b).toMatchObject({ subtotal: 100, proseScale: 1, beforePenalty: 100, penalty: "none", total: 100 });
  });

  it("give a piece that earns nothing 0", () => {
    const b = scoreChallenge(
      metrics({
        flow: { activeShare: 0 },
        revision: { deletions: 0, returns: 0 },
        finish: { completeSentence: false, pressedComplete: false },
        vocabulary: { windowedShare: 0.3 },
        photoUse: { matched: [] },
        originality: { percentile: 0 },
      }),
    );
    expect(b.total).toBe(0);
  });
});

describe("originality that cannot be worked out", () => {
  const alone = metrics({ originality: { earlier: 2, percentile: null, distinctness: 0.9 } });

  it("shares its points among the other parts, in whole numbers that still make 100", () => {
    const shares = shareOutWeights(["flow", "revision", "finish", "vocabulary", "photoUse"]);
    expect(shares.originality).toBe(0);
    expect(shares.flow).toBe(25);
    expect(Object.values(shares).reduce((a, b) => a + b, 0)).toBe(100);
    for (const id of ["revision", "finish", "vocabulary", "photoUse"] as const) expect([18, 19]).toContain(shares[id]);
  });

  it("still lets a perfect piece reach 100", () => {
    const b = scoreChallenge(alone);
    expect(b.total).toBe(100);
    expect(b.parts.find((p) => p.id === "originality")).toMatchObject({ value: null, points: 0, max: 0 });
  });

  it("leaves the weights alone when it can be worked out", () => {
    expect(shareOutWeights(["flow", "revision", "finish", "vocabulary", "photoUse", "originality"])).toEqual(GAME_SCORING.weights);
  });

  it("is worth a share of its 20 points when it can", () => {
    expect(part(metrics({ originality: { percentile: 60 } }), "originality").points).toBe(12);
  });
});

describe("each part", () => {
  it("flow: full marks for writing in most stretches of the clock, less for long gaps", () => {
    expect(part(metrics({ flow: { activeShare: 0.85 } }), "flow").points).toBe(20);
    expect(part(metrics({ flow: { activeShare: 0.425 } }), "flow").points).toBe(10);
  });

  it("flow: very uneven output costs up to 40% of it", () => {
    expect(part(metrics({ flow: { unevenness: 0.6 } }), "flow").points).toBe(20);
    expect(part(metrics({ flow: { unevenness: 1.0 } }), "flow").points).toBe(16);
    expect(part(metrics({ flow: { unevenness: 3 } }), "flow").points).toBe(12);
  });

  it("revision: deleting and going back both count, and there is no reward for more than enough", () => {
    expect(part(metrics({ revision: { deletions: 0, returns: 0 } }), "revision").points).toBe(0);
    expect(part(metrics({ revision: { deletions: 3, returns: 0 } }), "revision").value).toBe(0.5);
    expect(part(metrics({ revision: { deletions: 0, returns: 3 } }), "revision").value).toBe(1);
    expect(part(metrics({ revision: { deletions: 500, returns: 90 } }), "revision").points).toBe(15);
  });

  it("finish: a complete last sentence and pressing Complete, each worth something", () => {
    const value = (completeSentence: boolean, pressedComplete: boolean) => part(metrics({ finish: { completeSentence, pressedComplete } }), "finish").value;
    expect(value(true, true)).toBe(1);
    expect(value(true, false)).toBe(0.5);
    expect(value(false, true)).toBe(0.25);
    expect(value(false, false)).toBe(0);
  });

  it("vocabulary: scored on the windowed share of different words", () => {
    expect(part(metrics({ vocabulary: { windowedShare: 0.6 } }), "vocabulary").points).toBe(0);
    expect(part(metrics({ vocabulary: { windowedShare: 0.71 } }), "vocabulary").value).toBeCloseTo(0.5);
    expect(part(metrics({ vocabulary: { windowedShare: 0.82 } }), "vocabulary").points).toBe(15);
  });

  it("photo: three of the photo's words is enough, and more earns nothing extra", () => {
    expect(part(metrics({ photoUse: { matched: [] } }), "photoUse").points).toBe(0);
    expect(part(metrics({ photoUse: { matched: ["barn"] } }), "photoUse").points).toBe(5);
    expect(part(metrics({ photoUse: { matched: ["barn", "sun", "field", "grass", "trees"] } }), "photoUse").points).toBe(15);
  });

  it("no part is ever worth less than nothing or more than its share", () => {
    const wild = metrics({
      flow: { activeShare: 9, unevenness: -4 },
      revision: { deletions: -3, returns: -1 },
      vocabulary: { windowedShare: 7 },
      originality: { percentile: 400 },
    });
    for (const [id, value] of Object.entries(partValues(wild))) {
      expect(value, id).toBeGreaterThanOrEqual(0);
      expect(value, id).toBeLessThanOrEqual(1);
    }
  });
});

describe("is it writing at all", () => {
  it("scales a very short piece in proportion", () => {
    const b = scoreChallenge(metrics({ words: 10 }));
    expect(b.proseScale).toBe(0.25);
    expect(b.proseReasons).toEqual(["short"]);
    expect(b.total).toBe(25);
  });

  it("gives nothing to keyboard noise", () => {
    const b = scoreChallenge(metrics({ prose: { realShare: 0.3 } }));
    expect(b.proseReasons).toEqual(["not-words"]);
    expect(b.total).toBe(0);
  });

  it("scales down real words that are not in sentences", () => {
    const b = scoreChallenge(metrics({ prose: { functionShare: 0.05 } }));
    expect(b.proseReasons).toEqual(["not-sentences"]);
    expect(b.total).toBe(25);
  });

  it("gives an empty piece nothing", () => {
    expect(scoreChallenge(metrics({ words: 0 })).total).toBe(0);
  });

  it("leaves ordinary writing alone", () => {
    expect(scoreChallenge(metrics({ words: 40, prose: { realShare: 0.8, functionShare: 0.2 } })).proseScale).toBe(1);
  });
});

describe("the rules: no pasting, no leaving", () => {
  const paste = (chars: number) => ({ chars, finalChars: chars, finalPct: 1, count: 1 });

  it("finds nothing when nothing was pasted and the writer stayed", () => {
    expect(findOffences(metrics())).toEqual([]);
    expect(scoreChallenge(metrics()).penalty).toBe("none");
  });

  it("halves the score for a few pasted characters", () => {
    const b = scoreChallenge(metrics({ paste: paste(15) }));
    expect(b.offences).toEqual([{ kind: "paste", size: "small" }]);
    expect(b).toMatchObject({ beforePenalty: 100, penalty: "halved", total: 50 });
  });

  it("caps the score at 10 for more pasting than that", () => {
    const b = scoreChallenge(metrics({ paste: paste(16) }));
    expect(b.offences).toEqual([{ kind: "paste", size: "large" }]);
    expect(b).toMatchObject({ penalty: "capped", total: 10 });
  });

  it("halves the score for leaving once, briefly", () => {
    const b = scoreChallenge(metrics({ focus: { leaves: 1, awayMs: 3000 } }));
    expect(b.offences).toEqual([{ kind: "away", size: "small" }]);
    expect(b.total).toBe(50);
  });

  it("caps the score for leaving for longer, or more than once", () => {
    expect(scoreChallenge(metrics({ focus: { leaves: 1, awayMs: 3001 } })).total).toBe(10);
    expect(scoreChallenge(metrics({ focus: { leaves: 2, awayMs: 900 } })).total).toBe(10);
  });

  it("caps the score for one small offence of each kind", () => {
    const b = scoreChallenge(metrics({ paste: paste(4), focus: { leaves: 1, awayMs: 500 } }));
    expect(b.offences).toHaveLength(2);
    expect(b).toMatchObject({ penalty: "capped", total: 10 });
  });

  it("counts text that was pasted and then deleted", () => {
    // Nothing pasted is left in the piece, but 40 characters were pasted along the way.
    const b = scoreChallenge(metrics({ paste: { chars: 40, finalChars: 0, finalPct: 0, count: 1 } }));
    expect(b.penalty).toBe("capped");
  });

  it("a cap is a ceiling, never a floor", () => {
    const weak = metrics({ words: 2, paste: paste(900) });
    expect(scoreChallenge(weak).beforePenalty).toBe(5);
    expect(scoreChallenge(weak).total).toBe(5);
  });

  it("applies the penalty after everything else, rounding to a whole number", () => {
    expect(penaltyFor([])).toBe("none");
    expect(applyPenalty(77, "none")).toBe(77);
    expect(applyPenalty(77, "halved")).toBe(39);
    expect(applyPenalty(77, "capped")).toBe(10);
    expect(applyPenalty(7, "capped")).toBe(7);
  });
});

describe("the config object", () => {
  it("is the only place the numbers live: change it and the score follows", () => {
    const lenient: ScoringConfig = {
      ...GAME_SCORING,
      penalties: { ...GAME_SCORING.penalties, halve: 0.8, cap: 30, smallPasteChars: 100 },
    } as unknown as ScoringConfig;
    const pasted = metrics({ paste: { chars: 60, finalChars: 60, finalPct: 5, count: 1 } });
    expect(scoreChallenge(pasted).total).toBe(10);
    expect(scoreChallenge(pasted, lenient).total).toBe(80);
    expect(scoreChallenge(metrics({ focus: { leaves: 4, awayMs: 60_000 } }), lenient).total).toBe(30);

    const photoHeavy = {
      ...GAME_SCORING,
      weights: { flow: 0, revision: 0, finish: 0, vocabulary: 0, photoUse: 100, originality: 0 },
    } as unknown as ScoringConfig;
    expect(scoreChallenge(metrics({ photoUse: { matched: ["barn"] } }), photoHeavy).total).toBe(33);
  });
});
