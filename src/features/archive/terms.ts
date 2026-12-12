/**
 * The words one piece could be linked to another by, for the web view of the
 * archive: its photo's keywords and the telling words of its text (not the
 * small words, and not the everyday filler every piece has). Pure.
 */
import { getPhoto } from "@/features/game/daily";
import { FUNCTION_WORDS, stem, tokenize } from "@/features/game/text";

/** Words too ordinary to say two pieces have something in common. */
const FILLER: ReadonlySet<string> = new Set(
  `like know think really thing things time times going want wanted make made look looked looking little much well said says
  went come came take took felt feel feels seem seemed something nothing anything everything someone anyone everyone people
  first last right good there here where then they them were been being have just even still back away into onto over also
  very quite maybe though through about would could should will shall might must again always never ever kind sort same other
  another each many most more less some such that this these those what when which while with without your yours their
  theirs don't didn't can't it's i'm that's there's gets got getting give gave goes done doing tell told says saying`.split(/\s+/),
);

/**
 * Each term once, by its stem ("waves" and "wave" are one), mapped to the
 * word as first met, to label a link with.
 */
export function pieceTerms(doc: { photoId: string | null; text: string }): Map<string, string> {
  const terms = new Map<string, string>();
  const add = (word: string) => {
    const key = stem(word);
    if (!terms.has(key)) terms.set(key, word);
  };
  for (const keyword of getPhoto(doc.photoId)?.keywords ?? []) add(keyword);
  for (const { word } of tokenize(doc.text)) {
    if (word.length >= 4 && !word.includes("'") && !FUNCTION_WORDS.has(word) && !FILLER.has(word)) add(word);
  }
  return terms;
}
