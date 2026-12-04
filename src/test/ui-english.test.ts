import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildSystemPrompt } from "@/lib/ai/study-agent";

/** Every file that renders or returns text a student can see. */
const UI_FILES = [
  "public/padhai.html",
  "public/mimi-classroom.js",
  "src/components/dpp/DppApp.tsx",
  "src/components/dpp/DppPlayer.tsx",
  "src/components/dpp/ReviewScreen.tsx",
  "src/components/dpp/pipeline.ts",
  "src/routes/api/dpp.ts",
  "src/lib/ai/openrouter-config.ts",
  "src/lib/ai/openrouter.server.ts",
];

/** Old Hinglish UI copy that must never come back into buttons, labels or errors. */
const RETIRED_HINGLISH_UI = [
  "Dobara try karo",
  "Dobara try karein",
  "Dobara attempt karo",
  "Agla sawal",
  "Agla question",
  "Pichla",
  "Sahi jawab",
  "Galat jawab",
  "Solution dekho",
  "Result dekho",
  "Analysis banao",
  "DPP ban raha hai",
  "DPP banao",
  "Awaaz",
  "Samajh nahi aaya",
  "Samajh aaya",
  "kaisa laga",
  "Aapka answer",
  "Dhyan do",
  "Sir ka solution",
  "Mimi soch rahi hai",
  "Mimi lesson bana rahi hai",
  "Koi file select nahi",
  "Shabash",
  "Naya quiz",
  "Start karo",
  "Resume karo",
  "Naya shuru karo",
  "Ye solution",
  "Question image available nahi",
  "File 8MB se",
  "OpenRouter free quota abhi available nahi",
];

describe("Student-facing UI copy is English", () => {
  it.each(UI_FILES)("has no retired Hinglish text in %s", (path) => {
    const source = readFileSync(path, "utf8");
    const found = RETIRED_HINGLISH_UI.filter((phrase) => source.includes(phrase));
    expect(found, `${path} still contains: ${found.join(", ")}`).toEqual([]);
  });

  it("keeps no Devanagari UI text", () => {
    for (const path of UI_FILES) {
      expect(readFileSync(path, "utf8"), path).not.toMatch(/[\u0900-\u097F]/u);
    }
  });
});

describe("Mimi mirrors the student's language", () => {
  it("answers in English when the student writes in English", () => {
    const prompt = buildSystemPrompt({ mode: "chat", hinglish: false, chapter: "Optics" });
    expect(prompt).toContain("Detected: the latest message is English, so this reply is in English.");
    expect(prompt).toContain("reply entirely in English");
    expect(prompt).toContain("No Hindi or Hinglish words");
  });

  it("matches Hinglish or Hindi input instead of forcing English", () => {
    const prompt = buildSystemPrompt({ mode: "chat", hinglish: true, chapter: "Optics" });
    expect(prompt).toContain("Detected: the latest message is Hindi/Hinglish, so this reply is in Hinglish.");
    expect(prompt).toContain("reply in that same language and script");
  });

  it("lets an explicit language request override the detected language", () => {
    const prompt = buildSystemPrompt({ mode: "chat", hinglish: false, chapter: "" });
    expect(prompt).toContain("follow that request even when the question was in another language");
  });
});
