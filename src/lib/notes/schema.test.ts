import { describe, expect, it } from "vitest";
import { ChapterNotesContentSchema, NotesChapterRequestSchema } from "./schema";

const validContent = {
  title: "Electrostatics",
  subtitle: "Charges and electric field",
  overview: "A complete introduction to electric charge and fields.",
  learningObjectives: ["Explain electric charge"],
  sections: [{ heading: "Electric charge", explanation: "Charge is a property of matter.", keyPoints: ["Like charges repel."] }],
  formulas: [{ name: "Coulomb law", expression: "F = k|q1q2|/r²", explanation: "Force between point charges.", units: "N" }],
  diagrams: [{ title: "Field lines", description: "Radial field lines from a positive point charge.", labels: ["+Q", "outward"] }],
  graphs: [{ title: "Illustrative field strength", description: "Conceptual inverse-square trend.", xAxisLabel: "Distance", yAxisLabel: "Field", points: [{ x: 1, y: 1 }, { x: 2, y: 0.25 }, { x: 3, y: 0.111 }] }],
  examples: [{ title: "Point charge", question: "Find field at distance r.", steps: ["Use E = kQ/r²"], answer: "E = kQ/r²", examTip: "Check SI units." }],
  examTricks: ["Use symmetry before resolving components."],
  commonMistakes: ["Do not add vector magnitudes blindly."],
  quickRevision: ["Field is force per unit positive test charge."],
};

describe("ChapterNotesContentSchema", () => {
  it("accepts complete structured notes", () => {
    expect(ChapterNotesContentSchema.safeParse(validContent).success).toBe(true);
  });
  it("rejects executable/unknown fields instead of persisting them", () => {
    expect(ChapterNotesContentSchema.safeParse({ ...validContent, html: "<script>alert(1)</script>" }).success).toBe(false);
  });
  it("rejects empty explanations and oversized section collections", () => {
    expect(ChapterNotesContentSchema.safeParse({ ...validContent, overview: "" }).success).toBe(false);
    expect(ChapterNotesContentSchema.safeParse({ ...validContent, sections: Array(41).fill(validContent.sections[0]) }).success).toBe(false);
  });
});

describe("NotesChapterRequestSchema", () => {
  it("normalizes optional board context", () => {
    const parsed = NotesChapterRequestSchema.parse({ exam: "jee", subject: "Physics", chapter: "Electrostatics" });
    expect(parsed.board).toBeNull();
    expect(parsed.language).toBe("english");
  });
  it("rejects unknown fields", () => {
    expect(NotesChapterRequestSchema.safeParse({ exam: "jee", subject: "Physics", chapter: "Electrostatics", apiKey: "secret" }).success).toBe(false);
  });
});
