const DEVANAGARI = /[\u0900-\u097F]/u;
const ROMAN_HINDI = /\b(?:kya|kaise|kyun|kyu|kyunki|samjhao|samjha(?:o)?|batao|batana|mujhe|iska|isko|iske|mera|meri|mere|hindi|hinglish|hain|hai|nahi|nahin|ka|ki|ke|mein|me|wala|wali|karna|karo|chahiye|kyा)\b/giu;
const STRONG_HINDI = /\b(?:samjhao|samjha(?:o)?|batao|batana|mujhe|kyunki|hinglish)\b/iu;

/** Detect a Hindi/Hinglish question while avoiding switches for a lone borrowed word. */
export function isHindiQuestion(text: string): boolean {
  if (DEVANAGARI.test(text)) return true;
  if (STRONG_HINDI.test(text)) return true;
  return [...text.matchAll(ROMAN_HINDI)].length >= 2;
}

export function responseLanguageInstruction(hinglish: boolean): string {
  return hinglish
    ? "The student's latest question is in Hindi/Hinglish. Reply naturally in Hinglish (Hindi in Roman script mixed with English). Keep all explanation, lesson slide text, SAY lines, answer highlights, labels, and feedback in Hinglish."
    : "Reply entirely in clear, simple English. Keep every explanation, lesson slide, SAY line, answer highlight, label, and feedback in English. Do not use Hindi or Hinglish unless the student asks in Hindi.";
}
