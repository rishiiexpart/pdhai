export const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";

/**
 * Active free models, best first.
 * Pinned free slugs get deprecated and start returning 404, so `openrouter/free` leads:
 * OpenRouter's own router picks a live free model per request (vision-capable when a page
 * photo is attached) instead of pinning a slug that can disappear. The concrete slug stays
 * as the second attempt so a router outage still has a named fallback.
 */
export const VISION_MODELS = [
  "openrouter/free",
  "nvidia/nemotron-3.5-super-vl:free",
] as const;

/** Text-only free models for doubt solving, formula sheets and lessons (no page attached). */
export const TEXT_MODELS = [
  "openrouter/free",
  "google/gemma-4-26b-a4b-it:free",
] as const;

/** Primary model. Named export kept because the streaming client and tests import it. */
export const OPENROUTER_MODEL: string = VISION_MODELS[0];

/** Hard zero ceiling on both sides of the router: a paid provider can never answer. */
export const ZERO_PRICE_PROVIDER = { max_price: { prompt: 0, completion: 0 } } as const;

/** Ordered model attempts for one request. Images attached => fast vision models first. */
export function modelPlan(hasImages: boolean): string[] {
  return [...(hasImages ? VISION_MODELS : TEXT_MODELS)];
}

/** True when any message carries an image or file part (used to pick the vision plan). */
export function hasImageContent(messages: readonly { content: unknown }[]): boolean {
  return messages.some(
    (message) =>
      Array.isArray(message.content) &&
      message.content.some((part) => {
        if (typeof part !== "object" || part === null) return false;
        const type = (part as { type?: unknown }).type;
        return type === "image" || type === "file";
      }),
  );
}

/**
 * Rewrites a provider request body so it always targets `model` and can only be served
 * by a zero-price provider, preferring the fastest one.
 */
export function freeRequestBody(body: string, model: string = OPENROUTER_MODEL) {
  const parsed = JSON.parse(body) as Record<string, unknown>;
  const rawProvider = parsed["provider"];
  const provider = typeof rawProvider === "object" && rawProvider !== null ? (rawProvider as Record<string, unknown>) : {};
  return JSON.stringify({
    ...parsed,
    model,
    provider: {
      ...provider,
      // Never allow a paid prompt or completion provider.
      max_price: { prompt: 0, completion: 0 },
      // Several free providers usually serve the same model: take the fastest one.
      sort: "throughput",
      allow_fallbacks: true,
    },
    // Fast models plus a small reasoning budget: no tokens burnt on hidden thinking,
    // which would otherwise delay the first visible token.
    reasoning: { effort: "low", exclude: true },
  });
}

export function openRouterError(status: number) {
  if (status === 402) return "OpenRouter free quota abhi available nahi hai. Paid model use nahi hua.";
  if (status === 429) return "OpenRouter ki free limit aa gayi hai. Thodi der baad try karein.";
  if (status === 401 || status === 403) return "OpenRouter key ko access nahi mila. Key aur account settings check karein.";
  if (status === 404 || status === 400) return "Yeh free model abhi available nahi hai. Doosra free model try karein.";
  return "OpenRouter abhi jawab nahi de pa raha. Dobara try karein.";
}
