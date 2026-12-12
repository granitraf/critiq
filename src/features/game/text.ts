/**
 * Plain counting of words in a piece of writing. No AI, no network: every
 * function here is something you could do by hand with a pencil.
 * Pure, shared by the metrics and their tests.
 */

/** The small words that hold English sentences together. */
export const FUNCTION_WORDS: ReadonlySet<string> = new Set(
  `a about above after again against all am an and any are as at be because been before being below between both but by can could
  did do does doing down during each few for from further had has have having he her here hers herself him himself his how i if in
  into is it its itself just me more most my myself no nor not now of off on once only or other our ours ourselves out over own
  same she should so some such than that the their theirs them themselves then there these they this those through to too under
  until up very was we were what when where which while who whom why will with would you your yours yourself yourselves
  one two also even ever never still yet upon without within around toward towards back away maybe perhaps always
  may might must shall us oh`.split(/\s+/),
);

/** Common shortenings, which the word list leaves out. */
const CONTRACTIONS: ReadonlySet<string> = new Set(
  `i'm i've i'll i'd you're you've you'll you'd he's he'll he'd she's she'll she'd it's it'll it'd we're we've we'll we'd
  they're they've they'll they'd that's that'll that'd there's there'll there'd here's what's who's who'd who'll where's when's
  how's why's let's isn't aren't wasn't weren't hasn't haven't hadn't doesn't don't didn't won't wouldn't shan't shouldn't can't
  couldn't mustn't mightn't needn't ain't o'clock ma'am y'all could've should've would've might've must've`.split(/\s+/),
);

export type Token = {
  /** The word in lower case, with straight apostrophes. */
  word: string;
  /** Written with a capital letter. */
  capital: boolean;
  /** First word of a sentence (where a capital means nothing). */
  opensSentence: boolean;
};

/** The words of a text, in order. Numbers and punctuation are left out. */
export function tokenize(text: string): Token[] {
  const clean = text.replace(/[‘’ʼ]/g, "'");
  const tokens: Token[] = [];
  const pattern = /[A-Za-z]+(?:'[A-Za-z]+)*/g;
  let match: RegExpExecArray | null;
  let lastEnd = 0;
  while ((match = pattern.exec(clean))) {
    const between = clean.slice(lastEnd, match.index);
    const opensSentence = tokens.length === 0 || /[.!?\n]/.test(between);
    tokens.push({ word: match[0].toLowerCase(), capital: /^[A-Z]/.test(match[0]), opensSentence });
    lastEnd = match.index + match[0].length;
  }
  return tokens;
}

/**
 * A word list sorted by how common each word is. `size` is the SCOWL size:
 * 10 for the commonest words, up to 70 for words most people would have to
 * look up. Null means the list has never heard of it.
 */
export type Lexicon = { size(word: string): number | null };

export function makeLexicon(bySize: Record<string, string>): Lexicon {
  const sizes = new Map<string, number>();
  for (const [size, words] of Object.entries(bySize)) {
    const n = Number(size);
    for (const word of words.split(" ")) if (word && !sizes.has(word)) sizes.set(word, n);
  }
  return {
    size(word) {
      if (FUNCTION_WORDS.has(word) || CONTRACTIONS.has(word)) return 10;
      const direct = sizes.get(word);
      if (direct !== undefined) return direct;
      // "the barn's roof", "the dogs' bowls"
      const base = word.replace(/'s$|'$/, "");
      if (base !== word) return sizes.get(base) ?? null;
      return null;
    },
  };
}

/**
 * A rough word stem, so "shadows", "shadowed" and "shadow" count as the same
 * word. It is deliberately simple; it only has to be the same on both sides
 * of a comparison.
 */
export function stem(word: string): string {
  let w = word.replace(/'s$|'$/, "");
  if (w.length > 4 && w.endsWith("ies")) return `${w.slice(0, -3)}y`;
  if (w.length > 5 && w.endsWith("ing")) w = w.slice(0, -3);
  else if (w.length > 4 && w.endsWith("ed")) w = w.slice(0, -2);
  else if (w.length > 4 && w.endsWith("es") && /(s|x|z|ch|sh)es$/.test(w)) w = w.slice(0, -2);
  else if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) w = w.slice(0, -1);
  // "running" → "runn" → "run"; "hoped"/"hoping" → "hop", "hope" → "hop"
  if (w.length > 3 && /([b-df-hj-np-tv-z])\1$/.test(w) && !/(ll|ss|ff|zz)$/.test(w)) w = w.slice(0, -1);
  if (w.length > 3 && w.endsWith("e")) w = w.slice(0, -1);
  return w;
}

/** Every run of `n` words in a row, as a set. */
export function runs(words: string[], n: number): Set<string> {
  const out = new Set<string>();
  for (let i = 0; i + n <= words.length; i++) out.add(words.slice(i, i + n).join(" "));
  return out;
}

/** How much two sets share: 0 = nothing in common, 1 = identical. */
export function overlap(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  let shared = 0;
  for (const item of small) if (large.has(item)) shared++;
  return shared / (a.size + b.size - shared);
}

/** Does the text stop at the end of a sentence (allowing a closing quote or bracket)? */
export function endsOnSentence(text: string): boolean {
  return /[.!?…]["'”’)\]]*$/.test(text.trim());
}

/** The first line of a piece, shortened if it runs on. */
export function firstLine(text: string, max = 90): string {
  const line = text.trim().split(/\n/)[0]?.trim() ?? "";
  const sentence = line.match(/^.*?[.!?…](?=\s|$)/)?.[0] ?? line;
  if (sentence.length <= max) return sentence;
  return `${sentence.slice(0, max).replace(/\s+\S*$/, "")}…`;
}
