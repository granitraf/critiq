/**
 * Tidying a piece for print: the slips that fast typing against a clock
 * leaves behind (a sentence the timer cut off, missing capitals and
 * apostrophes, a word typed twice), and nothing else. No word the writer
 * chose is swapped for a better one, and nothing is added but punctuation.
 *
 * Pure, and all rules: no outside service reads the writing. The rules are
 * cautious on purpose, so they miss things a person would catch (a wrong
 * tense, "their" for "there"). tests/polish.test.ts holds them to that.
 *
 * The piece itself is never changed. The tidied text is kept beside it, for
 * the book only (src/features/book/entries.server.ts).
 */

export type PolishNote = "cut-off" | "full-stop" | "capitals" | "apostrophes" | "spelling" | "repeats" | "articles" | "spacing";

/** What each kind of slip is called on the page. */
export const NOTE_LABELS: Record<PolishNote, string> = {
  "cut-off": "the last sentence is unfinished",
  "full-stop": "no full stop at the end",
  capitals: "missing capital letters",
  apostrophes: "missing apostrophes",
  spelling: "spelling",
  repeats: "a word typed twice",
  articles: "a for an",
  spacing: "spacing",
};

export type Polished = { text: string; notes: PolishNote[] };

/** Keeps the capital of the word being replaced. */
const likeCase = (from: string, to: string) => (/^[A-Z]/.test(from) ? to[0].toUpperCase() + to.slice(1) : to);

/* ---- Spacing ------------------------------------------------------------------------- */

function spacing(text: string): string {
  return text
    .split("\n")
    .map((line) =>
      line
        .replace(/[ \t ]{2,}/g, " ")
        .replace(/ +([,;])/g, "$1")
        .replace(/ +([.:!?])(?=\s|$|["'”’)])/g, "$1")
        .replace(/([A-Za-z]),(?=[A-Za-z])/g, "$1, ")
        .replace(/([a-z]{2}[.!?])(?=[A-Z][a-z])/g, "$1 ")
        .trim(),
    )
    .join("\n")
    .replace(/\n+$/, "");
}

/* ---- Spelling: only slips with one possible meaning ---------------------------------- */

const SPELLING: Record<string, string> = {
  teh: "the",
  hte: "the",
  adn: "and",
  nad: "and",
  alot: "a lot",
  becuase: "because",
  beacuse: "because",
  becasue: "because",
  wich: "which",
  whcih: "which",
  thier: "their",
  taht: "that",
  thta: "that",
  waht: "what",
  wiht: "with",
  freind: "friend",
  wierd: "weird",
  recieve: "receive",
  beleive: "believe",
  definately: "definitely",
  seperate: "separate",
  untill: "until",
  occured: "occurred",
  begining: "beginning",
  tommorow: "tomorrow",
  tomorow: "tomorrow",
  realy: "really",
  truely: "truly",
  goverment: "government",
  enviroment: "environment",
  diffrent: "different",
  intresting: "interesting",
  rember: "remember",
  remeber: "remember",
  somthing: "something",
  peice: "piece",
  poeple: "people",
  peopel: "people",
  acheive: "achieve",
  neccessary: "necessary",
  suprise: "surprise",
};
const SPELLING_RE = new RegExp(`\\b(${Object.keys(SPELLING).join("|")})\\b`, "gi");

const spelling = (text: string) => text.replace(SPELLING_RE, (word) => likeCase(word, SPELLING[word.toLowerCase()]));

/* ---- Apostrophes, and I ------------------------------------------------------------- */

/** Left out on purpose, being words of their own: its, were, well, hell, shell, ill, id, lets. */
const CONTRACTIONS: Record<string, string> = {
  dont: "don't",
  doesnt: "doesn't",
  didnt: "didn't",
  isnt: "isn't",
  wasnt: "wasn't",
  werent: "weren't",
  arent: "aren't",
  couldnt: "couldn't",
  wouldnt: "wouldn't",
  shouldnt: "shouldn't",
  havent: "haven't",
  hasnt: "hasn't",
  hadnt: "hadn't",
  cant: "can't",
  wont: "won't",
  aint: "ain't",
  im: "I'm",
  ive: "I've",
  youre: "you're",
  youve: "you've",
  youll: "you'll",
  theyre: "they're",
  theyve: "they've",
  theyll: "they'll",
  weve: "we've",
  hes: "he's",
  shes: "she's",
  thats: "that's",
  theres: "there's",
  heres: "here's",
  whats: "what's",
  whos: "who's",
  itll: "it'll",
  wouldve: "would've",
  couldve: "could've",
  shouldve: "should've",
};
const CONTRACTION_RE = new RegExp(`\\b(${Object.keys(CONTRACTIONS).join("|")})\\b`, "gi");

function apostrophes(text: string): string {
  // The writer's own kind of apostrophe, if they used one.
  const mark = text.includes("’") ? "’" : "'";
  return text
    .replace(CONTRACTION_RE, (word) => {
      const fixed = CONTRACTIONS[word.toLowerCase()].replace("'", mark);
      return fixed.startsWith("I") ? fixed : likeCase(word, fixed);
    })
    .replace(/(^|[\s"“(])i(?=[\s,;:!?]|$|\.(?!\w)|['’](?:m|ve|ll|d)\b)/gm, "$1I");
}

/* ---- A word typed twice -------------------------------------------------------------- */

/** Only small words nobody doubles on purpose ("very very" and "had had" are left alone). */
const REPEATS_RE =
  /\b(the|a|an|and|of|to|in|on|at|for|with|is|was|are|were|it|this|my|his|her|their|our|your|i|we|he|she|they|be|as|by|from|or|but|if|into) +\1\b/gi;

const repeats = (text: string) => text.replace(REPEATS_RE, (pair) => pair.split(/ +/)[0]);

/* ---- A and an ------------------------------------------------------------------------ */

/** Words that can follow "a" without being its noun ("from a to b and back"). */
const NOT_NOUNS = new Set(
  "also about above across after again almost along already although always among another around either even ever every except inside instead into itself often only onto other others otherwise outside over under until unto upon".split(
    " ",
  ),
);

function articles(text: string): string {
  return text.replace(/\b([Aa]n?) +([A-Za-z]+)\b/g, (whole, article: string, word: string) => {
    if (word === word.toUpperCase()) return whole; // "an MRI", "a UFO": said by letter
    const w = word.toLowerCase();
    const an = article.length === 2;
    const silentH = /^(hour|honest|honou?r|heir)/.test(w);
    if (!an && (silentH || (/^[aeio]/.test(w) && w.length >= 4 && !NOT_NOUNS.has(w) && !/^(one|once)/.test(w)))) return `${article}n ${word}`;
    if (an && /^[bcdfgjklmnpqrstvwxyz]/.test(w) && w.length >= 3) return `${article[0]} ${word}`;
    return whole;
  });
}

/* ---- The ending ---------------------------------------------------------------------- */

const ENDED = /[.!?…]["'”’)\]]*$/;
/**
 * Words a sentence cannot end on: if a piece stops on one, the clock stopped
 * it. Kept short. Words that do end sentences ("I didn't want to", "we
 * stayed in", "so did they") are not here, or whole sentences would be cut.
 */
const DANGLING = new Set("the a an and or but nor because although while if into onto between as than my your its our their very i we he she".split(" "));
/** More words to strip from the end of a sentence already known to be unfinished. */
const TRAILING = new Set([
  ...DANGLING,
  ..."so though when where that which who whose of to in on at by for from with about over under through is are was were be been am has have had will would could should can may might must do does did his her this these those they not no".split(
    " ",
  ),
]);

function ending(text: string): { text: string; note: PolishNote | null } {
  const body = text.trimEnd();
  if (!body || ENDED.test(body)) return { text: body, note: null };
  const lastWord = body.match(/([A-Za-z'’]+)$/)?.[1].toLowerCase() ?? "";
  const cutOff = /[,;:\-–—(]$/.test(body) || DANGLING.has(lastWord);
  if (!cutOff) return { text: `${body}.`, note: "full-stop" };

  // Back to the end of the last whole sentence, if there is one.
  let end = -1;
  for (const match of body.matchAll(/[.!?…]["'”’)\]]*(?=\s)/g)) end = match.index + match[0].length;
  if (end > 0) return { text: body.slice(0, end), note: "cut-off" };

  // The whole piece is one unfinished sentence: stop it at its last word that can end one.
  let kept = body;
  for (;;) {
    const next = kept.replace(/[\s,;:\-–—(]+$/, "");
    const word = next.match(/([A-Za-z'’]+)$/)?.[1];
    if (word && TRAILING.has(word.toLowerCase())) kept = next.slice(0, -word.length);
    else {
      kept = next;
      break;
    }
  }
  return kept ? { text: `${kept}.`, note: "cut-off" } : { text: body, note: null };
}

/* ---- Capitals ------------------------------------------------------------------------ */

/** A full stop after one of these does not end a sentence. */
const ABBREVIATIONS = new Set(["etc", "vs", "mr", "mrs", "ms", "dr", "st", "no", "approx", "ca", "cf"]);
/** "iPhone", "eBay": lower case on purpose. */
const mixedCase = (rest: string) => /^[a-z]+[A-Z]/.test(rest);

function capitals(text: string): string {
  return text
    .split("\n")
    .map((line) =>
      line
        .replace(/^(["“(]?)([a-z])/, (whole, open: string, letter: string, at: number) =>
          mixedCase(line.slice(at + open.length)) ? whole : open + letter.toUpperCase(),
        )
        .replace(/([.!?]["”’)]?\s+["“(]?)([a-z])/g, (whole, gap: string, letter: string, at: number) => {
          if (mixedCase(line.slice(at + gap.length))) return whole;
          if (gap[0] === ".") {
            const before = line.slice(0, at);
            if (before.endsWith(".") || before.endsWith("…")) return whole; // trailing off... and carrying on
            const word = before.match(/([A-Za-z.]+)$/)?.[1].toLowerCase() ?? "";
            if (word.length === 1 || word.includes(".") || ABBREVIATIONS.has(word)) return whole; // "p.m. and", "J. smith", "etc. and"
          }
          return gap + letter.toUpperCase();
        }),
    )
    .join("\n");
}

/* ---- All of it ----------------------------------------------------------------------- */

/** The piece tidied for print, and what kinds of slip were found. `notes` is empty when the text reads clean. */
export function polish(original: string): Polished {
  let text = original;
  const notes: PolishNote[] = [];
  const step = (note: PolishNote, fix: (text: string) => string) => {
    const next = fix(text);
    if (next !== text) notes.push(note);
    text = next;
  };
  const end = ending(spacing(text));
  if (end.note) notes.push(end.note);
  // Spacing is judged apart from the ending, which trims too.
  if (spacing(text) !== text.trimEnd()) notes.push("spacing");
  text = end.text;
  step("spelling", spelling);
  step("apostrophes", apostrophes);
  step("repeats", repeats);
  step("articles", articles);
  step("capitals", capitals);
  return { text, notes };
}

/* ---- Showing what changed ------------------------------------------------------------ */

export type Change = { kind: "same" | "cut" | "added"; text: string };

/** How many unchanged words to show either side of a change. */
const CONTEXT = 5;

/**
 * What changed between two versions, word by word, for showing the writer
 * before they agree to it: the words taken out, the words put in, and a few
 * unchanged words around each so the place can be found. Long unchanged
 * stretches are shortened to " … ".
 */
export function changes(before: string, after: string): Change[] {
  const a = before.split(/(\s+)/).filter(Boolean);
  const b = after.split(/(\s+)/).filter(Boolean);
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const x = a.slice(head, a.length - tail);
  const y = b.slice(head, b.length - tail);

  const out: Change[] = [];
  const push = (kind: Change["kind"], text: string) => {
    const last = out[out.length - 1];
    if (last?.kind === kind) last.text += text;
    else out.push({ kind, text });
  };
  for (const token of a.slice(0, head)) push("same", token);

  if (x.length * y.length > 400_000) {
    // Too much changed to line up word by word.
    if (x.length) push("cut", x.join(""));
    if (y.length) push("added", y.join(""));
  } else {
    // Longest common run of words, then walk it.
    const rows = x.length + 1;
    const cols = y.length + 1;
    const table = new Uint16Array(rows * cols);
    for (let i = x.length - 1; i >= 0; i--) {
      for (let j = y.length - 1; j >= 0; j--) {
        table[i * cols + j] = x[i] === y[j] ? table[(i + 1) * cols + j + 1] + 1 : Math.max(table[(i + 1) * cols + j], table[i * cols + j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < x.length || j < y.length) {
      if (i < x.length && j < y.length && x[i] === y[j]) {
        push("same", x[i]);
        i++;
        j++;
      } else if (j >= y.length || (i < x.length && table[(i + 1) * cols + j] >= table[i * cols + j + 1])) push("cut", x[i++]);
      else push("added", y[j++]);
    }
  }
  for (const token of a.slice(a.length - tail)) push("same", token);

  // Keep a few words of context around each change.
  return out.flatMap((part, index) => {
    if (part.kind !== "same") return [part];
    const words = part.text.split(/(\s+)/).filter(Boolean);
    const first = index === 0;
    const last = index === out.length - 1;
    const keep = CONTEXT * 2; // words and the spaces between them
    if (words.length <= (first || last ? keep : keep * 2) + 2) return [part];
    const start = first ? "" : words.slice(0, keep).join("").trimEnd();
    const finish = last ? "" : words.slice(-keep).join("").trimStart();
    return [{ kind: "same" as const, text: `${start}${first ? "… " : last ? " …" : " … "}${finish}` }];
  });
}
