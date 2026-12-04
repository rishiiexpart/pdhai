import { z } from "zod";

const shortText = (max: number) => z.string().trim().min(1).max(max);
const paragraph = z.string().trim().min(1).max(12_000);

export const NotesSectionSchema = z.object({
  heading: shortText(180),
  explanation: paragraph,
  keyPoints: z.array(shortText(500)).max(12).default([]),
}).strict();

export const NotesFormulaSchema = z.object({
  name: shortText(160),
  expression: shortText(500),
  explanation: z.string().trim().max(1_500).default(""),
  units: z.string().trim().max(300).default(""),
}).strict();

export const NotesExampleSchema = z.object({
  title: shortText(180),
  question: paragraph,
  steps: z.array(shortText(2_000)).min(1).max(16),
  answer: shortText(1_000),
  examTip: z.string().trim().max(1_000).default(""),
}).strict();

export const NotesDiagramSchema = z.object({
  title: shortText(180),
  description: paragraph,
  // Safe, declarative diagram data only; never accept executable SVG/HTML from the model.
  labels: z.array(shortText(100)).min(1).max(20),
}).strict();

export const NotesGraphSchema = z.object({
  title: shortText(180),
  description: paragraph,
  xAxisLabel: shortText(80),
  yAxisLabel: shortText(80),
  // Numeric data only. The client draws the graph; model-supplied SVG is never accepted.
  points: z.array(z.object({
    x: z.number().finite().min(-1_000_000).max(1_000_000),
    y: z.number().finite().min(-1_000_000).max(1_000_000),
  }).strict()).min(2).max(40),
}).strict();

export const ChapterNotesContentSchema = z.object({
  title: shortText(180),
  subtitle: z.string().trim().max(300).default(""),
  overview: paragraph,
  learningObjectives: z.array(shortText(300)).min(1).max(12),
  sections: z.array(NotesSectionSchema).min(1).max(40),
  formulas: z.array(NotesFormulaSchema).max(80),
  diagrams: z.array(NotesDiagramSchema).max(24),
  graphs: z.array(NotesGraphSchema).max(16).default([]),
  examples: z.array(NotesExampleSchema).max(40),
  examTricks: z.array(shortText(1_000)).max(40),
  commonMistakes: z.array(shortText(1_000)).max(40),
  quickRevision: z.array(shortText(500)).max(30),
}).strict();

export type ChapterNotesContent = z.infer<typeof ChapterNotesContentSchema>;

export const NotesChapterRequestSchema = z.object({
  exam: shortText(40),
  board: z.string().trim().max(60).nullable().default(null),
  classLevel: z.string().trim().max(20).nullable().default(null),
  stream: z.string().trim().max(40).nullable().default(null),
  subject: shortText(100),
  chapter: shortText(180),
  language: z.enum(["english", "hinglish"]).default("english"),
}).strict();

export type NotesChapterRequest = z.infer<typeof NotesChapterRequestSchema>;
