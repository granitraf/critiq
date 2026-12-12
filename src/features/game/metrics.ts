/**
 * Everything the results screens show about one timed piece, measured from
 * the writing log and the finished text. Pure: no database, no clock.
 *
 * It leans on the provenance report for what that already counts (typed and
 * pasted characters, pastes, leaving the window, deletions, returns to
 * earlier text) and adds what only the game needs: the rhythm of the five
 * minutes, the ending, the range of words, the photo's words, and how the
 * piece compares with others written about the same photo.
 */
import type { LoggedEvent } from "@/features/provenance/protocol";
import { buildReport } from "@/features/provenance/report";
import { GAME_SCORING, type ScoringConfig } from "./scoring";
import { endsOnSentence, FUNCTION_WORDS, overlap, runs, stem, tokenize, type Lexicon } from "./text";

export type ChallengeMetrics = {
  /** Words in the finished piece. */
  words: number;
  durationMs: number;
  usedMs: number;
  endedBy: "button" | "timer";

  typed: { chars: number; pct: number };
  /** `chars` is the larger of what is pasted in the final text and what was pasted in along the way. */
  paste: { chars: number; finalChars: number; finalPct: number; count: number };
  focus: { leaves: number; awayMs: number };

  flow: {
    /** Characters typed in each stretch of the clock (see GAME_SCORING.flow.bucketMs), across the full time. */
    buckets: number[];
    bucketMs: number;
    /** How many stretches flow is judged over, and how many of them had typing in them. */
    spanBuckets: number;
    activeBuckets: number;
    activeShare: number;
    /** How uneven the output was across those stretches (0 = perfectly even). */
    unevenness: number;
    longestStallMs: number;
  };
  revision: { deletions: number; returns: number; deletedChars: number; typedChars: number };
  finish: { completeSentence: boolean; pressedComplete: boolean; msToSpare: number };
  vocabulary: {
    /** Real words counted, how many of them are different, and that as a share. */
    total: number;
    distinct: number;
    share: number;
    /** The same share measured in a sliding window, which is what is scored. */
    windowedShare: number;
    unusualWord: string | null;
  };
  photoUse: { matched: string[]; keywords: number };
  originality: {
    /** Earlier pieces on the same photo. */
    earlier: number;
    /** "More original than this many percent of them". Null when there are too few to compare. */
    percentile: number | null;
    /** 0 to 1: how little this piece shares with the others. Null when there are none. */
    distinctness: number | null;
  };
  prose: { realShare: number; functionShare: number };
};

export type MeasureInput = {
  /** The whole log of the piece, in order. */
  events: LoggedEvent[];
  text: string;
  finalChars: { typed: number; pasted: number };
  /** Words in the finished piece, as the editor counts them. */
  words: number;
  durationMs: number;
  usedMs: number;
  endedBy: "button" | "timer";
  /** Words that describe the photo. */
  keywords: string[];
  lexicon: Lexicon;
  /** The text of earlier completed pieces about the same photo. */
  earlier: string[];
};

const EDITS: ReadonlySet<string> = new Set(["insert", "replace", "delete", "paste", "drop", "move", "undo", "redo"]);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

/** The events of the challenge itself: from the first edit to the end of the time. */
export function challengeWindow(events: LoggedEvent[], durationMs: number): { startT: number | null; events: LoggedEvent[] } {
  const first = events.findIndex((e) => EDITS.has(e.type));
  if (first < 0) return { startT: null, events: [] };
  const startT = events[first].t;
  return { startT, events: events.slice(first).filter((e) => e.t - startT <= durationMs) };
}

/**
 * Closing the page and opening it again. The report cannot know how long
 * that was, so it leaves it out; in a timed game it is time away like any
 * other, measured from the last thing logged before the page closed.
 */
export function reloadGaps(events: LoggedEvent[]): { leaves: number; awayMs: number } {
  let leaves = 0;
  let awayMs = 0;
  for (let i = 1; i < events.length; i++) {
    if (events[i].type !== "session") continue;
    const before = events[i - 1];
    awayMs += Math.max(0, events[i].t - before.t);
    // If the log already shows the window being left, the report has counted that leave.
    if (before.type !== "blur" && before.type !== "hidden") leaves++;
  }
  return { leaves, awayMs };
}

function measureFlow(events: LoggedEvent[], startT: number | null, durationMs: number, usedMs: number, config: ScoringConfig) {
  const { bucketMs, minSpanMs } = config.flow;
  const count = Math.max(1, Math.ceil(durationMs / bucketMs));
  const buckets = new Array<number>(count).fill(0);
  let lastTypedAt = startT ?? 0;
  let longestStallMs = 0;
  if (startT !== null) {
    for (const e of events) {
      if (e.type !== "insert" && e.type !== "replace") continue;
      const typed = Math.max(0, num(e.payload.ins) - num(e.payload.insPasted));
      if (typed === 0) continue;
      const offset = e.t - startT;
      buckets[Math.min(count - 1, Math.max(0, Math.floor(offset / bucketMs)))] += typed;
      longestStallMs = Math.max(longestStallMs, e.t - lastTypedAt);
      lastTypedAt = e.t;
    }
    longestStallMs = Math.max(longestStallMs, startT + usedMs - lastTypedAt);
  }

  const spanBuckets = Math.min(count, Math.max(1, Math.ceil(Math.max(usedMs, Math.min(minSpanMs, durationMs)) / bucketMs)));
  const span = buckets.slice(0, spanBuckets);
  const activeBuckets = span.filter((n) => n > 0).length;
  const mean = span.reduce((a, b) => a + b, 0) / spanBuckets;
  const variance = span.reduce((a, b) => a + (b - mean) ** 2, 0) / spanBuckets;
  return {
    buckets,
    bucketMs,
    spanBuckets,
    activeBuckets,
    activeShare: activeBuckets / spanBuckets,
    unevenness: mean > 0 ? Math.sqrt(variance) / mean : 0,
    longestStallMs: Math.max(0, longestStallMs),
  };
}

function measureWords(text: string, lexicon: Lexicon, config: ScoringConfig) {
  const tokens = tokenize(text);
  const real: string[] = [];
  let unknown = 0;
  let functionWords = 0;
  let unusual: { word: string; size: number } | null = null;

  for (const token of tokens) {
    const size = lexicon.size(token.word);
    if (FUNCTION_WORDS.has(token.word)) functionWords++;
    if (size === null) {
      // A capitalised word in the middle of a sentence is taken for a name: neither real nor nonsense.
      if (!(token.capital && !token.opensSentence)) unknown++;
      continue;
    }
    real.push(token.word);
    if (token.word.length >= config.vocabulary.unusualMinLength && !FUNCTION_WORDS.has(token.word)) {
      if (!unusual || size > unusual.size || (size === unusual.size && token.word.length > unusual.word.length)) unusual = { word: token.word, size };
    }
  }

  const stems = real.map(stem);
  const distinct = new Set(stems).size;
  const window = config.vocabulary.window;
  let windowedShare = real.length ? distinct / real.length : 0;
  if (stems.length > window) {
    let sum = 0;
    for (let i = 0; i + window <= stems.length; i++) sum += new Set(stems.slice(i, i + window)).size / window;
    windowedShare = sum / (stems.length - window + 1);
  }

  return {
    tokens,
    stems,
    vocabulary: { total: real.length, distinct, share: real.length ? distinct / real.length : 0, windowedShare, unusualWord: unusual?.word ?? null },
    prose: {
      realShare: real.length + unknown > 0 ? real.length / (real.length + unknown) : 0,
      functionShare: tokens.length ? functionWords / tokens.length : 0,
    },
  };
}

type Profile = { words: Set<string>; pairs: Set<string>; triples: Set<string> };

function profile(text: string): Profile {
  const all = tokenize(text).map((t) => stem(t.word));
  return {
    words: new Set(
      tokenize(text)
        .filter((t) => !FUNCTION_WORDS.has(t.word))
        .map((t) => stem(t.word)),
    ),
    pairs: runs(all, 2),
    triples: runs(all, 3),
  };
}

/** How much two pieces share, 0 to 1, by words, pairs of words and runs of three. */
export function shared(a: Profile, b: Profile, config: ScoringConfig = GAME_SCORING): number {
  const { mix } = config.originality;
  return mix.words * overlap(a.words, b.words) + mix.pairs * overlap(a.pairs, b.pairs) + mix.triples * overlap(a.triples, b.triples);
}

/**
 * Compare a piece with the earlier ones on the same photo. Every piece,
 * this one included, is measured against all the others in the same way,
 * and this one is then ranked among them.
 */
export function measureOriginality(text: string, earlier: string[], config: ScoringConfig = GAME_SCORING): ChallengeMetrics["originality"] {
  const pool = earlier.slice(-config.originality.poolLimit);
  if (pool.length === 0) return { earlier: 0, percentile: null, distinctness: null };

  const profiles = [profile(text), ...pool.map(profile)];
  const n = profiles.length;
  const sums = new Array<number>(n).fill(0);
  const closest = new Array<number>(n).fill(0);
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const s = shared(profiles[i], profiles[j], config);
      sums[i] += s;
      sums[j] += s;
      closest[i] = Math.max(closest[i], s);
      closest[j] = Math.max(closest[j], s);
    }
  }
  const { closestShare } = config.originality;
  const distinctness = sums.map((sum, i) => 1 - (closestShare * closest[i] + (1 - closestShare) * (sum / (n - 1))));
  if (pool.length < config.originality.minEarlier) return { earlier: earlier.length, percentile: null, distinctness: distinctness[0] };

  const lower = distinctness.slice(1).filter((d) => d < distinctness[0]).length;
  return { earlier: earlier.length, percentile: Math.round((lower / pool.length) * 100), distinctness: distinctness[0] };
}

export function measureChallenge(input: MeasureInput, config: ScoringConfig = GAME_SCORING): ChallengeMetrics {
  const { durationMs, endedBy } = input;
  const usedMs = Math.max(0, Math.min(durationMs, input.usedMs));
  const window = challengeWindow(input.events, durationMs);
  // If the writer was away when the clock stopped, that stretch ends with the clock.
  const endT = (window.startT ?? 0) + usedMs;
  const closing: LoggedEvent[] =
    window.startT === null
      ? []
      : (["focus", "visible"] as const).map((type, i) => ({ seq: -1 - i, type, t: Math.max(endT, window.events[window.events.length - 1].t), payload: {} }));
  const report = buildReport([...window.events, ...closing], input.finalChars);
  const gaps = reloadGaps(window.events);
  const { stems, vocabulary, prose } = measureWords(input.text, input.lexicon, config);

  const written = new Set(stems);
  // A keyword counts once, however it is spelled in the list ("Barn", "barn", "barns").
  const keywordStems = input.keywords.map((keyword) => stem(keyword.trim().toLowerCase()));
  const matched = input.keywords.filter((_, i) => keywordStems.indexOf(keywordStems[i]) === i && written.has(keywordStems[i]));

  return {
    words: input.words,
    durationMs,
    usedMs,
    endedBy,
    typed: { chars: report.chars.typed, pct: report.chars.typedPct },
    paste: {
      chars: Math.max(report.chars.pasted, report.pastes.chars),
      finalChars: report.chars.pasted,
      finalPct: report.chars.pastedPct,
      count: report.pastes.count,
    },
    focus: { leaves: report.focus.leaves + gaps.leaves, awayMs: report.focus.awayMs + gaps.awayMs },
    flow: measureFlow(window.events, window.startT, durationMs, usedMs, config),
    revision: {
      deletions: report.edits.deletions,
      returns: report.edits.revisions,
      deletedChars: report.edits.deletedChars,
      typedChars: report.edits.typedChars,
    },
    finish: {
      completeSentence: endsOnSentence(input.text),
      pressedComplete: endedBy === "button",
      msToSpare: endedBy === "button" ? Math.max(0, durationMs - usedMs) : 0,
    },
    vocabulary,
    photoUse: { matched, keywords: input.keywords.length },
    originality: measureOriginality(input.text, input.earlier, config),
    prose,
  };
}
