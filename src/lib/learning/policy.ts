import catalogue from "./catalogue.json";

export type TopicContext = { exam: string; board: string | null; cls: string | null; stream: string | null; subject: string; chapter: string; topic: string; lang: "english" | "hinglish" };
export type SlideVisual = "auto" | "projectile" | "graph" | "wave" | "circuit" | "atom" | "cell" | "timeline" | "geometry" | "concept";
export type Slide = { title: string; points: string; say: string; visual: SlideVisual };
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
  return JSON.stringify(["topic-v3", c.exam, c.board, c.cls, c.stream, c.subject, c.chapter, c.topic, c.lang]);
}

export function parseCompleteLesson(text: string): Slide[] {
  const slides = text.split(/^(?:SLIDE:\s*|##\s*)/mi).slice(1).map(block => {
    const lines = block.trim().split('\n');
    const title = (lines.shift() || "").trim();
    const parts = lines.join('\n').split(/^SAY:\s*/mi);
    const content = parts[0] || "";
    const visualMatch = content.match(/^VISUAL:\s*(auto|projectile|graph|wave|circuit|atom|cell|timeline|geometry|concept)\s*$/mi);
    const points = content.replace(/^POINTS:\s*/i, "").replace(/^VISUAL:\s*[^\n]+\n?/mi, "").trim();
    return { title, points, say: (parts[1] || "").trim(), visual: (visualMatch?.[1] || "auto") as SlideVisual };
  });
  if (slides.length < 2 || slides.length > 3 || slides.some(s => !s.title || !s.points || !s.say)) throw new Error("The lesson did not load completely. Please try again.");
  return slides;
}

export function lessonPrompt(c: TopicContext, personal = false): string {
  const level = c.exam === "board" ? `${c.board?.toUpperCase()} Class ${c.cls}, ${c.stream}` : c.exam.toUpperCase();
  return `Teach ONLY the topic "${c.topic}" from chapter "${c.chapter}" in ${c.subject} for ${level}. Do not cover the entire chapter. Use ${c.lang === "hinglish" ? "fluent Roman-script Hinglish" : "simple, natural English"}. Create exactly 3 focused slides: concept and intuition, a worked example or process, then misconception and exam takeaway. POINTS are what Mimi writes on the whiteboard: exactly 3 concise, readable lines per slide, one idea per line; include correct formulas, symbol meanings and units where relevant. SAY is Mimi speaking naturally to one student, not reading or repeating the board; use 3-5 clear spoken sentences with a real teacher's rhythm. Make each slide teachable on its own and keep wording within the selected class and exam level. Add exactly one VISUAL line after POINTS, choosing the closest type from: projectile, graph, wave, circuit, atom, cell, timeline, geometry, concept. Pick only a visual that genuinely fits the topic. Do not invent facts, data, diagrams or formulas. Avoid robotic transitions and unnecessary greetings. ${personal ? "Re-explain with a genuinely different, easier analogy and worked example, not a repetition." : ""} Return only this plain-text format for every slide:\nSLIDE: <title>\nPOINTS: <3 short board lines>\nVISUAL: <one allowed type>\nSAY: <spoken explanation>`;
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