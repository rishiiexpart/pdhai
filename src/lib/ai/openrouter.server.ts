import { createOpenAI } from "@ai-sdk/openai";
import { streamText, type ModelMessage } from "ai";
import { freeRequestBody, OPENROUTER_BASE_URL, OPENROUTER_MODEL, openRouterError } from "./openrouter-config";

const MAX_ATTEMPTS = 3;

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

type CallOptions = { maxOutputTokens?: number; timeoutMs?: number };

export async function createOpenRouterCall(request: Request, messages: ModelMessage[], system: string, options: CallOptions = {}) {
  const apiKey = process.env["OPENROUTER_API_KEY"];
  if (!apiKey) return new Response("OpenRouter key abhi configured nahi hai.", { status: 503 });

  let lastStatus = 503;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    let resolveStatus: (status: number) => void = () => {};
    const upstreamStatus = new Promise<number>((resolve) => { resolveStatus = resolve; });
    const provider = createOpenAI({
      baseURL: OPENROUTER_BASE_URL,
      apiKey,
      fetch: async (input, init) => {
        try {
          const response = await fetch(input, {
            ...init,
            ...(typeof init?.body === "string" ? { body: freeRequestBody(init.body) } : {}),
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
      model: provider.chat(OPENROUTER_MODEL),
      messages,
      system,
      maxOutputTokens: options.maxOutputTokens ?? 4000,
      maxRetries: 0,
      abortSignal: AbortSignal.any([request.signal, AbortSignal.timeout(options.timeoutMs ?? 90_000)]),
      onError: () => { resolveStatus(503); },
    });
    lastStatus = await upstreamStatus;
    if (lastStatus < 200 || lastStatus >= 300) {
      // Quota and auth failures will not improve on retry.
      if (lastStatus === 402 || lastStatus === 401 || lastStatus === 403) break;
      continue;
    }
    // The free router sometimes picks a reasoning-only model that returns no visible answer; retry picks another.
    if (await producesText(result)) return result;
    lastStatus = 503;
  }
  return new Response(openRouterError(lastStatus), { status: lastStatus >= 400 ? lastStatus : 503 });
}
