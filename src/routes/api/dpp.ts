import { createFileRoute } from "@tanstack/react-router";
import type { ModelMessage, UserContent } from "ai";
import { modelOf, routeModelCall } from "@/lib/ai/model-router";
import { buildDppAnalysisPrompt, buildDppExtractPrompt, buildDppSolvePrompt } from "@/lib/ai/dpp-agent";
import { extractJson, normalizeAnalysis, normalizeBatch, normalizeSolutions } from "@/lib/dpp/schema";
import { isIncomplete, rawQuestionCount } from "@/lib/dpp/extract-guard";
import { readJsonObject } from "@/lib/http/request-validation";
import { enforceRateLimit } from "@/lib/http/rate-limit.server";
import { authenticateStudent } from "@/lib/auth/student-auth.server";

const MAX_IMAGE_CHARS = 4_500_000;
const MAX_BODY_BYTES = 20_000_000;
const IMAGE_PATTERN = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
/** Shared limits for extraction and solving; the router owns the ordered model chain. */
const CALL_OPTIONS = {
  maxOutputTokens: 9000,
  timeoutMs: 150_000,
  // A reply that is not valid JSON is rejected so the next free model is tried.
  validate: (text: string) => extractJson(text) !== null,
};

type DppBody = { mode?: string; images?: unknown; summary?: unknown };

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

const plain = (text: string, status: number) => new Response(text, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });

function readImages(value: unknown, max: number): string[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > max) return null;
  const images = value.filter((v): v is string => typeof v === "string" && v.length < MAX_IMAGE_CHARS && IMAGE_PATTERN.test(v));
  return images.length === value.length ? images : null;
}

function imageContent(text: string, images: string[]): ModelMessage[] {
  const content: UserContent = [{ type: "text", text }];
  for (const dataUrl of images) {
    const mediaType = dataUrl.slice(5, dataUrl.indexOf(";"));
    content.push({ type: "image", image: dataUrl.split(",")[1] ?? "", mediaType });
  }
  return [{ role: "user", content }];
}

const BAD_REPLY = "Mimi's reply could not be read. Please try again.";

function completeSolutions(solutions: ReturnType<typeof normalizeSolutions>, expected: number): boolean {
  if (!solutions || solutions.length !== expected) return false;
  return solutions.every((item, index) =>
    item.i === index &&
    (item.questionText ?? "").trim().length >= 8 &&
    item.ownSolution.trim().length >= 100 &&
    [1, 2, 3, 4].every((step) => new RegExp(`Step\\s*${step}\\b`, "i").test(item.ownSolution)) &&
    item.cn.trim().length >= 8 &&
    !!item.k &&
    item.a.length > 0 &&
    item.a.every(Number.isFinite)
  );
}

async function runExtract(request: Request, images: string[], note: string) {
  const messages = imageContent(
    `Attached: ${images.length} page image(s), indexes 0 to ${images.length - 1}.${note} Return the JSON object.`,
    images,
  );
  const call = await routeModelCall(request, messages, buildDppExtractPrompt(), { ...CALL_OPTIONS, task: "dpp_extract" });
  if (call instanceof Response) return call;
  const raw = extractJson(await call.text);
  return { raw, batch: normalizeBatch(raw, images.length), model: modelOf(call) };
}

export const Route = createFileRoute("/api/dpp")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!(await authenticateStudent(request))) return plain("Sign in is required to use Rishi DPP.", 401);
        const limited = enforceRateLimit(request, { scope: "dpp-direct", limit: 12, windowMs: 60_000 });
        if (limited) return plain("Too many DPP requests. Please wait a moment and try again.", 429);
        const parsed = await readJsonObject(request, MAX_BODY_BYTES);
        if (!parsed.ok) return plain(parsed.error, parsed.status);
        const body = parsed.value as DppBody;
        if (typeof body.mode !== "string") return plain("A valid DPP mode is required.", 400);

        if (body.mode === "extract") {
          const images = readImages(body.images, 4);
          if (!images) return plain("The page images are invalid (maximum 4 pages at a time).", 400);

          const first = await runExtract(request, images, "");
          if (first instanceof Response) return first;

          let batch = first.batch;
          let model = first.model;
          const firstIncomplete = isIncomplete(first.raw, first.batch);
          // One corrective pass when questions were dropped, merged or had an unusable crop box.
          if (firstIncomplete) {
            const missing = Math.max(rawQuestionCount(first.raw) - (batch?.questions.length ?? 0), 0);
            const note =
              ` The previous answer was incomplete${missing ? ` (${missing} question(s) missing)` : ""}.` +
              " Index every question on the pages first, then return exactly one entry per question, in order," +
              " each with a valid bbox that includes the complete question, all options and any figure." +
              " Keep own_solution empty; solutions are generated in a separate stage.";
            const retry = await runExtract(request, images, note);
            if (retry instanceof Response) return retry;
            if (!retry.batch || isIncomplete(retry.raw, retry.batch)) return plain(BAD_REPLY, 502);
            batch = retry.batch;
            model = retry.model;
          }
          if (!batch) return plain(BAD_REPLY, 502);
          return json({ data: batch, meta: { model } });
        }

        if (body.mode === "solve") {
          const images = readImages(body.images, 3);
          if (!images) return plain("The question images are invalid (maximum 3 at a time).", 400);
          const messages = imageContent(`Attached: ${images.length} question image(s), indexes 0 to ${images.length - 1}. Return exactly one complete solution per image.`, images);
          const first = await routeModelCall(request, messages, buildDppSolvePrompt(), { ...CALL_OPTIONS, task: "dpp_solve" });
          if (first instanceof Response) return first;
          let solutions = normalizeSolutions(extractJson(await first.text));
          let model = modelOf(first);
          if (!completeSolutions(solutions, images.length)) {
            const retryMessages = imageContent(
              `Your previous response was incomplete. Correct it: provide exactly ${images.length} entries, indexes 0 to ${images.length - 1} exactly once and in order. Every entry needs a full four-step solution, concept explanation and question transcription. Return only the corrected JSON.`,
              images,
            );
            const retry = await routeModelCall(request, retryMessages, buildDppSolvePrompt(), { ...CALL_OPTIONS, task: "dpp_solve" });
            if (retry instanceof Response) return retry;
            solutions = normalizeSolutions(extractJson(await retry.text));
            model = modelOf(retry);
          }
          if (!completeSolutions(solutions, images.length)) return plain(BAD_REPLY, 502);
          return json({ data: solutions, meta: { model } });
        }

        if (body.mode === "analysis") {
          const summary = JSON.stringify(body.summary ?? null);
          if (!body.summary || summary.length > 20_000) return plain("The attempt summary is invalid.", 400);
          const messages: ModelMessage[] = [{ role: "user", content: `Attempt summary JSON:\n${summary}` }];
          const call = await routeModelCall(request, messages, buildDppAnalysisPrompt(), {
            ...CALL_OPTIONS,
            maxOutputTokens: 3000,
            timeoutMs: 90_000,
            task: "dpp_analysis",
          });
          if (call instanceof Response) return call;
          const analysis = normalizeAnalysis(extractJson(await call.text));
          if (!analysis) return plain(BAD_REPLY, 502);
          return json({ data: analysis, meta: { model: modelOf(call) } });
        }

        return plain("Unknown mode.", 400);
      },
    },
  },
});
