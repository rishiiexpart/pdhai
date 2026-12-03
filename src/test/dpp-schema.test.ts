import { describe, expect, it } from "vitest";
import { extractJson, mergeBatches, normalizeAnalysis, normalizeBatch, normalizeBbox, normalizeSolutions } from "@/lib/dpp/schema";

const question = (over: Record<string, unknown> = {}) => ({
  p: "s1",
  n: 1,
  t: "m",
  page: 0,
  bbox: { x: 0.05, y: 0.1, w: 0.9, h: 0.2 },
  src: "PYQ ",
  k: "(2)",
  a: [2],
  own_solution: "Step 1",
  cn: "Concept",
  kp: "Key",
  ...over,
});

describe("extractJson", () => {
  it("reads fenced and chatty replies", () => {
    expect(extractJson('Here:\n```json\n{"a":1}\n```')).toEqual({ a: 1 });
  });
  it("returns null for broken JSON", () => {
    expect(extractJson('{"a":')).toBeNull();
    expect(extractJson("no json")).toBeNull();
  });
});

describe("normalizeBbox", () => {
  it("accepts fractions and clamps to the page", () => {
    expect(normalizeBbox({ x: 0.9, y: 0.1, w: 0.5, h: 0.2 })).toEqual({ x: 0.9, y: 0.1, w: expect.closeTo(0.1, 5), h: 0.2 });
  });
  it("converts percentages", () => {
    expect(normalizeBbox({ x: 10, y: 20, w: 50, h: 30 })).toEqual({ x: 0.1, y: 0.2, w: 0.5, h: 0.3 });
  });
  it("rejects missing values", () => {
    expect(normalizeBbox({ x: 0.1 })).toBeNull();
    expect(normalizeBbox(null)).toBeNull();
  });
});

describe("normalizeBatch", () => {
  it("keeps valid questions and drops bad pages or boxes", () => {
    const batch = normalizeBatch(
      { title: "T", sections: { s1: "Elasticity" }, questions: [question(), question({ page: 5 }), question({ bbox: null })] },
      3,
    );
    expect(batch?.questions).toHaveLength(1);
    expect(batch?.questions[0]?.a).toEqual([2]);
  });
  it("maps letter answers to option numbers and fills missing sections", () => {
    const batch = normalizeBatch({ sections: {}, questions: [question({ p: "x", a: ["C"], k: "" })] }, 1);
    expect(batch?.questions[0]?.a).toEqual([3]);
    expect(batch?.questions[0]?.k).toBe("(3)");
    expect(batch?.sections["x"]).toBe("x");
  });
  it("records the figure page and defaults it to the question page", () => {
    const samePage = normalizeBatch({ sections: { s1: "Topic" }, questions: [question({ fig_bbox: { x: 0.2, y: 0.3, w: 0.2, h: 0.2 } })] }, 2);
    expect(samePage?.questions[0]?.figPage).toBe(0);
    const otherPage = normalizeBatch({ sections: { s1: "Topic" }, questions: [question({ fig_bbox: { x: 0.2, y: 0.3, w: 0.2, h: 0.2 }, fig_page: 1 })] }, 2);
    expect(otherPage?.questions[0]?.figPage).toBe(1);
  });
  it("returns null for malformed replies", () => {
    expect(normalizeBatch({ nope: true }, 2)).toBeNull();
    expect(normalizeBatch("text", 2)).toBeNull();
  });
});

describe("mergeBatches", () => {
  it("merges same-named sections, shifts pages and renumbers", () => {
    const a = normalizeBatch({ title: "DPP", sections: { s1: "Elasticity" }, prim: { s1: "Y = stress/strain" }, questions: [question(), question({ n: 2 })] }, 3)!;
    const b = normalizeBatch(
      { sections: { s9: "elasticity", s2: "Thermal" }, questions: [question({ p: "s9", n: 1, page: 1, sol_page: 2, sol_bbox: { x: 0, y: 0, w: 1, h: 0.3 } }), question({ p: "s2", n: 1 })] },
      3,
    )!;
    const merged = mergeBatches([{ offset: 0, result: a }, { offset: 3, result: b }]);
    expect(Object.values(merged.sections)).toEqual(["Elasticity", "Thermal"]);
    expect(merged.questions.map((q) => `${q.p}:${q.n}`)).toEqual(["c1:1", "c1:2", "c1:3", "c2:1"]);
    expect(merged.questions[2]?.page).toBe(4);
    expect(merged.questions[2]?.solPage).toBe(5);
    expect(merged.prim["c1"]).toBe("Y = stress/strain");
    expect(merged.title).toBe("DPP");
  });
});

describe("solutions and analysis", () => {
  it("normalizes solve replies", () => {
    const s = normalizeSolutions({ solutions: [{ i: 0, k: "(1)", a: [1], own_solution: "x", cn: "c", kp: "k" }] });
    expect(s?.[0]?.a).toEqual([1]);
    expect(normalizeSolutions({})).toBeNull();
  });
  it("normalizes analysis and rejects empty", () => {
    expect(normalizeAnalysis({ summary: "Good", weak: ["Heat"] })?.weak).toEqual(["Heat"]);
    expect(normalizeAnalysis({})).toBeNull();
  });
});
