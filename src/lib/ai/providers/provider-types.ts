import type { ModelMessage, streamText } from "ai";

/**
 * The one input/output shape every provider adapter speaks.
 *
 * Gemini and OpenRouter differ in base URL, key names and request body, but the router
 * only ever needs to know "did this call start, and can I stream from it". Keeping both
 * adapters behind this type is what lets routes stay provider-agnostic.
 */
export type RouterProviderId = "gemini" | "openrouter";

export type StreamResult = ReturnType<typeof streamText>;

export type ProviderRequest = {
  apiKey: string;
  model: string;
  messages: ModelMessage[];
  system: string;
  maxOutputTokens: number;
  signal: AbortSignal;
};

export type ProviderOutcome =
  | { ok: true; status: number; result: StreamResult }
  | { ok: false; status: number; message: string };

/** What the router calls per attempt. Tests inject their own caller to avoid the network. */
export type ModelCaller = (
  request: ProviderRequest & { provider: RouterProviderId; keyIndex: number },
) => Promise<ProviderOutcome>;
