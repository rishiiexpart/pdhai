import { createOpenAI } from "@ai-sdk/openai";
import { streamText, type ModelMessage } from "ai";
import { freeRequestBody, OPENROUTER_BASE_URL, OPENROUTER_MODEL, openRouterError } from "./openrouter-config";

export async function createOpenRouterCall(request: Request, messages: ModelMessage[], system: string) {
  const apiKey = process.env["OPENROUTER_API_KEY"];
  if (!apiKey) return new Response("OpenRouter key abhi configured nahi hai.", { status: 503 });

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
    maxOutputTokens: 1800,
    maxRetries: 0,
    abortSignal: AbortSignal.any([request.signal, AbortSignal.timeout(90_000)]),
    onError: () => { resolveStatus(503); },
  });
  const status = await upstreamStatus;
  if (status < 200 || status >= 300) {
    return new Response(openRouterError(status), { status: status >= 400 ? status : 503 });
  }
  return result;
}