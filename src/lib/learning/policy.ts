import catalogue from "./catalogue.json";

export type TopicContext = { exam: string; board: string | null; cls: string | null; stream: string | null; subject: string; chapter: string; topic: string; lang: "english" | "hinglish" };
export type Slide = { title: string; points: string; say: string };
type Board = { classes: Record<string, Record<string, { name: string; chapters: string[] }[]>> };
type Exam = { subjects: { name: string; chapters: string[] }[] };

export function validateTopic(value: unknown): TopicContext {
  if (!value || typeof value !== "object") throw new Error("Select a topic first.");
  const v = value as Record<string, unknown>;
  const text = (key: string) => typeof v[key] === "string" ? String(v[key]).trim() : "";
  const exam = text("exam"), board = text("board"), cls = text("cls"), stream = text("stream");
  const subject = text("subject"), chapter = text("chapter"), topic = text("topic");
  const subjects = exam === "board"
    ? (catalogue.DB.boards as Record<string, Board>)[board]?.classes[cls]?.[stream]
    : (catalogue.DB.exams as Record<string, Exam>)[exam]?.subjects;
  const topics = (catalogue.TOPICS as Record<string, string[]>)[chapter];
  if (!subjects?.some(s => s.name === subject && s.chapters.includes(chapter)) || !topics?.includes(topic)) {
    throw new Error("This topic is not in the selected syllabus.");
  }
  return { exam, board: exam === "board" ? board : null, cls: exam === "board" ? cls : null, stream: exam === "board" ? stream : null, subject, chapter, topic, lang: v['lang'] === "hinglish" ? "hinglish" : "english" };
}

export function topicKey(c: TopicContext): string {
  return JSON.stringify(["topic-v2", c.exam, c.board, c.cls, c.stream, c.subject, c.chapter, c.topic, c.lang]);
}

export function parseCompleteLesson(text: string): Slide[] {
  const slides = text.split(/^(?:SLIDE:\s*|##\s*)/mi).slice(1).map(block => {
    const lines = block.trim().split('\n');
    const title = (lines.shift() || "").trim();
    const parts = lines.join('\n').split(/^SAY:\s*/mi);
    return { title, points: (parts[0] || "").replace(/^POINTS:\s*/i, "").trim(), say: (parts[1] || "").trim() };
  });
  if (slides.length < 2 || slides.length > 3 || slides.some(s => !s.title || !s.points || !s.say)) throw new Error("The lesson did not load completely. Please try again.");
  return slides;
}

export function lessonPrompt(c: TopicContext, personal = false): string {
  const level = c.exam === "board" ? `${c.board?.toUpperCase()} Class ${c.cls}, ${c.stream}` : c.exam.toUpperCase();
  return `Teach ONLY the topic "${c.topic}" from chapter "${c.chapter}" in ${c.subject} for ${level}. Do not cover the entire chapter. Use ${c.lang === "hinglish" ? "fluent Roman-script Hinglish" : "simple, natural English"}. Create exactly 3 focused slides: concept, a concrete step-by-step example, then misconception and takeaway. POINTS are the blackboard: 2-4 short lines, one per line, with key formulas and units written like F = ma. SAY is Mimi talking naturally to one student, not narrating or repeating the board. Begin conversationally where it feels natural, explain why the idea makes sense, connect it to a familiar example, then smoothly explain the formula or worked step. Use 3-5 spoken sentences with natural pauses and varied sentence lengths. Avoid scripted phrases, robotic transitions, repeated "look here/notice", and unnecessary greetings. Make it sound like a real teacher patiently explaining face-to-face. ${personal ? "Re-explain with a genuinely different, easier analogy and worked example, not a repetition." : ""} Return only this plain-text format for every slide:\nSLIDE: <title>\nPOINTS: <points>\nSAY: <spoken explanation>`;
}

export type QuestionIdentity = { text: string; options: string[]; kind: "m" | "n"; hasDiagram: boolean };
// Preserve numbers, signs, units, case and option order. No fuzzy equivalence for answers.
const clean = (s: string) => s.normalize("NFC").replace(/\s+/g, " ").trim();
export function questionIdentity(value: unknown): QuestionIdentity | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  const text = typeof v['text'] === "string" ? clean(v['text']) : "";
  const kind = v['kind'] === "n" ? "n" : "m";
  const options = Array.isArray(v['options']) ? v['options'].filter((s): s is string => typeof s === "string").map(clean) : [];
  if (text.length < 12 || text.length > 6000 || v['hasDiagram'] !== false || (kind === "m" && (options.length !== 4 || options.some(s => !s))) || (kind === "n" && options.length !== 0)) return null;
  return { text, options, kind, hasDiagram: false };
}
export function questionKey(q: QuestionIdentity): string {
  return JSON.stringify(["question-v1", q.kind, q.text, q.options]);
}

export function completeSolution(s: { ownSolution: string; a: number[]; k: string }, kind: "m" | "n"): boolean {
  return [1, 2, 3, 4].every(n => new RegExp(`Step\\s*${n}\\b`, 'i').test(s.ownSolution)) && s.ownSolution.length >= 100 && !!s.k && s.a.length > 0 && s.a.every(a => Number.isFinite(a) && (kind === "n" || (Number.isInteger(a) && a >= 1 && a <= 4))) && !/unreadable|image (?:was |is )?unclear|cannot determine|not enough information/i.test(s.ownSolution);
}