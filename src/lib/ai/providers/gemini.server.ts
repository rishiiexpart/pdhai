import { createOpenAI } from "@ai-sdk/openai";
import { streamText } from "ai";
import type { ProviderOutcome, ProviderRequest } from "./provider-types";

/**
 * Google AI Studio (Gemini) adapter, reached through its OpenAI-compatible endpoint so it
 * shares one transport with the OpenRouter adapter.
 *
 * Gemini's free tier is metered per key, not per price ceiling, so there is no
 * `max_price` body rewrite here. The paid-model guard lives on the OpenRouter side; this
 * adapter only ever receives model ids from the router's fixed free lists.
 */
const GEMINI_OPENAI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/openai";

function geminiError(status: number): string {
  if (status === 429) return "Gemini's free limit was reached. The next free model is being tried.";
  if (status === 401 || status === 403) return "The Gemini key was rejected. Another free key or model is being tried.";
  if (status === 404) return "This Gemini model is not available on the free tier. The next free model is being tried.";
  if (status === 400 || status === 422) return "Gemini could not read this request. The next free model is being tried.";
  return "Gemini could not be reached. The next free model is being tried.";
}

export async function streamWithGemini(request: ProviderRequest): Promise<ProviderOutcome> {
  let settle: (status: number) => void = () => {};
  const statusPromise = new Promise<number>((resolve) => {
    settle = resolve;
  });

  const provider = createOpenAI({
    baseURL: GEMINI_OPENAI_BASE_URL,
    apiKey: request.apiKey,
    fetch: async (input, init) => {
      try {
        const response = await fetch(input, init);
        settle(response.status);
        return response;
      } catch (error) {
        settle(503);
        throw error;
      }
    },
  });

  const result = streamText({
    model: provider.chat(request.model),
    system: request.system,
    messages: request.messages,
    maxOutputTokens: request.maxOutputTokens,
    maxRetries: 0,
    abortSignal: request.signal,
    onError: () => settle(503),
  });

  const status = await statusPromise;
  if (status < 200 || status >= 300) {
    return { ok: false, status, message: geminiError(status) };
  }
  return { ok: true, status, result };
}
