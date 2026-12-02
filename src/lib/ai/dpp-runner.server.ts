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

function envOf(options: RunnerOptions): EnvLike {
  if (options.env) return options.env;
  return (typeof process === "undefined" ? {} : process.env) as EnvLike;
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
      ...(options.env ? { env: options.env } : {}),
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
    if (corrective?.batch && (!result.batch || !isIncomplete(corrective.raw, corrective.batch))) {
      result = corrective;
    }
  }

  if (!result.batch) throw new Error(BAD_REPLY);
  if (!options.env && !options.fetchImpl) {
    const { enrichQuestionCache } = await import('@/lib/learning/questions.server');
    await enrichQuestionCache(result.batch);
  }
  return { batch: result.batch, provider: result.provider };
}

/** Writes Kota-style solutions for one batch of already-cropped question images. */
export async function solveDppBatch(images: string[], options: RunnerOptions = {}): Promise<SolveOutcome> {
  const env = envOf(options);

  if (!configuredProviders(env).length && offlineStubEnabled(env)) {
    return {
      solutions: buildStubSolutions(images.length),
      provider: { id: "offline-stub", model: "offline-stub", keyIndex: 0, stub: true },
    };
  }

  const reply = await callWithRotation({
    messages: imageMessages(
      `The upload contains ${images.length} cropped question image(s), numbered 1 to ${images.length} in the order sent. Solve each one.`,
      images,
    ),
    system: buildDppSolvePrompt(),
    hasImages: true,
    maxTokens: 9000,
    timeoutMs: options.timeoutMs ?? 150_000,
    ...(options.env ? { env: options.env } : {}),
    ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
    ...(options.now ? { now: options.now } : {}),
  });

  const solutions = normalizeSolutions(extractJson(reply.text));
  if (!solutions) throw new Error(BAD_REPLY);

  return { solutions, provider: providerInfo(reply.provider, reply.model, reply.keyIndex) };
}
