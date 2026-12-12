/**
 * The English word list, loaded once. Server only: it is about a megabyte,
 * so nothing that runs in the browser may import this file.
 * The list is built by scripts/words/build-words.mjs.
 */
import words from "./words.json";
import { makeLexicon, type Lexicon } from "./text";

let lexicon: Lexicon | null = null;

export function getLexicon(): Lexicon {
  lexicon ??= makeLexicon(words as Record<string, string>);
  return lexicon;
}
