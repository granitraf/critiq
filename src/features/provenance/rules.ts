/**
 * Pure rules about pasted text. No browser, no database: the editor guard,
 * the server and the tests all call these same functions.
 */
import { Fragment, type Mark, type MarkType, type Node as PMNode, type Schema, Slice } from "@tiptap/pm/model";
import type { StepMap } from "@tiptap/pm/transform";
import { PASTED } from "./pasted-mark";

/**
 * Text arriving in one go without a paste event (phone-keyboard clipboard,
 * dictation, text expanders, scripts) is treated as pasted once it is longer
 * than this many characters.
 */
export const BULK_THRESHOLD = 40;

export type Range = { from: number; to: number };

export function pastedType(schema: Schema): MarkType {
  return schema.marks[PASTED];
}

export function isPasted(node: PMNode): boolean {
  return node.marks.some((m) => m.type.name === PASTED);
}

/** Every stretch of pasted text in the document, as position ranges. */
export function pastedRanges(doc: PMNode): Range[] {
  const out: Range[] = [];
  doc.descendants((node, pos) => {
    if (!node.isText || !isPasted(node)) return;
    const last = out[out.length - 1];
    if (last && last.to === pos) last.to = pos + node.nodeSize;
    else out.push({ from: pos, to: pos + node.nodeSize });
  });
  return out;
}

/** Follow ranges through one edit step, dropping the parts it deleted. */
function surviveStep(ranges: Range[], map: StepMap): Range[] {
  const cuts: Range[] = [];
  map.forEach((oldStart, oldEnd) => cuts.push({ from: oldStart, to: oldEnd }));
  if (cuts.length === 0) return ranges;
  const out: Range[] = [];
  const piece = (from: number, to: number) => {
    const mapped = { from: map.map(from, 1), to: map.map(to, -1) };
    if (mapped.to > mapped.from) out.push(mapped);
  };
  for (const r of ranges) {
    let cur = r.from;
    for (const c of cuts) {
      if (c.to <= cur) continue;
      if (c.from >= r.to) break;
      if (c.from > cur) piece(cur, c.from);
      cur = Math.max(cur, c.to);
      if (cur >= r.to) break;
    }
    if (cur < r.to) piece(cur, r.to);
  }
  return out;
}

/**
 * THE invariant. Given a document, the edit steps applied to it and the
 * result: every pasted character that was not deleted must still be pasted.
 * Deleting pasted text is fine. Un-marking it is not.
 */
export function pastedSurvives(before: PMNode, maps: readonly StepMap[], after: PMNode): boolean {
  let ranges = pastedRanges(before);
  if (ranges.length === 0) return true;
  for (const map of maps) {
    ranges = surviveStep(ranges, map);
    if (ranges.length === 0) return true;
  }
  for (const r of ranges) {
    let ok = true;
    after.nodesBetween(r.from, r.to, (node) => {
      if (node.isText && !isPasted(node)) ok = false;
      return ok;
    });
    if (!ok) return false;
  }
  return true;
}

function mergeRanges(ranges: Range[]): Range[] {
  const sorted = [...ranges].sort((a, b) => a.from - b.from);
  const out: Range[] = [];
  for (const r of sorted) {
    const last = out[out.length - 1];
    if (last && r.from <= last.to) last.to = Math.max(last.to, r.to);
    else out.push({ ...r });
  }
  return out;
}

/**
 * Where the content inserted by the first `count` steps ended up, in the
 * coordinates of the document after ALL the steps.
 */
export function insertedRanges(maps: readonly StepMap[], count = maps.length): Range[] {
  const out: Range[] = [];
  for (let i = 0; i < count; i++) {
    maps[i].forEach((_oldStart, _oldEnd, newStart, newEnd) => {
      let from = newStart;
      let to = newEnd;
      for (let j = i + 1; j < maps.length && to > from; j++) {
        from = maps[j].map(from, 1);
        to = maps[j].map(to, -1);
      }
      if (to > from) out.push({ from, to });
    });
  }
  return mergeRanges(out);
}

/** Count typed vs pasted characters, in the whole document or in ranges. */
export function countText(doc: PMNode, ranges?: Range[]): { typed: number; pasted: number } {
  const total = { typed: 0, pasted: 0 };
  const scan = (from: number, to: number) => {
    doc.nodesBetween(from, to, (node, pos) => {
      if (!node.isText) return;
      const len = Math.min(to, pos + node.nodeSize) - Math.max(from, pos);
      if (len <= 0) return;
      if (isPasted(node)) total.pasted += len;
      else total.typed += len;
    });
  };
  if (ranges) for (const r of ranges) scan(r.from, r.to);
  else scan(0, doc.content.size);
  return total;
}

/**
 * Text plus a parallel typed/pasted mask ("0"/"1" per character). Used to
 * check that text moved inside the editor still carries its original marks.
 */
export type Flat = { text: string; mask: string };

export function flatten(content: Fragment | PMNode): Flat {
  let text = "";
  let mask = "";
  content.descendants((node) => {
    if (!node.isText || !node.text) return;
    text += node.text;
    mask += (isPasted(node) ? "1" : "0").repeat(node.text.length);
  });
  return { text, mask };
}

export function flattenRanges(doc: PMNode, ranges: Range[]): Flat {
  const out: Flat = { text: "", mask: "" };
  for (const r of ranges) {
    const part = flatten(doc.slice(r.from, r.to).content);
    out.text += part.text;
    out.mask += part.mask;
  }
  return out;
}

function markFragment(fragment: Fragment, mark: Mark): Fragment {
  const nodes: PMNode[] = [];
  fragment.forEach((node) => {
    nodes.push(node.isText ? node.mark(mark.addToSet(node.marks)) : node.copy(markFragment(node.content, mark)));
  });
  return Fragment.fromArray(nodes);
}

/** Tag every character of incoming content as pasted, before it lands. */
export function markSlicePasted(slice: Slice, schema: Schema): Slice {
  const mark = pastedType(schema).create();
  return new Slice(markFragment(slice.content, mark), slice.openStart, slice.openEnd);
}
