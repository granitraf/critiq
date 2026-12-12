// Builds src/features/game/words.json: the English word list the game uses
// to tell real words from keyboard noise, and common words from unusual ones.
//
// The words come from SCOWL (http://wordlist.aspell.net), by way of the
// npm package "wordlist-english". SCOWL sorts words into sizes: size 10 is
// the few thousand words everybody uses, size 70 reaches words most people
// would have to look up. The game treats a higher size as "more unusual".
// SCOWL's licence is in SCOWL-Copyright.txt beside this file.
//
// To rebuild (only needed if you want a different list):
//   mkdir /tmp/words && cd /tmp/words
//   npm pack wordlist-english@1.2.1 && tar -xzf wordlist-english-1.2.1.tgz
//   node scripts/words/build-words.mjs /tmp/words/package

import { readFileSync, writeFileSync, copyFileSync } from "node:fs";
import path from "node:path";

const source = process.argv[2];
if (!source) {
  console.error("Say where the unpacked wordlist-english package is. See the notes at the top of this file.");
  process.exit(1);
}

const SIZES = [10, 20, 35, 40, 50, 55, 60, 70];
const DIALECTS = ["english", "american", "british", "canadian", "australian"];

const seen = new Set();
const out = {};
let total = 0;
for (const size of SIZES) {
  const words = [];
  for (const dialect of DIALECTS) {
    const list = JSON.parse(readFileSync(path.join(source, `${dialect}-words-${size}.json`), "utf8"));
    for (const raw of list) {
      const word = String(raw).toLowerCase();
      // Plain words only: letters, with apostrophes inside ("don't").
      if (!/^[a-z]+(?:'[a-z]+)*$/.test(word) || seen.has(word)) continue;
      seen.add(word);
      words.push(word);
    }
  }
  words.sort();
  out[size] = words.join(" ");
  total += words.length;
}

const root = path.join(import.meta.dirname, "../..");
writeFileSync(path.join(root, "src/features/game/words.json"), JSON.stringify(out) + "\n");
copyFileSync(path.join(source, "Copyright"), path.join(import.meta.dirname, "SCOWL-Copyright.txt"));
console.log(`${total} words in ${SIZES.length} sizes.`);
