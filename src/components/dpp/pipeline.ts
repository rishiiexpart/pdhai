import {
  mergeBatches,
  type BatchResult,
  type BBox,
  type DppQuestion,
  type SolutionItem,
} from "@/lib/dpp/schema";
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
const SEND_WIDTH = 1100;
const CROP_WIDTH = 900;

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
  if (!ctx) throw new Error("Browser canvas available nahi hai.");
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
  const pages: PageImage[] = [];
  const count = Math.min(doc.numPages, room);
  for (let i = 1; i <= count; i++) {
    const page = await doc.getPage(i);
    const viewport = page.getViewport({ scale: 2 });
    const canvas = makeCanvas(viewport.width, viewport.height);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Browser canvas available nahi hai.");
    await page.render({ canvas, canvasContext: ctx, viewport }).promise;
    pages.push(await pageFromCanvas(canvas));
    page.cleanup();
    onPage();
  }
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

async function postDpp<T>(body: unknown): Promise<T> {
  const res = await fetch("/api/dpp", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!res.ok) {
    const text = (await res.text().catch(() => "")).slice(0, 300);
    throw new Error(text || "Mimi abhi jawab nahi de pa rahi.");
  }
  const parsed = (await res.json()) as { data: T };
  return parsed.data;
}

/** Each call is retried once, because the free model sometimes returns empty or malformed JSON. */
async function withRetry<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (first) {
    if (first instanceof Error && /key|access|limit|quota|configured/i.test(first.message)) throw first;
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

const inside = (inner: BBox, outer: BBox) =>
  inner.x >= outer.x - 0.02 && inner.y >= outer.y - 0.02 && inner.x + inner.w <= outer.x + outer.w + 0.02 && inner.y + inner.h <= outer.y + outer.h + 0.02;

export type PipelineResult = { dpp: StoredDpp; warnings: string[] };

export async function buildDpp(pages: PageImage[], fileName: string, onProgress: (p: Progress) => void): Promise<PipelineResult> {
  const warnings: string[] = [];

  // Step 2: read pages in small batches to avoid timeouts.
  const batches: { offset: number; result: BatchResult }[] = [];
  const total = Math.ceil(pages.length / BATCH_SIZE);
  let lastError = "";
  for (let b = 0; b < total; b++) {
    const offset = b * BATCH_SIZE;
    const slice = pages.slice(offset, offset + BATCH_SIZE);
    onProgress({ step: 1, fraction: b / total, message: `Batch ${b + 1}/${total}` });
    try {
      const result = await withRetry(() => postDpp<BatchResult>({ mode: "extract", images: slice.map((p) => p.sendUrl) }));
      batches.push({ offset, result });
    } catch (e) {
      lastError = e instanceof Error ? e.message : "Batch fail ho gaya.";
      warnings.push(`Pages ${offset + 1}-${offset + slice.length} padh nahi paaye: ${lastError}`);
      if (/key|access|limit|quota|configured/i.test(lastError)) break;
    }
  }
  onProgress({ step: 1, fraction: 1 });
  const merged = mergeBatches(batches);
  if (!merged.questions.length) throw new Error(lastError || "Is file mein koi question nahi mila. Saaf photo ya PDF try karein.");

  // Step 3: crop questions, figures and sir's solutions.
  const crops: Crop[] = [];
  for (const q of merged.questions) {
    crops.push({ key: imgKey("q", q.p, q.n), page: q.page, bbox: q.bbox });
    if (q.figBbox && !inside(q.figBbox, q.bbox)) crops.push({ key: imgKey("f", q.p, q.n), page: q.page, bbox: q.figBbox });
    if (q.solBbox && q.solPage !== null) crops.push({ key: imgKey("s", q.p, q.n), page: q.solPage, bbox: q.solBbox });
  }
  onProgress({ step: 2, fraction: 0 });
  const IMG = await cropAll(pages, crops, onProgress);

  // Step 4: Mimi writes solutions for questions that still have none.
  const needSolution = merged.questions.filter((q) => !q.solBbox && q.ownSolution.trim().length < 20 && IMG[imgKey("q", q.p, q.n)]);
  const solved = new Map<DppQuestion, SolutionItem>();
  for (let i = 0; i < needSolution.length; i += 3) {
    const group = needSolution.slice(i, i + 3);
    onProgress({ step: 3, fraction: i / Math.max(1, needSolution.length) });
    try {
      const items = await withRetry(() => postDpp<SolutionItem[]>({ mode: "solve", images: group.map((q) => IMG[imgKey("q", q.p, q.n)]!) }));
      for (const item of items) {
        const target = group[item.i];
        if (target) solved.set(target, item);
      }
    } catch {
      warnings.push("Kuch questions ka solution Mimi nahi bana payi.");
    }
  }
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
