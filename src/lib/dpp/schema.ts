export type BBox = { x: number; y: number; w: number; h: number };

export type DppQuestion = {
  /** Section id, local to the batch until mergeBatches runs. */
  p: string;
  n: number;
  t: "m" | "n";
  page: number;
  bbox: BBox;
  figBbox: BBox | null;
  /** Page index containing the figure; defaults to the question page when omitted. */
  figPage: number | null;
  src: string;
  k: string;
  a: number[];
  solPage: number | null;
  solBbox: BBox | null;
  ownSolution: string;
  note: string;
  cn: string;
  kp: string;
  questionText?: string;
  options?: string[];
  hasDiagram?: boolean;
  cacheTicket?: string;
};

export type BatchResult = {
  title: string;
  sub: string;
  sections: Record<string, string>;
  prim: Record<string, string>;
  questions: DppQuestion[];
};

export type MergedDpp = {
  title: string;
  sub: string;
  sections: Record<string, string>;
  prim: Record<string, string>;
  questions: DppQuestion[];
};

export type SolutionItem = { i: number; ownSolution: string; cn: string; kp: string; k: string; a: number[]; questionText?: string; options?: string[]; hasDiagram?: boolean };

export type AnalysisResult = {
  summary: string;
  strong: string[];
  weak: string[];
  slow: string[];
  careless: string[];
  revise: string[];
  practice: string[];
};

const TEXT_LIMIT = 6000;

type LooseKey =
  | "x" | "y" | "w" | "h" | "title" | "sub" | "sections" | "prim" | "questions" | "page" | "bbox" | "p" | "n" | "t"
  | "a" | "k" | "src" | "fig_bbox" | "sol_page" | "sol_bbox" | "own_solution" | "note" | "cn" | "kp" | "i"
  | "solutions" | "fig_page" | "summary" | "strong" | "weak" | "slow" | "careless" | "revise" | "practice";
type IdentityKey = "question_text" | "options" | "has_diagram";
type Loose = Partial<Record<LooseKey | IdentityKey, unknown>>;

const isRecord = (v: unknown): v is Loose => typeof v === "object" && v !== null && !Array.isArray(v);

function str(v: unknown, limit = TEXT_LIMIT): string {
  if (typeof v === "string") return v.slice(0, limit);
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  return "";
}

/** Pulls the first JSON object out of a model reply, tolerating markdown fences and chatter around it. */
export function extractJson(text: string): unknown {
  const cleaned = text.replace(/```(?:json)?/gi, "").trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return null;
  }
}

export function normalizeBbox(value: unknown): BBox | null {
  if (!isRecord(value)) return null;
  const nums = [value.x, value.y, value.w, value.h].map((n) => (typeof n === "string" ? Number(n) : n));
  if (!nums.every((n): n is number => typeof n === "number" && Number.isFinite(n))) return null;
  let [x, y, w, h] = nums as [number, number, number, number];
  if (Math.max(x, y, w, h) > 1.5) {
    x /= 100;
    y /= 100;
    w /= 100;
    h /= 100;
  }
  x = Math.min(Math.max(x, 0), 0.98);
  y = Math.min(Math.max(y, 0), 0.98);
  w = Math.min(Math.max(w, 0.02), 1 - x);
  h = Math.min(Math.max(h, 0.02), 1 - y);
  if (w < 0.02 || h < 0.02) return null;
  return { x, y, w, h };
}

function toAnswerNumbers(value: unknown): number[] {
  const list = Array.isArray(value) ? value : value === undefined || value === null ? [] : [value];
  const out: number[] = [];
  for (const item of list) {
    if (typeof item === "number" && Number.isFinite(item)) out.push(item);
    else if (typeof item === "string") {
      const letter = item.trim().match(/^\(?([A-Da-d])\)?$/);
      if (letter) out.push(letter[1]!.toUpperCase().charCodeAt(0) - 64);
      else {
        const n = Number(item.trim().replace(/[−–—]/g, "-"));
        if (item.trim() !== "" && Number.isFinite(n)) out.push(n);
      }
    }
  }
  return out;
}

function stringMap(value: unknown, limit: number): Record<string, string> {
  const out: Record<string, string> = {};
  if (!isRecord(value)) return out;
  for (const [key, v] of Object.entries(value).slice(0, 60)) {
    const s = str(v, limit).trim();
    if (s) out[key.slice(0, 20)] = s;
  }
  return out;
}

/** Validates one extraction reply. `pageCount` is how many page images were attached to that call. */
export function normalizeBatch(raw: unknown, pageCount: number): BatchResult | null {
  if (!isRecord(raw) || !Array.isArray(raw.questions)) return null;
  const sections = stringMap(raw.sections, 120);
  const prim = stringMap(raw.prim, 3000);
  const questions: DppQuestion[] = [];

  for (const item of raw.questions.slice(0, 80)) {
    if (!isRecord(item)) continue;
    const page = typeof item.page === "number" ? Math.round(item.page) : Number.NaN;
    const bbox = normalizeBbox(item.bbox);
    if (!Number.isInteger(page) || page < 0 || page >= pageCount || !bbox) continue;

    const p = str(item.p, 20).trim() || "s1";
    if (!sections[p]) sections[p] = p === "s1" ? "Questions" : p;

    const a = toAnswerNumbers(item.a);
    const t: "m" | "n" = item.t === "n" ? "n" : "m";
    const solPage = typeof item.sol_page === "number" ? Math.round(item.sol_page) : null;
    const solBbox = solPage !== null && solPage >= 0 && solPage < pageCount ? normalizeBbox(item.sol_bbox) : null;
    const figBbox = normalizeBbox(item.fig_bbox);
    const requestedFigPage = typeof item.fig_page === "number" ? Math.round(item.fig_page) : page;
    const figPage = figBbox ? (requestedFigPage >= 0 && requestedFigPage < pageCount ? requestedFigPage : page) : null;
    const kRaw = str(item.k, 40).trim();

    questions.push({
      p,
      n: typeof item.n === "number" ? item.n : questions.length + 1,
      t,
      page,
      bbox,
      figBbox,
      figPage,
      src: str(item.src, 60).trim() || "Conceptual",
      k: kRaw || (a.length ? (t === "m" ? `(${a[0]})` : String(a[0])) : ""),
      a,
      solPage: solBbox ? solPage : null,
      solBbox,
      ownSolution: str(item.own_solution),
      note: str(item.note, 1200).trim(),
      cn: str(item.cn, 2500).trim(),
      kp: str(item.kp, 1200).trim(),
      questionText: str(item.question_text).trim(),
      options: Array.isArray(item.options) ? item.options.map(s => str(s, 1200)) : [],
      hasDiagram: item.has_diagram !== false || !!normalizeBbox(item.fig_bbox),
    });
  }

  if (!questions.length && !Object.keys(sections).length) return questions.length === 0 && raw.questions.length === 0 ? { title: "", sub: "", sections, prim, questions } : null;
  return { title: str(raw.title, 120).trim(), sub: str(raw.sub, 160).trim(), sections, prim, questions };
}

export function normalizeSolutions(raw: unknown): SolutionItem[] | null {
  if (!isRecord(raw) || !Array.isArray(raw.solutions)) return null;
  const out: SolutionItem[] = [];
  for (const item of raw.solutions.slice(0, 10)) {
    if (!isRecord(item) || typeof item.i !== "number") continue;
    out.push({
      i: Math.round(item.i),
      ownSolution: str(item.own_solution),
      cn: str(item.cn, 2500).trim(),
      kp: str(item.kp, 1200).trim(),
      k: str(item.k, 40).trim(),
      a: toAnswerNumbers(item.a),
      questionText: str(item.question_text).trim(),
      options: Array.isArray(item.options) ? item.options.map(s => str(s, 1200)) : [],
      hasDiagram: item.has_diagram !== false,
    });
  }
  return out;
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.map((v) => str(v, 400).trim()).filter(Boolean).slice(0, 8) : [];
}

export function normalizeAnalysis(raw: unknown): AnalysisResult | null {
  if (!isRecord(raw)) return null;
  const result: AnalysisResult = {
    summary: str(raw.summary, 800).trim(),
    strong: stringList(raw.strong),
    weak: stringList(raw.weak),
    slow: stringList(raw.slow),
    careless: stringList(raw.careless),
    revise: stringList(raw.revise),
    practice: stringList(raw.practice),
  };
  const hasContent = result.summary || result.strong.length || result.weak.length || result.revise.length || result.practice.length;
  return hasContent ? result : null;
}

const sectionKey = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/** Joins per-batch results: section ids are re-mapped by topic name, pages shifted to global indexes, numbers re-counted. */
export function mergeBatches(batches: { offset: number; result: BatchResult }[]): MergedDpp {
  const merged: MergedDpp = { title: "", sub: "", sections: {}, prim: {}, questions: [] };
  const idByName = new Map<string, string>();
  const counters: Record<string, number> = {};

  for (const { offset, result } of batches) {
    if (!merged.title && result.title) merged.title = result.title;
    if (!merged.sub && result.sub) merged.sub = result.sub;

    const localToGlobal: Record<string, string> = {};
    for (const [localId, name] of Object.entries(result.sections)) {
      const key = sectionKey(name) || localId;
      let globalId = idByName.get(key);
      if (!globalId) {
        globalId = `c${idByName.size + 1}`;
        idByName.set(key, globalId);
        merged.sections[globalId] = name;
      }
      localToGlobal[localId] = globalId;
      if (result.prim[localId] && !merged.prim[globalId]) merged.prim[globalId] = result.prim[localId]!;
    }

    for (const q of result.questions) {
      const p = localToGlobal[q.p];
      if (!p) continue;
      counters[p] = (counters[p] ?? 0) + 1;
      merged.questions.push({
        ...q,
        p,
        n: counters[p]!,
        page: q.page + offset,
        solPage: q.solPage === null ? null : q.solPage + offset,
      });
    }
  }
  return merged;
}
