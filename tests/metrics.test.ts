/**
 * What the results screens show is measured from the writing log and the
 * finished text. These tests build logs by hand and check the measurements,
 * and that counting alone is enough to keep nonsense from scoring well.
 */
import { describe, expect, it } from "vitest";
import { getLexicon } from "@/features/game/lexicon.server";
import { challengeWindow, measureChallenge, measureOriginality, reloadGaps, type MeasureInput } from "@/features/game/metrics";
import { scoreChallenge } from "@/features/game/scoring";
import { endsOnSentence, firstLine, makeLexicon, stem, tokenize } from "@/features/game/text";
import type { EventType, LoggedEvent } from "@/features/provenance/protocol";

const T0 = 1_800_000_000_000;
const FIVE = 300_000;
const lexicon = getLexicon();

function logBuilder() {
  const events: LoggedEvent[] = [];
  let t = T0;
  const api = {
    events,
    wait(ms: number) {
      t += ms;
      return api;
    },
    add(type: EventType, payload: Record<string, unknown> = {}) {
      events.push({ seq: events.length, type, t, payload });
      return api;
    },
    type(count: number, gap = 150, tail = 0) {
      for (let i = 0; i < count; i++) api.wait(gap).add("insert", { ins: 1, del: 0, insPasted: 0, tail });
      return api;
    },
    backspace(count: number, gap = 120, tail = 0) {
      for (let i = 0; i < count; i++) api.wait(gap).add("delete", { ins: 0, del: 1, insPasted: 0, tail });
      return api;
    },
    paste(len: number) {
      return api.add("paste", { ins: len, del: 0, insPasted: len, tail: 0 });
    },
  };
  return api.add("session");
}

const BARN = `The barn sits at the edge of the field, and the morning sun throws long shadows across the grass. Nobody has opened its doors in years. I think about the people who planted the orchard, and whether they knew how patient the trees would be.`;
const BARN_KEYWORDS = ["barn", "field", "trees", "orchard", "sun", "shadows", "grass", "morning"];

function measure(over: Partial<MeasureInput> = {}) {
  const text = over.text ?? BARN;
  return measureChallenge({
    events: logBuilder().type(text.length).events,
    text,
    finalChars: { typed: text.length, pasted: 0 },
    words: tokenize(text).length,
    durationMs: FIVE,
    usedMs: 60_000,
    endedBy: "button",
    keywords: BARN_KEYWORDS,
    lexicon,
    earlier: [],
    ...over,
  });
}

describe("counting words", () => {
  it("splits a text into words, keeping shortenings whole", () => {
    expect(tokenize("Don’t stop. The dog's bowl — 3 of them!").map((t) => t.word)).toEqual(["don't", "stop", "the", "dog's", "bowl", "of", "them"]);
  });

  it("knows which words open a sentence", () => {
    const tokens = tokenize("We met Marta. She laughed");
    expect(tokens.map((t) => t.opensSentence)).toEqual([true, false, false, true, false]);
    expect(tokens.map((t) => t.capital)).toEqual([true, false, true, true, false]);
  });

  it("treats forms of a word as the same word", () => {
    expect(new Set(["shadow", "shadows", "shadowed", "shadowing"].map(stem)).size).toBe(1);
    expect(stem("running")).toBe(stem("run"));
    expect(stem("stories")).toBe(stem("story"));
    expect(stem("hoped")).toBe(stem("hope"));
    expect(stem("barn")).not.toBe(stem("bar"));
  });

  it("knows whether a piece stops at the end of a sentence", () => {
    expect(endsOnSentence("It was over.")).toBe(true);
    expect(endsOnSentence("“Is it over?”  ")).toBe(true);
    expect(endsOnSentence("It was almost")).toBe(false);
    expect(endsOnSentence("")).toBe(false);
  });

  it("takes the first line of a piece, cut at a word if it runs on", () => {
    expect(firstLine("The barn sits there. Nobody comes.")).toBe("The barn sits there.");
    expect(firstLine("\n\nJust a title\nand more")).toBe("Just a title");
    const long = firstLine("word ".repeat(60));
    expect(long.length).toBeLessThanOrEqual(91);
    expect(long.endsWith("…")).toBe(true);
  });
});

describe("the word list", () => {
  it("knows ordinary words, shortenings and possessives, and how common they are", () => {
    for (const word of ["the", "barn", "shadows", "don't", "i", "i'm", "barn's", "orchard"]) expect(lexicon.size(word), word).not.toBeNull();
    expect(lexicon.size("the")).toBe(10);
    expect(lexicon.size("lichen")!).toBeGreaterThan(lexicon.size("grass")!);
  });

  it("has never heard of keyboard noise", () => {
    for (const word of ["asdf", "qwrt", "zxcvb", "hjkl", "fjdksl"]) expect(lexicon.size(word), word).toBeNull();
  });

  it("keeps the commonest size when a word is listed twice", () => {
    expect(makeLexicon({ "50": "barn owl", "10": "barn" }).size("barn")).toBe(10);
  });
});

describe("the part of the log that is the challenge", () => {
  it("starts at the first edit, not when the page was opened", () => {
    const log = logBuilder().wait(40_000).add("cursor").wait(5000).type(3, 1000);
    const window = challengeWindow(log.events, FIVE);
    expect(window.startT).toBe(T0 + 46_000);
    expect(window.events).toHaveLength(3);
  });

  it("stops at the end of the time allowed", () => {
    const log = logBuilder()
      .type(1)
      .wait(FIVE - 1000)
      .type(1, 0)
      .wait(2000)
      .type(1, 0);
    expect(challengeWindow(log.events, FIVE).events).toHaveLength(2);
  });

  it("is empty when nothing was written", () => {
    expect(challengeWindow(logBuilder().add("cursor").events, FIVE)).toEqual({ startT: null, events: [] });
  });
});

describe("a plain, honest piece", () => {
  const m = measure();

  it("counts its words, its time and how it ended", () => {
    expect(m.words).toBe(45);
    expect(m).toMatchObject({ durationMs: FIVE, usedMs: 60_000, endedBy: "button" });
    expect(m.finish).toEqual({ completeSentence: true, pressedComplete: true, msToSpare: 240_000 });
  });

  it("is all typed, with nothing pasted and no time away", () => {
    expect(m.typed).toEqual({ chars: BARN.length, pct: 100 });
    expect(m.paste).toEqual({ chars: 0, finalChars: 0, finalPct: 0, count: 0 });
    expect(m.focus).toEqual({ leaves: 0, awayMs: 0 });
  });

  it("finds the photo's words in it, whatever form they take", () => {
    expect(m.photoUse.matched).toEqual(BARN_KEYWORDS);
    expect(measure({ text: "A shadowed barn.", keywords: ["shadows", "Barn", "barn", "sea"] }).photoUse).toEqual({ matched: ["shadows", "Barn"], keywords: 4 });
  });

  it("reads as real sentences", () => {
    expect(m.prose.realShare).toBe(1);
    expect(m.prose.functionShare).toBeGreaterThan(0.3);
    expect(scoreChallenge(m).proseScale).toBe(1);
  });

  it("has too few other pieces to be compared", () => {
    expect(m.originality).toEqual({ earlier: 0, percentile: null, distinctness: null });
  });
});

describe("pasting", () => {
  it("counts pasted text that is still in the piece", () => {
    const log = logBuilder().type(100).paste(12).type(100);
    const m = measure({ events: log.events, finalChars: { typed: 200, pasted: 12 } });
    expect(m.paste).toMatchObject({ chars: 12, finalChars: 12, count: 1 });
    expect(scoreChallenge(m).offences).toEqual([{ kind: "paste", size: "small" }]);
  });

  it("counts pasted text that was deleted again", () => {
    const log = logBuilder().type(100).paste(400).backspace(1).type(100);
    const m = measure({ events: log.events, finalChars: { typed: 200, pasted: 0 } });
    expect(m.paste).toMatchObject({ chars: 400, finalChars: 0, finalPct: 0, count: 1 });
    expect(scoreChallenge(m).penalty).toBe("capped");
  });
});

describe("leaving the page", () => {
  it("counts a look at another tab and how long it lasted", () => {
    const log = logBuilder().type(50).add("blur").wait(2000).add("focus").type(50);
    const m = measure({ events: log.events });
    expect(m.focus).toEqual({ leaves: 1, awayMs: 2000 });
    expect(scoreChallenge(m).offences).toEqual([{ kind: "away", size: "small" }]);
  });

  it("counts being away until the clock stops, if the writer never came back", () => {
    const log = logBuilder().type(100, 100).add("hidden");
    const m = measure({ events: log.events, usedMs: FIVE, endedBy: "timer" });
    expect(m.focus.leaves).toBe(1);
    // The first key was at 0.1 s; the tab was hidden 9.9 s later and stayed hidden to the end.
    expect(m.focus.awayMs).toBe(FIVE - 9_900);
  });

  it("does not count time after the clock has stopped", () => {
    const log = logBuilder().type(10, 1000).wait(FIVE).add("blur").wait(60_000).add("focus");
    expect(measure({ events: log.events, usedMs: FIVE, endedBy: "timer" }).focus).toEqual({ leaves: 0, awayMs: 0 });
  });

  it("counts closing the page and opening it again as time away", () => {
    const log = logBuilder().type(20, 500).wait(30_000).add("session").type(20, 500);
    // Opening the page for the first time is not a gap.
    expect(reloadGaps(logBuilder().type(5).events)).toEqual({ leaves: 0, awayMs: 0 });
    const window = challengeWindow(log.events, FIVE).events;
    expect(reloadGaps(window)).toEqual({ leaves: 1, awayMs: 30_000 });
    const m = measure({ events: log.events });
    expect(m.focus).toEqual({ leaves: 1, awayMs: 30_000 });
    expect(scoreChallenge(m).penalty).toBe("capped");
  });

  it("does not count a reload twice when the log already shows the tab being left", () => {
    const log = logBuilder().type(20, 500).add("hidden").wait(2000).add("session").type(20, 500);
    expect(measure({ events: log.events }).focus.leaves).toBe(1);
  });
});

describe("flow", () => {
  it("cuts the time into ten-second stretches and counts the typing in each", () => {
    const log = logBuilder().type(300, 1000);
    const m = measure({ events: log.events, usedMs: FIVE, endedBy: "timer" });
    expect(m.flow.buckets).toHaveLength(30);
    expect(m.flow.buckets.every((n) => n === 10)).toBe(true);
    expect(m.flow).toMatchObject({ spanBuckets: 30, activeBuckets: 30, activeShare: 1, unevenness: 0, longestStallMs: 1000 });
  });

  it("sees a burst followed by nothing", () => {
    const log = logBuilder().type(100, 200);
    const m = measure({ events: log.events, usedMs: FIVE, endedBy: "timer" });
    expect(m.flow).toMatchObject({ spanBuckets: 30, activeBuckets: 2 });
    expect(m.flow.activeShare).toBeCloseTo(2 / 30);
    expect(m.flow.unevenness).toBeGreaterThan(1.4);
    expect(m.flow.longestStallMs).toBe(FIVE - 19_800);
    expect(scoreChallenge(m).parts[0].points).toBeLessThanOrEqual(1);
  });

  it("does not call thirty seconds of typing steady: flow is judged over at least two minutes", () => {
    const log = logBuilder().type(300, 100);
    const m = measure({ events: log.events, usedMs: 30_000 });
    expect(m.flow).toMatchObject({ spanBuckets: 12, activeBuckets: 3, activeShare: 0.25 });
  });

  it("does not count pasted characters as output", () => {
    const log = logBuilder().type(5, 1000).paste(500);
    expect(measure({ events: log.events }).flow.buckets.reduce((a, b) => a + b, 0)).toBe(5);
  });

  it("handles a challenge shorter than two minutes", () => {
    const log = logBuilder().type(20, 1000);
    const m = measure({ events: log.events, durationMs: 20_000, usedMs: 20_000, endedBy: "timer" });
    expect(m.flow.buckets).toHaveLength(2);
    expect(m.flow.spanBuckets).toBe(2);
  });
});

describe("revision", () => {
  it("counts bursts of deleting and returns to earlier text", () => {
    const log = logBuilder().type(40).backspace(6).type(30).wait(6000).backspace(4).type(20).wait(3000).type(8, 150, 60);
    const m = measure({ events: log.events });
    expect(m.revision).toMatchObject({ deletions: 2, returns: 1, deletedChars: 10 });
  });
});

describe("vocabulary", () => {
  it("counts different words, and offers the least common one as the most unusual", () => {
    const m = measure({ text: "The lichen on the barn is grey, and the barn is old, and the grass is grey." });
    expect(m.vocabulary.total).toBe(17);
    expect(m.vocabulary.distinct).toBe(9);
    expect(m.vocabulary.unusualWord).toBe("lichen");
  });

  it("is not fooled by repeating the same few words", () => {
    const m = measure({ text: "the barn and the field and ".repeat(20) });
    expect(m.vocabulary.windowedShare).toBeLessThan(0.15);
    expect(scoreChallenge(m).parts.find((p) => p.id === "vocabulary")!.points).toBe(0);
  });

  it("does not mark a long piece down for being long", () => {
    // The same passage twice has half the share of different words, but reads the same in any window.
    const once = measure({ text: BARN });
    const twice = measure({ text: `${BARN} ${BARN}` });
    expect(twice.vocabulary.share).toBeLessThan(once.vocabulary.share * 0.6);
    expect(twice.vocabulary.windowedShare).toBeGreaterThan(once.vocabulary.windowedShare * 0.85);
  });

  it("takes a capitalised word in the middle of a sentence for a name, not for nonsense", () => {
    const m = measure({ text: "I walked with Zbyszek to the barn." });
    expect(m.prose.realShare).toBe(1);
    expect(m.vocabulary.total).toBe(6);
  });

  it("never offers nonsense as the most unusual word", () => {
    expect(measure({ text: "The barn is xqzvkk and the grass is long." }).vocabulary.unusualWord).not.toBe("xqzvkk");
  });
});

describe("originality", () => {
  const sameOld = [
    "The barn sits in the field and the sun is low over the trees.",
    "The barn sits in the field and the sun is low over the grass.",
    "The old barn sits in the field and the sun is low over the trees.",
    "The barn sits in the field, and the sun is low over the trees today.",
    "The barn sits in a field and the sun is low over the trees.",
  ];
  const different = "My grandmother kept her letters in a biscuit tin, and nobody was allowed to read them until she died.";

  it("is not worked out with fewer than five earlier pieces", () => {
    const o = measureOriginality(different, sameOld.slice(0, 4));
    expect(o.earlier).toBe(4);
    expect(o.percentile).toBeNull();
    expect(o.distinctness).toBeGreaterThan(0.9);
  });

  it("ranks a piece unlike the others above all of them", () => {
    expect(measureOriginality(different, sameOld)).toMatchObject({ earlier: 5, percentile: 100 });
  });

  it("ranks a piece like all the others at or near the bottom", () => {
    const o = measureOriginality("The barn sits in the field and the sun is low over the trees.", [...sameOld, different]);
    expect(o.percentile).toBe(0);
  });

  const varied = [
    different,
    "Rain all week, and the river came up past the second step of the pub.",
    "He sold the tractor in March and regretted it by April.",
    "Two crows argue on the roof while the kettle takes its time.",
    "Nobody told the dog that the sheep had been sold.",
  ];

  it("gives a copy of an earlier piece nothing", () => {
    expect(measureOriginality(different, varied).percentile).toBe(0);
  });

  it("sees through a copy with the sentence turned round", () => {
    const original = "The barn sits in the field and the sun is low over the trees.";
    const turned = "The sun is low over the trees and the barn sits in the field.";
    const copy = measureOriginality(turned, [...varied, original]);
    const fresh = measureOriginality("A fox crossed the yard at noon, bold as a postman.", [...varied, original]);
    expect(copy.percentile).toBeLessThanOrEqual(20);
    expect(copy.distinctness!).toBeLessThan(fresh.distinctness! - 0.2);
    expect(fresh.percentile).toBeGreaterThanOrEqual(50);
  });

  it("is a ranking: among near-identical pieces, even a small change ranks higher", () => {
    const o = measureOriginality("The sun is low over the trees and the barn sits in the field.", [...sameOld, different]);
    expect(o.percentile).toBeGreaterThan(0);
    expect(o.percentile).toBeLessThan(100);
  });
});

describe("nonsense does not score", () => {
  const steady = () => logBuilder().type(280, 1000).backspace(5).type(10, 1000).wait(6000).backspace(5).type(5, 150, 40).events;
  const total = (text: string) =>
    scoreChallenge(measure({ text, events: steady(), usedMs: FIVE - 1000, earlier: [], finalChars: { typed: text.length, pasted: 0 } })).total;

  it("an honest piece written the same way scores well", () => {
    expect(total(`${BARN} ${BARN.replace("barn", "shed").replace("orchard", "garden")}`)).toBeGreaterThan(60);
  });

  it("keyboard mashing scores nothing", () => {
    expect(total("asdf qwer zxcv hjkl fjdk slal qpwo eiru tyal skdj ".repeat(8) + ".")).toBe(0);
  });

  it("a list of rare words scores nothing, because it is not sentences", () => {
    const rare = "lichen obelisk zephyr quagmire talisman vestibule parapet gossamer tincture bramble ";
    expect(total(rare.repeat(6) + ".")).toBe(0);
  });

  it("the photo's words typed over and over score next to nothing", () => {
    expect(total("barn field trees orchard sun shadows grass morning ".repeat(8) + ".")).toBeLessThanOrEqual(2);
  });

  it("three good words are not a piece", () => {
    expect(total("The barn waits.")).toBeLessThan(10);
  });

  it("mostly noise with a few real words mixed in still scores nothing", () => {
    expect(total("the asdf and qwer of zxcv in hjkl to fjdk a slal ".repeat(6) + ".")).toBe(0);
  });
});
