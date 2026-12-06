import {
  mergeBatches,
  type BatchResult,
  type BBox,
  type DppQuestion,
  type SolutionItem,
} from "@/lib/dpp/schema";
import { mapWithConcurrency } from "@/lib/concurrency";
import { QueueUnavailableError, runDppTask } from "@/lib/dpp/queue-client";
import { imgKey, type PlayerQ, type StoredDpp } from "./types";

export const PIPELINE_STEPS = [
  "Pages padh raha hoon",
  "Questions nikal raha hoon",
  "Figures crop kar raha hoon",
  "Solutions bana raha hoon",
  "DPP ready",
] as const;

export type Progress = { step: number; fraction: number; message?: string };

export type PageImage = {
  /** Sharper copy used for cropping. */
  blob: Blob;
  /** Small JPEG sent to Mimi. */
  sendUrl: string;
};

const MAX_PAGES = 60;
const BATCH_SIZE = 3;
/** Pages rendered at once; every page keeps a 2x canvas in memory. */
const PDF_RENDER_CONCURRENCY = 3;
/** Extract calls in flight at once (each carries up to BATCH_SIZE pages). */
const EXTRACT_CONCURRENCY = 2;
/** Solution calls in flight at once (each carries up to 3 questions). */
const SOLVE_CONCURRENCY = 2;
const SEND_WIDTH = 1100;
const CROP_WIDTH = 900;

function hasCompleteSolutionText(value: string): boolean {
  return value.trim().length >= 100 &&
    [1, 2, 3, 4].every((step) => new RegExp(`Step\\s*${step}\\b`, "i").test(value)) &&
    !/unreadable|image (?:was |is )?unclear|cannot determine|not enough information/i.test(value);
}

const isPresentation = (f: File) => /\.(pptx?|odp|key)$/i.test(f.name) || /presentation|powerpoint/i.test(f.type);

function makeCanvas(w: number, h: number) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(w));
  canvas.height = Math.max(1, Math.round(h));
  return canvas;
}

function toBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Image encode nahi hui."))), "image/jpeg", quality));
}

function downscale(source: HTMLCanvasElement, maxWidth: number) {
  if (source.width <= maxWidth) return source;
  const out = makeCanvas(maxWidth, (source.height * maxWidth) / source.width);
  const ctx = out.getContext("2d");
  if (!ctx) return source;
  ctx.drawImage(source, 0, 0, out.width, out.height);
  return out;
}

async function pageFromCanvas(canvas: HTMLCanvasElement): Promise<PageImage> {
  const blob = await toBlob(canvas, 0.9);
  return { blob, sendUrl: downscale(canvas, SEND_WIDTH).toDataURL("image/jpeg", 0.75) };
}

async function imageFileToPage(file: File): Promise<PageImage> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height));
  const canvas = makeCanvas(bitmap.width * scale, bitmap.height * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Browser canvas is not available.");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return pageFromCanvas(canvas);
}

async function pdfFileToPages(file: File, room: number, onPage: () => void): Promise<PageImage[]> {
  const pdfjs = await import("pdfjs-dist");
  const workerUrl = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  const doc = await task.promise;
  const count = Math.min(doc.numPages, room);
  const pageNumbers = Array.from({ length: count }, (_, i) => i + 1);
  // Render pages concurrently, bounded so canvases and memory stay in check.
  const pages = await mapWithConcurrency(pageNumbers, PDF_RENDER_CONCURRENCY, async (number) => {
    const page = await doc.getPage(number);
    const viewport = page.getViewport({ scale: 2 });
    const canvas = makeCanvas(viewport.width, viewport.height);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Browser canvas is not available.");
    await page.render({ canvas, canvasContext: ctx, viewport }).promise;
    const image = await pageFromCanvas(canvas);
    page.cleanup();
    onPage();
    return image;
  });
  await task.destroy();
  return pages;
}

export async function filesToPages(files: File[], onProgress: (p: Progress) => void): Promise<PageImage[]> {
  if (files.some(isPresentation)) {
    throw new Error("PPT/PPTX browser mein nahi padh sakte. Ise PowerPoint ya Google Slides mein PDF export karke (File, Download, PDF) dobara upload karein.");
  }
  const pages: PageImage[] = [];
  let done = 0;
  for (const file of files) {
    const room = MAX_PAGES - pages.length;
    if (room <= 0) break;
    const tick = () => {
      done++;
      onProgress({ step: 0, fraction: Math.min(1, done / Math.max(files.length, done + 1)), message: `${pages.length + 1} pages ready` });
    };
    if (file.type === "application/pdf" || /\.pdf$/i.test(file.name)) {
      pages.push(...(await pdfFileToPages(file, room, tick)));
    } else if (file.type.startsWith("image/")) {
      pages.push(await imageFileToPage(file));
      tick();
    } else {
      throw new Error(`"${file.name}" supported nahi hai. PDF ya JPG/PNG photos upload karein.`);
    }
  }
  if (!pages.length) throw new Error("Koi page nahi mila. Dusri file try karein.");
  return pages;
}

/**
 * Synchronous call, kept as the fallback for when the background queue is unavailable.
 */
async function postDppSync<T>(body: unknown): Promise<T> {
  let token = "";
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key || !key.startsWith("sb-") || !key.endsWith("-auth-token")) continue;
      const value = JSON.parse(localStorage.getItem(key) || "null") as { access_token?: unknown } | null;
      if (typeof value?.access_token === "string") { token = value.access_token; break; }
    }
  } catch { /* browser storage may be unavailable */ }
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (token) headers["Authorization"] = `Bearer ${token}`;
  const res = await fetch("/api/dpp", { method: "POST", headers, body: JSON.stringify(body) });
  if (!res.ok) {
    const text = (await res.text().catch(() => "")).slice(0, 300);
    throw new Error(text || "Mimi abhi jawab nahi de pa rahi.");
  }
  const parsed = (await res.json()) as { data: T };
  return parsed.data;
}

/**
 * Runs one LLM-bound stage through the background queue: enqueue the task, then poll until
 * the worker has saved a result. Only a definite missing queue endpoint falls back to
 * the synchronous route; an accepted or ambiguous task is never duplicated.
 */
async function askDpp<T>(mode: "extract" | "solve", images: string[]): Promise<T> {
  try {
    return await runDppTask<T>(mode === "extract" ? "dpp.extract" : "dpp.solve", images);
  } catch (error) {
    if (error instanceof QueueUnavailableError) return postDppSync<T>({ mode, images });
    throw error;
  }
}

/** Credential or quota problems will not fix themselves, so the remaining calls are skipped. */
const isFatal = (message: string) => /key|access|limit|quota|configured/i.test(message);

/** Each call is retried once, because the free model sometimes returns empty or malformed JSON. */
async function withRetry<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (first) {
    if (first instanceof Error && isFatal(first.message)) throw first;
    return run();
  }
}

type Crop = { key: string; page: number; bbox: BBox };

async function cropAll(pages: PageImage[], crops: Crop[], onProgress: (p: Progress) => void): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const byPage = new Map<number, Crop[]>();
  for (const c of crops) byPage.set(c.page, [...(byPage.get(c.page) ?? []), c]);
  let done = 0;
  for (const [pageIndex, list] of byPage) {
    const source = pages[pageIndex];
    if (!source) continue;
    const bitmap = await createImageBitmap(source.blob);
    for (const { key, bbox } of list) {
      const pad = 0.004;
      const x = Math.max(0, bbox.x - pad) * bitmap.width;
      const y = Math.max(0, bbox.y - pad) * bitmap.height;
      const w = Math.min(bitmap.width - x, (bbox.w + pad * 2) * bitmap.width);
      const h = Math.min(bitmap.height - y, (bbox.h + pad * 2) * bitmap.height);
      const scale = Math.min(1, CROP_WIDTH / w);
      const canvas = makeCanvas(w * scale, h * scale);
      const ctx = canvas.getContext("2d");
      if (!ctx) continue;
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, x, y, w, h, 0, 0, canvas.width, canvas.height);
      out[key] = canvas.toDataURL("image/jpeg", 0.85);
      onProgress({ step: 2, fraction: ++done / crops.length });
    }
    bitmap.close();
  }
  return out;
}

function unionBbox(a: BBox, b: BBox): BBox {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  const right = Math.max(a.x + a.w, b.x + b.w);
  const bottom = Math.max(a.y + a.h, b.y + b.h);
  return { x, y, w: right - x, h: bottom - y };
}

export type PipelineResult = { dpp: StoredDpp; warnings: string[] };

export async function buildDpp(pages: PageImage[], fileName: string, onProgress: (p: Progress) => void): Promise<PipelineResult> {
  const warnings: string[] = [];

  // Step 2: read pages concurrently, capped so the free model is not rate limited.
  const batches: { offset: number; result: BatchResult }[] = [];
  const total = Math.ceil(pages.length / BATCH_SIZE);
  const jobs = Array.from({ length: total }, (_, b) => ({ offset: b * BATCH_SIZE }));
  let lastError = "";
  let done = 0;
  let stop = false;
  await mapWithConcurrency(jobs, EXTRACT_CONCURRENCY, async (job) => {
    const slice = pages.slice(job.offset, job.offset + BATCH_SIZE);
    try {
      // A fatal error elsewhere already ended the run; skip the queued batches.
      if (stop) return;
      const result = await withRetry(() => askDpp<BatchResult>("extract", slice.map((p) => p.sendUrl)));
      batches.push({ offset: job.offset, result });
    } catch (e) {
      lastError = e instanceof Error ? e.message : "Batch fail ho gaya.";
      warnings.push(`Pages ${job.offset + 1}-${job.offset + slice.length} padh nahi paaye: ${lastError}`);
      if (isFatal(lastError)) stop = true;
    } finally {
      done++;
      onProgress({ step: 1, fraction: done / total, message: `Batch ${done}/${total}` });
    }
  });
  // Never build a partial DPP when even one page batch failed extraction.
  if (warnings.length) {
    throw new Error(`Question extraction was incomplete. ${warnings[0]} No DPP was finalized.`);
  }

  // Batches finish out of order; mergeBatches expects them sorted by page offset.
  batches.sort((a, b) => a.offset - b.offset);
  onProgress({ step: 1, fraction: 1 });
  const merged = mergeBatches(batches);
  if (!merged.questions.length) throw new Error(lastError || "Is file mein koi question nahi mila. Saaf photo ya PDF try karein.");

  // Catch exact duplicate transcriptions even when they occur on opposite sides of a batch boundary.
  const seenQuestionFingerprints = new Set<string>();
  for (const question of merged.questions) {
    const fingerprint = [question.questionText ?? "", ...(question.options ?? [])]
      .join(" ")
      .trim()
      .toLowerCase()
      .replace(/\s+/g, " ");
    if (fingerprint && seenQuestionFingerprints.has(fingerprint)) {
      throw new Error("Duplicate questions were detected across the uploaded pages. DPP was not finalized.");
    }
    if (fingerprint) seenQuestionFingerprints.add(fingerprint);
  }

  // Step 3: crop questions, figures and sir's solutions.
  const crops: Crop[] = [];
  for (const q of merged.questions) {
    const figureOnQuestionPage = q.figBbox && (q.figPage ?? q.page) === q.page;
    // Keep a same-page figure inside the question image rather than displaying it
    // as a detached image below the question.
    const questionBbox = figureOnQuestionPage ? unionBbox(q.bbox, q.figBbox!) : q.bbox;
    crops.push({ key: imgKey("q", q.p, q.n), page: q.page, bbox: questionBbox });
    if (q.figBbox && q.figPage !== null && q.figPage !== q.page) {
      crops.push({ key: imgKey("f", q.p, q.n), page: q.figPage, bbox: q.figBbox });
    }
    if (q.solBbox && q.solPage !== null) crops.push({ key: imgKey("s", q.p, q.n), page: q.solPage, bbox: q.solBbox });
  }
  onProgress({ step: 2, fraction: 0 });
  const IMG = await cropAll(pages, crops, onProgress);

  const missingTeacherCrops = merged.questions.filter(
    (q) => q.solBbox && !IMG[imgKey("s", q.p, q.n)],
  );
  if (missingTeacherCrops.length) {
    throw new Error(`${missingTeacherCrops.length} teacher solution crop(s) could not be attached. DPP was not finalized.`);
  }

  // Step 4: Mimi writes solutions for questions that still have none.
  const needSolution = merged.questions.filter(
    (q) =>
      !q.solBbox &&
      (!hasCompleteSolutionText(q.ownSolution) || !q.k || !q.a.length) &&
      IMG[imgKey("q", q.p, q.n)],
  );
  const solved = new Map<DppQuestion, SolutionItem>();
  const groups: DppQuestion[][] = [];
  for (let i = 0; i < needSolution.length; i += 3) groups.push(needSolution.slice(i, i + 3));
  let solvedCount = 0;
  let solveStopped = false;
  await mapWithConcurrency(groups, SOLVE_CONCURRENCY, async (group) => {
    try {
      if (solveStopped) return;
      const items = await withRetry(() => askDpp<SolutionItem[]>("solve", group.map((q) => IMG[imgKey("q", q.p, q.n)]!)));
      for (const item of items) {
        const target = group[item.i];
        if (target) solved.set(target, item);
      }
    } catch (e) {
      warnings.push("Kuch questions ka solution Mimi nahi bana payi.");
      if (e instanceof Error && isFatal(e.message)) solveStopped = true;
    } finally {
      solvedCount++;
      onProgress({ step: 3, fraction: solvedCount / Math.max(1, groups.length) });
    }
  });
  onProgress({ step: 3, fraction: 1 });

  const Q: PlayerQ[] = merged.questions.map((q) => {
    const s = solved.get(q);
    const hasKey = q.a.length > 0;
    return {
      p: q.p,
      n: q.n,
      t: q.t,
      src: q.src,
      k: hasKey ? q.k : s?.k || q.k,
      a: hasKey ? q.a : s?.a ?? [],
      note: q.note,
      cn: s?.cn || q.cn,
      kp: s?.kp || q.kp,
      own: s?.ownSolution || q.ownSolution,
    };
  });

  // Do not show a "successful" review screen with a question whose teacher crop
  // and generated solution are both missing or incomplete.
  const incompleteSolutions = Q.filter((q, index) => {
    const source = merged.questions[index]!;
    const hasTeacherCrop = !!IMG[imgKey("s", source.p, source.n)];
    const hasCompleteFourStepSolution =
      hasCompleteSolutionText(q.own) &&
      !!q.k &&
      q.a.length > 0 &&
      q.a.every(Number.isFinite);
    return !hasTeacherCrop && !hasCompleteFourStepSolution;
  });
  if (incompleteSolutions.length) {
    throw new Error(`${incompleteSolutions.length} question solution(s) are missing or incomplete. DPP was not finalized.`);
  }

  onProgress({ step: 4, fraction: 1 });
  const dpp: StoredDpp = {
    id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    title: merged.title || fileName.replace(/\.[^.]+$/, "").slice(0, 80) || "Custom DPP",
    sub: merged.sub || "Custom DPP",
    createdAt: Date.now(),
    S: merged.sections,
    PRIM: merged.prim,
    Q,
    IMG,
  };
  return { dpp, warnings: [...new Set(warnings)] };
}
