import { describe, expect, it } from "vitest";
import { BOOK_DAYS, chooseForBook } from "@/features/book/book";
import { changes, polish } from "@/features/book/polish";

const fixed = (text: string) => polish(text).text;

describe("tidying a piece for print", () => {
  it("leaves clean writing alone", () => {
    const text = "The light came in low. I didn't move; I watched it, e.g. on the wall.\nThen it went… and I slept.";
    expect(polish(text)).toEqual({ text, notes: [] });
    expect(polish("")).toEqual({ text: "", notes: [] });
  });

  it("drops a sentence the clock cut off, back to the last whole one", () => {
    expect(polish("She closed the door. Then she walked over to the")).toEqual({ text: "She closed the door.", notes: ["cut-off"] });
    expect(fixed("One.\nTwo is done! And three was,")).toBe("One.\nTwo is done!");
  });

  it("stops a lone unfinished sentence at a word that can end it", () => {
    expect(polish("The dog ran down to the")).toEqual({ text: "The dog ran down.", notes: ["cut-off"] });
  });

  it("adds a full stop to a last sentence that only lacks one", () => {
    expect(polish("It rained. We stayed in")).toEqual({ text: "It rained. We stayed in.", notes: ["full-stop"] });
    expect(fixed("He said “go.”")).toBe("He said “go.”");
  });

  it("puts capitals at the start of sentences, and on I", () => {
    expect(polish("the sea was flat. it stayed flat! and i knew it.")).toEqual({
      text: "The sea was flat. It stayed flat! And I knew it.",
      notes: ["apostrophes", "capitals"],
    });
    expect(fixed("We met at 5 p.m. and left. iPhones rang, i.e. mine did.")).toBe("We met at 5 p.m. and left. iPhones rang, i.e. mine did.");
    expect(fixed("It trailed off... and then came back.")).toBe("It trailed off... and then came back.");
  });

  it("restores apostrophes, but not in words that stand without one", () => {
    expect(fixed("I dont know if its well, but im sure theyre here.")).toBe("I don't know if its well, but I'm sure they're here.");
    expect(fixed("We can’t, and she doesnt.")).toBe("We can’t, and she doesn’t.");
  });

  it("fixes doubled small words, slips of spelling, a for an, and spacing", () => {
    expect(fixed("I saw the the boat.")).toBe("I saw the boat.");
    expect(fixed("It was very very cold, and he had had enough.")).toBe("It was very very cold, and he had had enough.");
    expect(fixed("Teh rain was wierd.")).toBe("The rain was weird.");
    expect(fixed("She ate a apple in an car for a hour.")).toBe("She ate an apple in a car for an hour.");
    expect(fixed("A one-off, a university, an MRI, a UFO, an honest man.")).toBe("A one-off, a university, an MRI, a UFO, an honest man.");
    expect(polish("Wait ,what?  Yes.No.")).toEqual({ text: "Wait, what? Yes. No.", notes: ["spacing"] });
  });

  it("never adds or swaps a word of the writer's", () => {
    const text = "i went to teh shop and and i dont think the man their saw me. he was looking at a orange and";
    const words = (s: string) => s.toLowerCase().match(/[a-z]+/g)!;
    const before = new Set([...words(text), "the", "don", "t", "an"]);
    for (const word of words(fixed(text))) expect(before.has(word)).toBe(true);
    // "their" for "there" is beyond the rules: it stays.
    expect(fixed(text)).toContain("their");
  });

  it("is settled after one pass", () => {
    for (const text of ["the the cat sat. it dont care ,and", "a apple.i ate it", "She said hi. then left without a"]) {
      expect(fixed(fixed(text))).toBe(fixed(text));
    }
  });
});

describe("showing what changed", () => {
  it("marks the words taken out and put in", () => {
    expect(changes("I saw teh boat.", "I saw the boat.")).toEqual([
      { kind: "same", text: "I saw " },
      { kind: "cut", text: "teh" },
      { kind: "added", text: "the" },
      { kind: "same", text: " boat." },
    ]);
    expect(changes("Same.", "Same.")).toEqual([{ kind: "same", text: "Same." }]);
  });

  it("shortens long unchanged stretches", () => {
    const long = Array.from({ length: 60 }, (_, i) => `w${i}`).join(" ");
    const out = changes(`${long} teh end`, `${long} the end`);
    expect(out[0]).toEqual({ kind: "same", text: "… w55 w56 w57 w58 w59 " });
    expect(out.slice(1).map((c) => c.kind)).toEqual(["cut", "added", "same"]);
  });
});

describe("choosing pieces for the book", () => {
  const pieces = (n: number, word: Record<number, boolean> = {}) => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, included: word[i] ?? null }));

  it("takes everything while there is room", () => {
    expect(chooseForBook(pieces(3, { 1: false }))).toEqual(["p0", "p1", "p2"]);
    expect(chooseForBook(pieces(BOOK_DAYS))).toHaveLength(BOOK_DAYS);
  });

  it("takes the earliest thirty of more, unless told otherwise", () => {
    expect(chooseForBook(pieces(34))).toEqual(pieces(30).map((p) => p.id));
    const swapped = chooseForBook(pieces(34, { 2: false, 33: true }));
    expect(swapped).toHaveLength(BOOK_DAYS);
    expect(swapped).not.toContain("p2");
    expect(swapped).toContain("p33");
    expect(chooseForBook(pieces(34, { 2: false }))).toHaveLength(BOOK_DAYS - 1);
  });

  it("never goes over thirty", () => {
    expect(chooseForBook(pieces(40, { 35: true, 36: true }))).toHaveLength(BOOK_DAYS);
  });
});
