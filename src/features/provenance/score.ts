/**
 * The "process score": does the log look like someone composing, or like
 * someone copying out text that already existed?
 *
 * Composing is messy: pauses to think, deletions, going back to fix earlier
 * sentences, uneven rhythm. Transcribing (for example retyping an AI answer
 * from another screen) is tidy: start to finish, steady pace, almost no
 * edits. This module only measures that tidiness. It is a hint for a human
 * reader, not proof either way.
 *
 * Everything tunable is in SCORING. The module is pure: events in, score out.
 */
import type { LoggedEvent } from "./protocol";

export const SCORING = {
  /** Below this many typed characters there is too little to judge. */
  minTypedChars: 150,
  /** A gap between keystrokes at least this long counts as a pause. */
  pauseMs: 2000,
  /** Gaps longer than this are breaks, not pauses, and are ignored. */
  breakMs: 5 * 60 * 1000,
  weights: { revision: 35, nonlinear: 25, pauses: 25, rhythm: 15 },
  /** The value at which each signal earns full marks. */
  full: {
    /** deleted characters ÷ typed characters */
    revisionRatio: 0.08,
    /** share of typed characters inserted somewhere other than the end */
    nonlinearShare: 0.1,
    /** pauses per 100 typed characters */
    pausesPer100: 1.2,
    /** variation in keystroke timing (0 = metronome) */
    rhythmFrom: 0.35,
    rhythmTo: 0.85,
  },
  /** All three at once → "looks like transcription". */
  transcription: { maxRevisionRatio: 0.02, minEndShare: 0.97, maxPausesPer100: 0.4 },
  organicFrom: 55,
  transcriptionBelow: 25,
  /** Sustained typing above this (about 180 words a minute) is not a person at a keyboard. */
  maxHumanCpm: 900,
} as const;

export type ProcessFeatures = {
  typedChars: number;
  deletedChars: number;
  /** deletedChars ÷ typedChars */
  revisionRatio: number;
  /** Share of typed characters that were added at the very end of the text. */
  endShare: number;
  pauses: number;
  pausesPer100: number;
  /** Coefficient of variation of the gaps between keystrokes. */
  rhythmVariation: number;
  /** Characters per minute while actually typing. */
  typingCpm: number;
};

export type ProcessSignal = {
  id: "revision" | "nonlinear" | "pauses" | "rhythm";
  label: string;
  value: string;
  points: number;
  max: number;
};

export type ProcessVerdict = "insufficient" | "transcription-like" | "mixed" | "organic";

export type ProcessScore = {
  /** 0–100, higher = more signs of composing. Null when there is too little typing. */
  score: number | null;
  verdict: ProcessVerdict;
  summary: string;
  signals: ProcessSignal[];
  /** Things a reader should know regardless of the score. */
  warnings: string[];
  features: ProcessFeatures;
};

const TYPING: ReadonlySet<string> = new Set(["insert", "replace", "delete"]);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

export function extractProcessFeatures(events: LoggedEvent[]): ProcessFeatures {
  let typedChars = 0;
  let deletedChars = 0;
  let endChars = 0;
  let pauses = 0;
  let prevT: number | null = null;
  const keyGaps: number[] = [];

  for (const e of events) {
    if (e.type === "session") {
      prevT = null; // a new sitting; the gap before it is not a pause
      continue;
    }
    if (!TYPING.has(e.type)) continue;
    const typed = Math.max(0, num(e.payload.ins) - num(e.payload.insPasted));
    typedChars += typed;
    deletedChars += num(e.payload.del);
    if (typed > 0 && num(e.payload.tail) === 0) endChars += typed;

    if (prevT !== null) {
      const gap = e.t - prevT;
      if (gap >= SCORING.pauseMs && gap <= SCORING.breakMs) pauses++;
      else if (gap < SCORING.pauseMs && typed > 0) keyGaps.push(gap);
    }
    prevT = e.t;
  }

  let rhythmVariation = 0;
  let typingCpm = 0;
  if (keyGaps.length >= 2) {
    const mean = keyGaps.reduce((a, b) => a + b, 0) / keyGaps.length;
    const variance = keyGaps.reduce((a, b) => a + (b - mean) ** 2, 0) / keyGaps.length;
    rhythmVariation = mean > 0 ? Math.sqrt(variance) / mean : 0;
    typingCpm = mean > 0 ? 60000 / mean : 0;
  }

  return {
    typedChars,
    deletedChars,
    revisionRatio: typedChars > 0 ? deletedChars / typedChars : 0,
    endShare: typedChars > 0 ? endChars / typedChars : 0,
    pauses,
    pausesPer100: typedChars > 0 ? (pauses / typedChars) * 100 : 0,
    rhythmVariation,
    typingCpm,
  };
}

const pct = (v: number) => `${Math.round(v * 100)}%`;

export function scoreProcess(f: ProcessFeatures): ProcessScore {
  const { weights: w, full } = SCORING;
  const signals: ProcessSignal[] = [
    {
      id: "revision",
      label: "Deleting and rewriting",
      value: `${pct(f.revisionRatio)} of typed characters were deleted`,
      points: Math.round(w.revision * clamp01(f.revisionRatio / full.revisionRatio)),
      max: w.revision,
    },
    {
      id: "nonlinear",
      label: "Going back into earlier text",
      value: `${pct(1 - f.endShare)} of typing happened away from the end`,
      points: Math.round(w.nonlinear * clamp01((1 - f.endShare) / full.nonlinearShare)),
      max: w.nonlinear,
    },
    {
      id: "pauses",
      label: "Pausing to think",
      value: `${f.pauses} pause${f.pauses === 1 ? "" : "s"} of 2 seconds or more`,
      points: Math.round(w.pauses * clamp01(f.pausesPer100 / full.pausesPer100)),
      max: w.pauses,
    },
    {
      id: "rhythm",
      label: "Uneven typing rhythm",
      value:
        f.typingCpm > 0
          ? `${f.rhythmVariation < full.rhythmFrom ? "very even" : f.rhythmVariation < full.rhythmTo ? "somewhat uneven" : "uneven"} pace, about ${Math.round(f.typingCpm)} characters a minute`
          : "not enough typing",
      points: Math.round(w.rhythm * clamp01((f.rhythmVariation - full.rhythmFrom) / (full.rhythmTo - full.rhythmFrom))),
      max: w.rhythm,
    },
  ];

  const warnings: string[] = [];
  if (f.typedChars >= 40 && f.typingCpm > SCORING.maxHumanCpm) {
    warnings.push(
      `Typed at about ${Math.round(f.typingCpm)} characters a minute, which is faster than people type. The keystrokes may have been generated by a program.`,
    );
  }

  if (f.typedChars < SCORING.minTypedChars) {
    return {
      score: null,
      verdict: "insufficient",
      summary: `Too little typing to judge yet (${f.typedChars} of ${SCORING.minTypedChars} characters needed).`,
      signals,
      warnings,
      features: f,
    };
  }

  const score = signals.reduce((sum, s) => sum + s.points, 0);
  const t = SCORING.transcription;
  const tidy = f.revisionRatio <= t.maxRevisionRatio && f.endShare >= t.minEndShare && f.pausesPer100 <= t.maxPausesPer100;

  let verdict: ProcessVerdict;
  let summary: string;
  if (tidy || score < SCORING.transcriptionBelow) {
    verdict = "transcription-like";
    summary =
      "Typed start to finish at a steady pace with almost no pauses or edits. That pattern suggests copying out existing text rather than composing it.";
  } else if (score >= SCORING.organicFrom) {
    verdict = "organic";
    summary = "Pauses, deletions and returns to earlier text throughout. This looks like someone working the text out as they wrote.";
  } else {
    verdict = "mixed";
    summary = "Some signs of composing, but stretches were typed straight through with few edits.";
  }
  return { score, verdict, summary, signals, warnings, features: f };
}
