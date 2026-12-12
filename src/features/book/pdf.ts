/**
 * The book as the two PDFs a printer needs: the pages, and the cover (back,
 * spine and front in one sheet). Server only.
 *
 * Sizes are in points (72 to the inch). Every page is drawn 0.125 in larger
 * than the trimmed book on each edge (the bleed), and nothing that matters
 * sits within half an inch of where the knife falls.
 *
 * The type is Inter (src/features/book/fonts, SIL Open Font License), which
 * may be embedded in a printed file; the site's own Helvetica Neue may not.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import PDFDocument from "pdfkit";

const INCH = 72;
/** Extra paper on every edge, cut off after printing. */
export const BLEED = 0.125 * INCH;
/** The trimmed page: A5 as Lulu cuts it, 5.83 x 8.27 in. */
export const TRIM = { w: 5.83 * INCH, h: 8.27 * INCH };
const PAGE = { w: TRIM.w + BLEED * 2, h: TRIM.h + BLEED * 2 };
/** Margins inside the trimmed page. The inner one is wider: pages curve into the binding. */
const MARGIN = { top: 52, bottom: 58, outer: 44, inner: 60 };
const TEXT_W = TRIM.w - MARGIN.outer - MARGIN.inner;
const TEXT_H = TRIM.h - MARGIN.top - MARGIN.bottom;

const INK = "#211f1c";
const SOFT = "#46423c";
const FAINT = "#8a857d";
const BLUE = "#007aff";

const FONTS = { regular: "Inter_400Regular.ttf", medium: "Inter_500Medium.ttf", semibold: "Inter_600SemiBold.ttf" } as const;
type FontName = keyof typeof FONTS;

let fontFiles: Promise<Record<FontName, Buffer>> | null = null;
/** The font files, read once and kept. */
function loadFonts() {
  fontFiles ??= Promise.all(
    (Object.keys(FONTS) as FontName[]).map(async (name) => [name, await readFile(path.join(process.cwd(), "src/features/book/fonts", FONTS[name]))] as const),
  ).then((pairs) => Object.fromEntries(pairs) as Record<FontName, Buffer>);
  return fontFiles;
}

type Doc = PDFKit.PDFDocument;

async function newDoc(size: [number, number], title: string, author: string): Promise<{ doc: Doc; done: Promise<Buffer> }> {
  const fonts = await loadFonts();
  const doc = new PDFDocument({ size, margin: 0, autoFirstPage: false, info: { Title: title, Author: author, Creator: "critiq" } });
  for (const name of Object.keys(FONTS) as FontName[]) doc.registerFont(name, fonts[name]);
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });
  return { doc, done };
}

type Style = { font: FontName; size: number; color?: string; tracking?: number };

/** Sets the type; `tracking` is in ems (the site sets its headings tight). */
function setType(doc: Doc, style: Style) {
  doc.font(style.font).fontSize(style.size);
  // Before the first page there is nothing to colour; the type is only being measured.
  if (doc.page) doc.fillColor(style.color ?? INK);
  return { characterSpacing: (style.tracking ?? 0) * style.size };
}

/** Text with anything the font cannot draw (emoji, mostly) left out, and odd spaces made plain. */
function printable(doc: Doc, text: string): string {
  const font = (doc as unknown as { _font: { font: { hasGlyphForCodePoint(cp: number): boolean } } })._font.font;
  let out = "";
  for (const ch of text.replace(/[\t ]/g, " ")) {
    if (ch === "\n" || font.hasGlyphForCodePoint(ch.codePointAt(0)!)) out += ch;
  }
  return out;
}

/** Breaks one paragraph into lines that fit `width`, in the type already set. A word longer than a line is split. */
function wrap(doc: Doc, paragraph: string, width: number, options: { characterSpacing: number }): string[] {
  const measure = (s: string) => doc.widthOfString(s, options);
  const lines: string[] = [];
  let line = "";
  for (let word of paragraph.split(/ +/).filter(Boolean)) {
    while (measure(word) > width) {
      // Longer than a whole line: fill what is left of this line, then carry on.
      let cut = word.length - 1;
      while (cut > 1 && measure((line ? `${line} ` : "") + word.slice(0, cut)) > width) cut--;
      lines.push((line ? `${line} ` : "") + word.slice(0, cut));
      line = "";
      word = word.slice(cut);
    }
    const tried = line ? `${line} ${word}` : word;
    if (measure(tried) <= width) line = tried;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** Draws a picture so it fills the box exactly, centred, with whatever overhangs cut off. */
function fill(doc: Doc, picture: Buffer, x: number, y: number, w: number, h: number) {
  const image = (doc as unknown as { openImage(src: Buffer): { width: number; height: number } }).openImage(picture);
  const scale = Math.max(w / image.width, h / image.height);
  const [iw, ih] = [image.width * scale, image.height * scale];
  doc.save();
  doc.rect(x, y, w, h).clip();
  doc.image(picture, x + (w - iw) / 2, y + (h - ih) / 2, { width: iw, height: ih });
  doc.restore();
}

const put = (doc: Doc, text: string, x: number, y: number, options: { characterSpacing: number }, extra: PDFKit.Mixins.TextOptions = {}) =>
  doc.text(text, x, y, { lineBreak: false, ...options, ...extra });

/* ---- The pages ---------------------------------------------------------------------- */

export type BookPiece = {
  title: string;
  /** "Sat 12 Dec 2026". */
  day: string;
  text: string;
  /** The photo's JPEG, or null if it is gone. */
  photo: Buffer | null;
  photographer: string | null;
};

export type InteriorInput = {
  author: string;
  pieces: BookPiece[];
  /** "three minutes": how long each piece was given. */
  length: string;
  words: number;
  /** Share typed by hand, as a whole number, or null. */
  typedPct: number | null;
  /** The fewest pages the printer will bind; blanks make up the difference. */
  minPages: number;
};

const BODY: Style = { font: "regular", size: 10, color: INK };
const LEADING = 15;
const PARA_GAP = 7;
const TITLE: Style = { font: "medium", size: 17, tracking: -0.045 };
const TITLE_LEADING = 20;
const CONTENTS_ROWS = 30;

/** Where the text block starts on a page: right-hand pages (odd) have the binding on their left. */
const textLeft = (pageNo: number) => BLEED + (pageNo % 2 === 1 ? MARGIN.inner : MARGIN.outer);
const TOP = BLEED + MARGIN.top;

/**
 * The inside of the book.
 *
 *   1  title            (right)
 *   2  how it was made  (left)
 *   3  contents         (right; more pages if there are many pieces)
 *   then each piece as a spread: its photo on a left-hand page, its words
 *   facing it, running on if they are long, with a blank where needed so the
 *   next photo is on the left again
 *   last  the photographers, and where it was made
 */
export async function buildInterior(input: InteriorInput): Promise<{ pdf: Buffer; pages: number }> {
  const { doc, done } = await newDoc([PAGE.w, PAGE.h], `${input.author}: the pages`, input.author);
  const count = input.pieces.length;

  // Lay every piece out first, so the contents can name its page.
  const contentsPages = Math.max(1, Math.ceil(count / CONTENTS_ROWS));
  const front = 2 + contentsPages + ((2 + contentsPages) % 2 === 0 ? 1 : 0);
  let next = front + 1; // the first photo: an even, left-hand page
  const plans = input.pieces.map((piece) => {
    const titleOptions = setType(doc, TITLE);
    const titleLines = wrap(doc, printable(doc, piece.title), TEXT_W, titleOptions);
    const bodyOptions = setType(doc, BODY);
    const paragraphs = printable(doc, piece.text)
      .split(/\n+/)
      .map((p) => p.trim())
      .filter(Boolean)
      .map((p) => wrap(doc, p, TEXT_W, bodyOptions));
    // Text pages, each a list of [line, y].
    const pages: [string, number][][] = [[]];
    let y = titleLines.length * TITLE_LEADING + 16;
    for (const [i, lines] of paragraphs.entries()) {
      if (i > 0) y += PARA_GAP;
      for (const line of lines) {
        if (y + LEADING > TEXT_H) {
          pages.push([]);
          y = 0;
        }
        pages[pages.length - 1].push([line, y]);
        y += LEADING;
      }
    }
    const photoPage = next;
    next += 1 + pages.length + (pages.length % 2 === 0 ? 1 : 0);
    return { piece, titleLines, pages, photoPage };
  });

  let pageNo = 0;
  const page = () => {
    doc.addPage({ size: [PAGE.w, PAGE.h], margin: 0 });
    return ++pageNo;
  };
  const folio = (n: number) => {
    const options = setType(doc, { font: "regular", size: 7.5, color: FAINT });
    const label = String(n);
    put(doc, label, n % 2 === 1 ? textLeft(n) + TEXT_W - doc.widthOfString(label, options) : textLeft(n), BLEED + TRIM.h - 36, options);
  };
  const wordmark = (x: number, y: number, size: number, color = INK) =>
    put(doc, "critiq", x, y, setType(doc, { font: "semibold", size, color, tracking: -0.07 }));

  // 1: the title.
  let n = page();
  let x = textLeft(n);
  let options = setType(doc, { font: "medium", size: 34, tracking: -0.055 });
  let y = TOP + 120;
  for (const line of wrap(doc, printable(doc, input.author), TEXT_W, options)) {
    put(doc, line, x, y, options);
    y += 36;
  }
  options = setType(doc, { font: "regular", size: 11, color: SOFT, tracking: -0.02 });
  put(
    doc,
    `${countWord(count)} ${count === 1 ? "photograph" : "photographs"}, ${countWord(count).toLowerCase()} ${count === 1 ? "piece" : "pieces"}`,
    x,
    y + 10,
    options,
  );
  wordmark(x, BLEED + TRIM.h - MARGIN.bottom - 16, 16);

  // 2: how it was made, at the foot of the page.
  n = page();
  x = textLeft(n);
  options = setType(doc, { font: "regular", size: 8.5, color: SOFT });
  const made = [
    `${input.author} wrote these ${count === 1 ? "words" : "pieces"} one day at a time. Each began with a photograph, the same one given to everybody that day, and a clock: ${input.length} to write whatever it brought up.`,
    `Every keystroke was recorded as it was made. ${input.words.toLocaleString("en-US")} words${input.typedPct === null ? "" : `, ${input.typedPct}% of them typed by hand`}.`,
  ].flatMap((p, i) => [...(i ? [""] : []), ...wrap(doc, printable(doc, p), TEXT_W * 0.8, options)]);
  y = BLEED + TRIM.h - MARGIN.bottom - made.length * 12.5;
  for (const line of made) {
    if (line) put(doc, line, x, y, options);
    y += 12.5;
  }

  // 3: the contents.
  for (let c = 0; c < contentsPages; c++) {
    n = page();
    x = textLeft(n);
    put(doc, c === 0 ? "Contents" : "Contents, continued", x, TOP, setType(doc, { font: "medium", size: 17, tracking: -0.045 }));
    y = TOP + 40;
    for (const plan of plans.slice(c * CONTENTS_ROWS, (c + 1) * CONTENTS_ROWS)) {
      options = setType(doc, { font: "regular", size: 7.5, color: FAINT });
      put(doc, plan.piece.day, x, y + 1.5, options);
      const number = String(plan.photoPage + 1);
      put(doc, number, x + TEXT_W - doc.widthOfString(number, options), y + 1.5, options);
      options = setType(doc, { font: "regular", size: 9.5 });
      const room = TEXT_W - 86 - 24;
      let title = printable(doc, plan.piece.title);
      while (title.length > 1 && doc.widthOfString(title, options) > room) title = `${title.slice(0, -2).trimEnd()}…`;
      put(doc, title, x + 86, y, options);
      y += 14.2;
    }
  }
  while (pageNo < front) page();

  // The pieces.
  for (const plan of plans) {
    n = page();
    x = textLeft(n);
    const photoH = (TEXT_W * 2) / 3;
    const photoY = TOP + 64;
    if (plan.piece.photo) fill(doc, plan.piece.photo, x, photoY, TEXT_W, photoH);
    else doc.rect(x, photoY, TEXT_W, photoH).fill("#f0f0ee");
    put(doc, plan.piece.day, x, photoY + photoH + 9, setType(doc, { font: "regular", size: 7.5, color: FAINT }));

    for (const [i, lines] of plan.pages.entries()) {
      n = page();
      x = textLeft(n);
      let top = TOP;
      if (i === 0) {
        options = setType(doc, TITLE);
        for (const line of plan.titleLines) {
          put(doc, line, x, top, options);
          top += TITLE_LEADING;
        }
        top = TOP;
      }
      options = setType(doc, BODY);
      for (const [line, at] of lines) put(doc, line, x, top + at, options);
      folio(n);
    }
    if (plan.pages.length % 2 === 0) page();
  }

  // Blanks up to the printer's minimum, keeping the last page a left-hand one.
  while (pageNo + 1 < input.minPages || (pageNo + 1) % 2 === 1) page();

  // Last: who took the photographs.
  n = page();
  x = textLeft(n);
  const photographers = [...new Set(input.pieces.map((p) => p.photographer).filter((p): p is string => Boolean(p)))];
  y = TOP;
  if (photographers.length) {
    put(doc, "Photographs", x, y, setType(doc, { font: "medium", size: 9 }));
    y += 16;
    options = setType(doc, { font: "regular", size: 8, color: SOFT });
    for (const line of wrap(doc, printable(doc, `${photographers.join(", ")}.`), TEXT_W, options)) {
      put(doc, line, x, y, options);
      y += 12;
    }
  }
  options = setType(doc, { font: "regular", size: 8, color: SOFT });
  put(doc, "Written on critiq: one photograph a day, in your own words.", x, BLEED + TRIM.h - MARGIN.bottom - 34, options);
  wordmark(x, BLEED + TRIM.h - MARGIN.bottom - 16, 16);

  doc.end();
  return { pdf: await done, pages: pageNo };
}

const WORDS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve"];
const TENS: Record<number, string> = { 20: "Twenty", 30: "Thirty", 40: "Forty", 50: "Fifty", 60: "Sixty" };
/** "Thirty" for 30, "Twelve" for 12, and figures where words would be long. */
export const countWord = (n: number) => WORDS[n] ?? TENS[n] ?? String(n);

/* ---- The cover ---------------------------------------------------------------------- */

export const COVER_DESIGNS = ["photo", "type", "grid"] as const;
export type CoverDesign = (typeof COVER_DESIGNS)[number];
export const toCoverDesign = (value: unknown): CoverDesign => COVER_DESIGNS.find((d) => d === value) ?? "photo";

/**
 * How big the cover sheet is, if the printer cannot be asked: both covers
 * and the spine, plus the bleed. Lulu's rule for a paperback's spine is the
 * page count over 444 pages to the inch, plus 0.06 in.
 */
export function coverSize(pages: number): { width: number; height: number } {
  return { width: TRIM.w * 2 + (pages / 444 + 0.06) * INCH + BLEED * 2, height: PAGE.h };
}

export type CoverInput = {
  author: string;
  design: CoverDesign;
  /** How many pieces are in the book. */
  count: number;
  /** JPEGs: the first is the cover photograph; up to twelve make the grid. */
  photos: Buffer[];
  /** The whole sheet, in points, as the printer gave it (or coverSize). */
  width: number;
  height: number;
};

/**
 * The cover as one sheet: the back on the left, the spine, the front on the
 * right. Three designs, the ones drawn on the book builder page:
 *   photo  white, a photograph over the writer's name
 *   type   near black, words only
 *   grid   blue, twelve photographs over the writer's name
 */
export async function buildCover(input: CoverInput): Promise<Buffer> {
  const { doc, done } = await newDoc([input.width, input.height], `${input.author}: the cover`, input.author);
  doc.addPage({ size: [input.width, input.height], margin: 0 });

  const spine = Math.max(0, input.width - BLEED * 2 - TRIM.w * 2);
  const back = { x: BLEED, y: BLEED };
  const frontX = BLEED + TRIM.w + spine;
  const pad = 36;
  const inner = TRIM.w - pad * 2;
  const ground = input.design === "type" ? INK : input.design === "grid" ? BLUE : "#ffffff";
  const light = input.design !== "photo";
  const main = light ? "#ffffff" : INK;
  const quiet = light ? "#ffffff" : FAINT;
  const pieces = `${countWord(input.count)} ${input.count === 1 ? "photograph" : "photographs"}, ${countWord(input.count).toLowerCase()} ${input.count === 1 ? "piece" : "pieces"}`;

  doc.rect(0, 0, input.width, input.height).fill(ground);

  // The front.
  const x = frontX + pad;
  const name = (top: number, size: number) => {
    const options = setType(doc, { font: "medium", size, color: main, tracking: -0.055 });
    let y = top;
    for (const line of wrap(doc, printable(doc, input.author), inner, options)) {
      put(doc, line, x, y, options);
      y += size * 1.04;
    }
    return y;
  };
  if (input.design === "photo") {
    const h = (inner * 2) / 3;
    const top = BLEED + pad + 40;
    if (input.photos[0]) fill(doc, input.photos[0], x, top, inner, h);
    const y = name(top + h + 26, 30);
    put(doc, pieces, x, y + 8, setType(doc, { font: "regular", size: 10, color: quiet, tracking: -0.02 }));
  } else if (input.design === "type") {
    const options = setType(doc, { font: "medium", size: 54, color: main, tracking: -0.06 });
    let y = BLEED + pad + 30;
    for (const line of [`${countWord(input.count)}`, input.count === 1 ? "day," : "days,", "by hand."]) {
      put(doc, line, x, y, options);
      y += 54;
    }
    const small = setType(doc, { font: "regular", size: 11, color: main, tracking: -0.02 });
    put(doc, printable(doc, input.author), x, BLEED + TRIM.h - pad - 14, small);
  } else {
    const cols = 3;
    const gap = 5;
    const cell = (inner - gap * (cols - 1)) / cols;
    const top = BLEED + pad + 10;
    input.photos.slice(0, 12).forEach((photo, i) => {
      fill(doc, photo, x + (i % cols) * (cell + gap), top + Math.floor(i / cols) * (cell + gap), cell, cell);
    });
    name(top + 4 * (cell + gap) + 16, 30);
  }

  // The back: what the book is, and whose press it came off.
  let options = setType(doc, { font: "regular", size: 10, color: main, tracking: -0.02 });
  let y = back.y + pad + 30;
  for (const line of wrap(
    doc,
    `${pieces}. Each one written in a single sitting, against a clock, about the photograph everybody was given that day.`,
    inner * 0.78,
    options,
  )) {
    put(doc, line, back.x + pad, y, options);
    y += 14.5;
  }
  put(doc, "critiq", back.x + pad, back.y + TRIM.h - pad - 20, setType(doc, { font: "semibold", size: 20, color: main, tracking: -0.07 }));

  // The spine, once it is wide enough to print on (80 pages and up): the name, reading down.
  if (spine >= 0.24 * INCH) {
    options = setType(doc, { font: "medium", size: Math.min(10, spine * 0.55), color: main, tracking: -0.02 });
    const label = printable(doc, input.author);
    doc.save();
    doc.translate(BLEED + TRIM.w + spine / 2, BLEED + pad).rotate(90);
    put(doc, label, 0, -doc.currentLineHeight() / 2, options);
    doc.restore();
  }

  doc.end();
  return done;
}
