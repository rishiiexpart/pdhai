import { readFileSync } from "node:fs";
import { describe, expect, it, beforeEach } from "vitest";

type Catalogue = { boards: Record<string, { classes: Record<string, Record<string, { chapters: string[] }[]>> }>; exams: Record<string, { subjects: { chapters: string[] }[] }> };
type StudentApp = {
  DB: Catalogue;
  TOPICS: Record<string, string[]>;
  parseSlides: (text: string) => { title: string; points: string; say: string; visual: string }[];
  topicPrompt: (topic: string) => string;
  S: { exam: string; sub: { name: string }; ch: string; lang: string };
};

let app: StudentApp;
beforeEach(() => {
  const html = readFileSync("public/padhai.html", "utf8");
  const body = html.split("<body>")[1]?.split("<script>")[0];
  const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
  if (!body || !script) throw new Error("Student app missing");
  document.body.innerHTML = body;
  localStorage.clear();
  app = new Function("window", "document", "localStorage", script + "\nreturn {DB, TOPICS, parseSlides, topicPrompt, S};")(window, document, localStorage) as StudentApp;
});

describe("Build 1 topic lessons", () => {
  it("provides 4–6 named topics for every available chapter", () => {
    const chapters = new Set<string>();
    for (const board of Object.values(app.DB.boards)) {
      for (const streams of Object.values(board.classes)) {
        for (const subjects of Object.values(streams)) {
          for (const subject of subjects) subject.chapters.forEach(ch => chapters.add(ch));
        }
      }
    }
    for (const exam of Object.values(app.DB.exams)) {
      for (const subject of exam.subjects) subject.chapters.forEach(ch => chapters.add(ch));
    }
    expect(chapters.size).toBeGreaterThan(60);
    for (const chapter of chapters) {
      const topics = app.TOPICS[chapter];
      expect(topics, chapter).toBeDefined();
      expect(topics?.length, chapter).toBeGreaterThanOrEqual(4);
      expect(topics?.length, chapter).toBeLessThanOrEqual(6);
      expect(new Set(topics).size, chapter).toBe(topics?.length);
    }
  });

  it("accepts only complete lessons of 2–3 slides", () => {
    const slide = (n: number) => `SLIDE: Concept ${n}\nPOINTS: F = ma\nVISUAL: graph\nSAY: A force changes velocity.`;
    expect(app.parseSlides([slide(1), slide(2)].join("\n"))).toHaveLength(2);
    const parsed = app.parseSlides([slide(1), slide(2), slide(3)].join("\n"));
    expect(parsed).toHaveLength(3);
    expect(parsed[0]?.visual).toBe("graph");
    expect(parsed[0]?.points).toBe("F = ma");
    expect(() => app.parseSlides(slide(1))).toThrow();
    expect(() => app.parseSlides([1, 2, 3, 4].map(slide).join("\n"))).toThrow();
    expect(() => app.parseSlides("SLIDE: One\nPOINTS: Incomplete\nSLIDE: Two\nPOINTS: Incomplete")).toThrow();
  });

  it("requests the selected topic instead of a whole-chapter lesson", () => {
    app.S.exam = "jee"; app.S.sub = { name: "Physics" }; app.S.ch = "Laws of Motion"; app.S.lang = "hinglish";
    const prompt = app.topicPrompt("Newton’s second law: F = ma");
    expect(prompt).toContain('Teach ONLY the topic "Newton’s second law: F = ma"');
    expect(prompt).toContain('chapter "Laws of Motion" in Physics for JEE');
    expect(prompt).toContain("exactly 3 focused slides");
    expect(prompt).toContain("VISUAL with one of");
    expect(prompt).toContain("Roman-script Hinglish");
  });
});