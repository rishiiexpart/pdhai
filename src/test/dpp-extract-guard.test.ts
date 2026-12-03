import { describe, expect, it } from "vitest";
import { isIncomplete, rawQuestionCount } from "@/lib/dpp/extract-guard";
import { normalizeBatch } from "@/lib/dpp/schema";

const rawQuestion = (over: Record<string, unknown> = {}) => ({
  n: 1,
  src: "PYQ",
  question_text: "A body moves with constant acceleration. Find velocity.",
  page: 0,
  bbox: { x: 0.05, y: 0.1, w: 0.8, h: 0.3 },
  own_solution: "",
  ...over,
});

describe("DPP extraction guard", () => {
  it("accepts extraction with empty own_solution because solving is a separate stage", () => {
    const raw = { sections: { s1: "Kinematics" }, questions: [rawQuestion()] };
    const batch = normalizeBatch(raw, 1);
    expect(batch).not.toBeNull();
    expect(isIncomplete(raw, batch)).toBe(false);
  });

  it("rejects a reply when normalization drops a question with an invalid crop box", () => {
    const raw = {
      sections: { s1: "Kinematics" },
      questions: [rawQuestion(), rawQuestion({ n: 2, bbox: null })],
    };
    const batch = normalizeBatch(raw, 1);
    expect(batch?.questions).toHaveLength(1);
    expect(isIncomplete(raw, batch)).toBe(true);
  });

  it("rejects missing or out-of-order question numbering", () => {
    const raw = { sections: { s1: "Kinematics" }, questions: [rawQuestion({ n: 2 })] };
    const batch = normalizeBatch(raw, 1);
    expect(isIncomplete(raw, batch)).toBe(true);
  });

  it("rejects exact duplicate question transcriptions within one batch", () => {
    const raw = {
      sections: { s1: "Kinematics" },
      questions: [rawQuestion({ n: 1 }), rawQuestion({ n: 2 })],
    };
    const batch = normalizeBatch(raw, 1);
    expect(isIncomplete(raw, batch)).toBe(true);
  });

  it("allows a genuinely empty page batch and reports its raw count", () => {
    const raw = { sections: {}, questions: [] };
    const batch = normalizeBatch(raw, 1);
    expect(rawQuestionCount(raw)).toBe(0);
    expect(isIncomplete(raw, batch)).toBe(false);
  });
});
