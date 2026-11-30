import { createOpenAI } from "@ai-sdk/openai";
import { streamText, type ModelMessage } from "ai";
import { freeRequestBody, hasImageContent, modelPlan, OPENROUTER_BASE_URL, openRouterError } from "./openrouter-config";

/** Two tries per model: one for a flaky provider, then move on to the next model. */
const ATTEMPTS_PER_MODEL = 2;

async function producesText(result: ReturnType<typeof streamText>) {
  const reader = result.textStream.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return false;
      if (value.trim()) return true;
    }
  } catch {
    return false;
  } finally {
    // Only this tee branch is released; the response created later still receives the full text.
    reader.cancel().catch(() => {});
  }
}

type CallOptions = {
  maxOutputTokens?: number;
  timeoutMs?: number;
  /** Override the ordered model plan (first entry is tried first). */
  models?: string[];
};

export async function createOpenRouterCall(request: Request, messages: ModelMessage[], system: string, options: CallOptions = {}) {
  const apiKey = process.env["OPENROUTER_API_KEY"];
  if (!apiKey) return new Response("The OpenRouter key is not configured yet.", { status: 503 });

  const plan = options.models?.length ? options.models : modelPlan(hasImageContent(messages));
  let lastStatus = 503;

  for (const model of plan) {
    for (let attempt = 0; attempt < ATTEMPTS_PER_MODEL; attempt++) {
      let resolveStatus: (status: number) => void = () => {};
      const upstreamStatus = new Promise<number>((resolve) => { resolveStatus = resolve; });
      const provider = createOpenAI({
        baseURL: OPENROUTER_BASE_URL,
        apiKey,
        fetch: async (input, init) => {
          try {
            const response = await fetch(input, {
              ...init,
              ...(typeof init?.body === "string" ? { body: freeRequestBody(init.body, model) } : {}),
            });
            resolveStatus(response.status);
            return response;
          } catch {
            resolveStatus(503);
            throw new Error(openRouterError(503));
          }
        },
      });
      const result = streamText({
        model: provider.chat(model),
        messages,
        system,
        maxOutputTokens: options.maxOutputTokens ?? 4000,
        maxRetries: 0,
        abortSignal: AbortSignal.any([request.signal, AbortSignal.timeout(options.timeoutMs ?? 90_000)]),
        onError: () => { resolveStatus(503); },
      });
      lastStatus = await upstreamStatus;

      if (lastStatus < 200 || lastStatus >= 300) {
        // Quota and auth failures will not improve on another model or retry.
        if (lastStatus === 402 || lastStatus === 401 || lastStatus === 403) {
          return new Response(openRouterError(lastStatus), { status: lastStatus });
        }
        // Model unavailable or provider error: next model in the plan.
        break;
      }
      // A model can answer with reasoning only and no visible text; the next attempt fixes that.
      if (await producesText(result)) return result;
      lastStatus = 503;
    }
  }

  return new Response(openRouterError(lastStatus), { status: lastStatus >= 400 && lastStatus < 600 ? lastStatus : 503 });
}
