/**
 * Shared guards for DPP extraction replies.
 *
 * Used by the synchronous `/api/dpp` route and by the background queue runner so both
 * paths judge a model reply with exactly the same rules.
 */

export const MAX_IMAGE_CHARS = 4_500_000;
export const IMAGE_PATTERN = /^data:image\/(png|jpe?g|webp);base64,[A-Za-z0-9+/=\s]+$/;

export const BAD_REPLY =
  "The model reply could not be read as a DPP. Please retry, or upload clearer page photos.";

export type ReadImagesResult = { images: string[] } | { error: string };

/** Validates the image list of an incoming request (sync route and queue enqueue). */
export function readImages(input: unknown, max: number): ReadImagesResult {
  if (!Array.isArray(input) || !input.length) return { error: "Upload at least one page image." };
  if (input.length > max) return { error: `Send at most ${max} page images at a time.` };
  const images: string[] = [];
  for (const entry of input) {
    if (typeof entry !== "string") return { error: "Every page image must be a data URL." };
    if (!IMAGE_PATTERN.test(entry)) return { error: "Page images must be PNG, JPEG or WebP data URLs." };
    if (entry.length > MAX_IMAGE_CHARS) return { error: "One of the page images is too large. Try a smaller photo." };
    images.push(entry);
  }
  return { images };
}

type RawQuestion = { n?: unknown; src?: unknown; question_text?: unknown; page?: unknown; bbox?: unknown };

function questionsOf(raw: unknown): RawQuestion[] {
  const questions = (raw as { questions?: unknown } | null)?.questions;
  return Array.isArray(questions) ? (questions as RawQuestion[]) : [];
}

/** How many questions the model actually returned. */
export function rawQuestionCount(raw: unknown): number {
  return questionsOf(raw).length;
}

/** Returns a description when question numbering is not a clean 1..N run, else null. */
export function sequenceProblem(raw: unknown): string | null {
  const numbers = questionsOf(raw).map((q) => Number(q.n));
  if (!numbers.length) return "the reply listed no questions";
  for (let i = 0; i < numbers.length; i++) {
    if (numbers[i] !== i + 1) return `question numbering jumps at position ${i + 1} (got ${numbers[i] ?? "?"})`;
  }
  return null;
}

/** True when the reply is structurally usable but suspiciously thin.
 * Extraction deliberately leaves own_solution empty; solutions are generated in a
 * separate stage. Never use solution presence as an extraction completeness signal.
 */
export function isIncomplete(raw: unknown, batch: unknown): boolean {
  if (!batch || typeof batch !== "object") return true;
  const questions = questionsOf(raw);
  const normalized = (batch as { questions?: unknown }).questions;
  if (!Array.isArray(normalized)) return true;
  // A normalized question was dropped (usually because its page or crop box was invalid).
  if (questions.length !== normalized.length) return true;
  // An empty batch is valid for pages containing no questions; the full pipeline decides
  // whether the entire upload contained anything useful.
  if (!questions.length) return false;
  if (sequenceProblem(raw)) return true;
  const seen = new Set<string>();
  for (const q of questions) {
    const fingerprint = typeof q.question_text === "string"
      ? q.question_text.trim().toLowerCase().replace(/\\s+/g, " ")
      : "";
    if (fingerprint && seen.has(fingerprint)) return true;
    if (fingerprint) seen.add(fingerprint);
  }
  return questions.some((q) =>
    !String(q.src ?? "").trim() ||
    typeof q.question_text !== "string" ||
    q.question_text.trim().length < 4 ||
    typeof q.page !== "number" ||
    !q.bbox ||
    typeof q.bbox !== "object"
  );
}
