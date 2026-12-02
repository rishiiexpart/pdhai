import { createOpenAI } from "@ai-sdk/openai";
import { streamText } from "ai";
import { freeRequestBody, OPENROUTER_BASE_URL, openRouterError } from "../openrouter-config";
import type { ProviderOutcome, ProviderRequest } from "./provider-types";

/**
 * OpenRouter adapter.
 *
 * Every request body is rewritten through `freeRequestBody`, which pins
 * `provider.max_price` to zero for both prompt and completion. That is the paid-model
 * guard: even if a caller asks for a paid slug, OpenRouter may only route to a free
 * provider, so this path can never spend credits.
 *
 * The HTTP status is captured from the transport because `streamText` resolves even on a
 * 4xx/5xx body; the router needs the real status to decide "rotate key" vs "next model".
 */
export async function streamWithOpenRouter(request: ProviderRequest): Promise<ProviderOutcome> {
  let settle: (status: number) => void = () => {};
  const statusPromise = new Promise<number>((resolve) => {
    settle = resolve;
  });

  const provider = createOpenAI({
    baseURL: OPENROUTER_BASE_URL,
    apiKey: request.apiKey,
    fetch: async (input, init) => {
      const options: RequestInit = { ...init };
      if (typeof options.body === "string") options.body = freeRequestBody(options.body, request.model);
      try {
        const response = await fetch(input, options);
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
    // The router owns retries and model switching; the SDK must not retry behind its back.
    maxRetries: 0,
    abortSignal: request.signal,
    onError: () => settle(503),
  });

  const status = await statusPromise;
  if (status < 200 || status >= 300) {
    return { ok: false, status, message: openRouterError(status) };
  }
  return { ok: true, status, result };
}
