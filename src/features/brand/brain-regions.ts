/**
 * The five parts of the brain the "Why write" panel lights up in turn: what
 * each is called, where it is, what it does while you write, its colour, and
 * its shape in the millimetres of the standard brain (MNI space: x to the
 * right, y to the front, z up), for brain-scene.ts to draw. Pure data: the
 * page reads the words and colours, the 3D scene reads the shapes.
 *
 * The shapes start from where each region is in a real brain, then are moved
 * just enough to sit wholly inside the drawn model (whose temporal lobes sit a
 * little higher than real ones), so nothing pokes out of its outline.
 */

type Vec = [number, number, number];

export type RegionShape =
  /** A rounded lump, on one side or mirrored onto both. */
  | { kind: "blob"; centre: Vec; radii: Vec; sides: "left" | "both" }
  /** A curved tube along a centre line, mirrored onto both sides; `radius` is at each point. */
  | { kind: "tube"; path: Vec[]; radius: number[]; sides: "both" };

export type BrainRegion = {
  name: string;
  /** For the key under the brain. */
  short: string;
  where: string;
  does: string;
  /** The region's colour, and a lighter one it shades into. */
  colour: string;
  light: string;
  shape: RegionShape;
};

export const REGIONS: BrainRegion[] = [
  {
    name: "Medial prefrontal cortex",
    short: "Medial prefrontal cortex",
    where: "Front of the brain, inner midline surface.",
    does: "The idea generator: imagination, inventing characters, free association.",
    colour: "#8a3ffc",
    light: "#c9a3ff",
    shape: { kind: "blob", centre: [10, 47, 12], radii: [5, 12, 14], sides: "both" },
  },
  {
    name: "Hippocampus",
    short: "Hippocampus",
    where: "Deep inside each temporal lobe, both sides.",
    does: "Pulls up memories and recombines them into new scenes.",
    colour: "#00a37a",
    light: "#5be3b8",
    shape: {
      kind: "tube",
      path: [
        [27, -8, -20],
        [30, -18, -15],
        [30, -28, -9],
        [26, -36, -2],
        [20, -40, 4],
      ],
      radius: [8, 7, 6, 5, 4],
      sides: "both",
    },
  },
  {
    name: "Left inferior frontal gyrus (Broca’s area)",
    short: "Broca’s area",
    where: "Left side, lower frontal lobe, just above the temple.",
    does: "Picks words and builds sentences. It is the most consistently reported region in the writing studies.",
    colour: "#2450ff",
    light: "#7fb0ff",
    shape: { kind: "blob", centre: [-52, 19, 8], radii: [8, 13, 10], sides: "left" },
  },
  {
    name: "Temporal poles",
    short: "Temporal poles",
    where: "Front tips of both temporal lobes.",
    does: "Meaning, associations, and knowledge about people, which is what gives the writing its content.",
    colour: "#ff6b1a",
    light: "#ffc061",
    shape: { kind: "blob", centre: [41, 9, -4], radii: [7, 8, 7], sides: "both" },
  },
  {
    name: "Dorsolateral prefrontal cortex",
    short: "Dorsolateral prefrontal cortex",
    where: "Upper outer frontal lobes, both sides.",
    does: "The editor: judges, filters, and holds the plot in working memory.",
    colour: "#e5298a",
    light: "#ff8fc6",
    shape: { kind: "blob", centre: [42, 34, 30], radii: [10, 15, 12], sides: "both" },
  },
];

/** How long each region stays lit before the next, in milliseconds. */
export const REGION_MS = 5000;
