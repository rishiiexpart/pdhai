import { describe, expect, it } from "vitest";
import { isHindiQuestion, responseLanguageInstruction } from "@/lib/ai/language";

describe("Mimi response language", () => {
  it.each([
    "How do I solve this equation?",
    "Explain Newton's second law with an example.",
    "Can you help me understand this chapter?",
  ])("keeps English questions in English: %s", (question) => {
    expect(isHindiQuestion(question)).toBe(false);
  });

  it.each([
    "Mujhe Newton's second law samjhao",
    "Isko simple words mein explain karo, kya hai?",
    "यह सवाल कैसे हल होगा?",
    "Yeh answer sahi hai ya nahi?",
  ])("recognizes Hindi/Hinglish questions: %s", (question) => {
    expect(isHindiQuestion(question)).toBe(true);
  });

  it("sets a consistent language for all answer and lesson text", () => {
    expect(responseLanguageInstruction(false)).toContain("every explanation");
    expect(responseLanguageInstruction(false)).toContain("in English");
    expect(responseLanguageInstruction(true)).toContain("lesson slide text");
    expect(responseLanguageInstruction(true)).toContain("Hinglish");
  });
});
