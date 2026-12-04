import { buildDppExtractPrompt, buildDppSolvePrompt } from "./dpp-agent";
import { callWithRotation, type ChatMessage, type ContentPart } from "./provider-rotation";
import { buildStubExtract, buildStubSolutions, offlineStubEnabled } from "./offline-stub.server";
import { configuredProviders, type EnvLike } from "./providers";
import { BAD_REPLY, isIncomplete } from "@/lib/dpp/extract-guard";
import { extractJson, normalizeBatch, normalizeSolutions, type BatchResult, type SolutionItem } from "@/lib/dpp/schema";
import type { ProviderInfo } from "@/lib/queue/types";

/**
 * The LLM-bound half of DPP generation, shared by the queue worker and any caller that
 * wants the same prompts and validation without a streaming response.
 *
 * Cropping is deliberately not here: it needs a canvas, so the browser still owns it.
 */

export type RunnerOptions = {
  env?: EnvLike;
  fetchImpl?: typeof fetch;
  now?: () => number;
  timeoutMs?: number;
};

export type ExtractOutcome = { batch: BatchResult; provider: ProviderInfo };
export type SolveOutcome = { solutions: SolutionItem[]; provider: ProviderInfo };

/**
 * Rishi has a completely separate credential namespace from Mimi.
 *
 * Add any number of keys as comma-separated values in the matching RISHI_*_API_KEYS
 * secret. Only RISHI-prefixed variables are mapped into the DPP provider router;
 * Mimi's unprefixed credentials are never read by this worker.
 */
export function rishiProviderEnv(source: EnvLike): EnvLike {
  const mapped: EnvLike = {};
  // The offline demo flag is not a credential, so it passes through unchanged.
  if (source["DPP_OFFLINE_STUB"]) mapped["DPP_OFFLINE_STUB"] = source["DPP_OFFLINE_STUB"];
  const supported = ["GROQ_", "GEMINI_", "HUGGINGFACE_", "OPENROUTER_", "OPENAI_"];
  // A configured key alone can never activate paid OpenAI calls.
  if (source["RISHI_ALLOW_PAID_API"]) mapped["ALLOW_PAID_API"] = source["RISHI_ALLOW_PAID_API"];
  for (const [name, value] of Object.entries(source)) {
    if (!name.startsWith("RISHI_") || !value?.trim()) continue;
    const providerVariable = name.slice("RISHI_".length);
    if (supported.some((prefix) => providerVariable.startsWith(prefix))) {
      mapped[providerVariable] = value;
    }
  }
  return mapped;
}

function envOf(options: RunnerOptions): EnvLike {
  const source = options.env ?? ((typeof process === "undefined" ? {} : process.env) as EnvLike);
  return rishiProviderEnv(source);
}

function providerInfo(provider: string, model: string, keyIndex: number): ProviderInfo {
  return { id: provider, model, keyIndex };
}

function imageMessages(instruction: string, images: string[]): ChatMessage[] {
  const parts: ContentPart[] = [{ type: "text", text: instruction }];
  for (const url of images) parts.push({ type: "image_url", image_url: { url } });
  return [{ role: "user", content: parts }];
}

/**
 * Extracts one batch of pages. A structurally thin reply triggers exactly one corrective
 * pass, mirroring the synchronous route so quality does not regress on the queue path.
 */
export async function extractDppBatch(images: string[], options: RunnerOptions = {}): Promise<ExtractOutcome> {
  const env = envOf(options);

  // Credential-free demo mode: only when no provider is configured at all.
  if (!configuredProviders(env).length && offlineStubEnabled(env)) {
    return {
      batch: buildStubExtract(images.length),
      provider: { id: "offline-stub", model: "offline-stub", keyIndex: 0, stub: true },
    };
  }

  const pageCount = images.length;

  const attempt = async (correction: string) => {
    const reply = await callWithRotation({
      messages: imageMessages(
        `${correction}The upload contains ${pageCount} page image(s), numbered 1 to ${pageCount} in the order sent. Extract every question you can see.`,
        images,
      ),
      system: buildDppExtractPrompt(),
      hasImages: true,
      maxTokens: 9000,
      timeoutMs: options.timeoutMs ?? 150_000,
      env,
      ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
      ...(options.now ? { now: options.now } : {}),
    });
    const raw = extractJson(reply.text);
    return {
      raw,
      batch: normalizeBatch(raw, pageCount),
      provider: providerInfo(reply.provider, reply.model, reply.keyIndex),
    };
  };

  let result = await attempt("");
  if (!result.batch || isIncomplete(result.raw, result.batch)) {
    const corrective = await attempt(
      "Your previous reply was incomplete or could not be parsed. Return complete extraction JSON, every question in order, with full transcription and crop boundaries. Do not solve questions. ",
    ).catch(() => null);
    if (corrective?.batch && !isIncomplete(corrective.raw, corrective.batch)) {
      result = corrective;
    } else {
      // Never pass a known-incomplete extraction to the browser as a successful batch.
      throw new Error(BAD_REPLY);
    }
  }

  if (!result.batch || isIncomplete(result.raw, result.batch)) throw new Error(BAD_REPLY);
  if (!options.env && !options.fetchImpl) {
    const { enrichQuestionCache } = await import('@/lib/learning/questions.server');
    await enrichQuestionCache(result.batch);
  }
  return { batch: result.batch, provider: result.provider };
}

/** Writes and validates one complete Kota-style solution for every cropped question. */
export async function solveDppBatch(images: string[], options: RunnerOptions = {}): Promise<SolveOutcome> {
  const env = envOf(options);

  if (!configuredProviders(env).length && offlineStubEnabled(env)) {
    const solutions = buildStubSolutions(images.length);
    if (!isCompleteSolutionSet(solutions, images.length)) throw new Error(BAD_REPLY);
    return {
      solutions,
      provider: { id: "offline-stub", model: "offline-stub", keyIndex: 0, stub: true },
    };
  }

  const attempt = async (correction: string) => {
    const reply = await callWithRotation({
      messages: imageMessages(
        `${correction}The upload contains ${images.length} cropped question image(s), numbered 0 to ${images.length - 1} in the order sent. Return exactly one fully worked solution for every image.`,
        images,
      ),
      system: buildDppSolvePrompt(),
      hasImages: true,
      maxTokens: 9000,
      timeoutMs: options.timeoutMs ?? 150_000,
      env,
      ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
      ...(options.now ? { now: options.now } : {}),
    });
    return {
      solutions: normalizeSolutions(extractJson(reply.text)),
      provider: providerInfo(reply.provider, reply.model, reply.keyIndex),
    };
  };

  let result = await attempt("");
  if (!isCompleteSolutionSet(result.solutions, images.length)) {
    result = await attempt(
      "Your previous response was incomplete. Correct it: include every image index exactly once, in order, and provide a complete four-step worked solution and concept explanation for each. ",
    );
  }
  if (!isCompleteSolutionSet(result.solutions, images.length)) throw new Error(BAD_REPLY);
  return { solutions: result.solutions!, provider: result.provider };
}

/** Reject missing, duplicated, out-of-order or explanation-free solution entries. */
function isCompleteSolutionSet(
  solutions: SolutionItem[] | null,
  expected: number,
): solutions is SolutionItem[] {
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
