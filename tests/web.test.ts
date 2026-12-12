import { describe, expect, it } from "vitest";
import { pieceTerms } from "@/features/archive/terms";
import { layoutWeb, linkByTerms } from "@/features/web/graph";

describe("linking by shared words", () => {
  it("joins nodes that share a word, named after the rarest one", () => {
    const edges = linkByTerms([
      ["sea", "driftwood", "blue"],
      ["sea", "driftwood", "rocks"],
      ["sea", "city", "blue"],
      ["city", "lights"],
    ]);
    const first = edges.find((e) => e.a === 0 && e.b === 1);
    expect(first?.label).toBe("driftwood");
    expect(edges.find((e) => e.a === 2 && e.b === 3)?.label).toBe("city");
  });

  it("keeps each node's best few partners only, each link once", () => {
    const terms = Array.from({ length: 8 }, () => ["sea"]);
    const edges = linkByTerms(terms, 2);
    expect(new Set(edges.map((e) => `${e.a}-${e.b}`)).size).toBe(edges.length);
    for (const e of edges) expect(e.a).toBeLessThan(e.b);
    expect(edges.length).toBeLessThanOrEqual(8 * 2);
  });

  it("leaves a node that shares nothing on its own", () => {
    const edges = linkByTerms([["sea"], ["sea"], ["cat"]]);
    expect(edges).toEqual([{ a: 0, b: 1, label: "sea", strength: expect.any(Number) }]);
  });
});

describe("laying out the web", () => {
  const sizes = Array.from({ length: 30 }, (_, i) => ({ w: 60 + (i % 3) * 10, h: 50 }));
  const edges = linkByTerms(Array.from({ length: 30 }, (_, i) => [`t${i % 5}`, `u${i % 7}`]));
  const options = { width: 900, height: 600, margin: 10, gap: 8, seed: 4 };

  it("is the same every time for the same input", () => {
    expect(layoutWeb(sizes, edges, options)).toEqual(layoutWeb(sizes, edges, options));
  });

  it("keeps every card on the canvas and none overlapping", () => {
    const at = layoutWeb(sizes, edges, options);
    at.forEach((p, i) => {
      expect(p.x - sizes[i].w / 2).toBeGreaterThanOrEqual(options.margin - 0.5);
      expect(p.x + sizes[i].w / 2).toBeLessThanOrEqual(options.width - options.margin + 0.5);
      expect(p.y - sizes[i].h / 2).toBeGreaterThanOrEqual(options.margin - 0.5);
      expect(p.y + sizes[i].h / 2).toBeLessThanOrEqual(options.height - options.margin + 0.5);
    });
    for (let i = 0; i < at.length; i++) {
      for (let j = i + 1; j < at.length; j++) {
        const apart = Math.abs(at[i].x - at[j].x) >= (sizes[i].w + sizes[j].w) / 2 || Math.abs(at[i].y - at[j].y) >= (sizes[i].h + sizes[j].h) / 2;
        expect(apart).toBe(true);
      }
    }
  });

  it("puts a single card in the middle", () => {
    expect(layoutWeb([{ w: 10, h: 10 }], [], options)).toEqual([{ x: 450, y: 300 }]);
  });
});

describe("what a piece can be linked by", () => {
  it("takes its photo's keywords and the telling words of its text", () => {
    const terms = pieceTerms({ photoId: "12", text: "I just think the waves were like my brother's laugh. Waves again." });
    expect([...terms.values()]).toEqual(expect.arrayContaining(["beach", "tide", "waves", "laugh"]));
    for (const filler of ["just", "think", "like", "the", "were", "brother's"]) expect([...terms.values()]).not.toContain(filler);
    // "waves" twice, and the photo's "sea", are each one term.
    expect([...terms.values()].filter((w) => w === "waves")).toHaveLength(1);
  });

  it("has only the text's words for a blank page", () => {
    expect([...pieceTerms({ photoId: null, text: "Kitchen window, morning." }).values()]).toEqual(["kitchen", "window", "morning"]);
  });
});
