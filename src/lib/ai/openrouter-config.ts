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

/** Tasks that get their own ordered model chain. */
export const TASKS = ["dpp", "qa", "slides", "animation"] as const;
export type TaskType = (typeof TASKS)[number];

/**
 * Per-task model chains, best first, free models only.
 * Every request also caps provider price at 0, so a paid model can never be billed here.
 * The user-facing families are kept, but only their free variants exist in this file:
 * `google/gemini-2.5-flash` and `nvidia/nemotron-3.5-lightning` (no `:free`) are paid, and
 * `google/gemma-4-31b` / `google/gemma-4-26b-a4b` are not real IDs (the slugs carry `-it`).
 * `openrouter/free` closes every chain as a live catch-all because pinned free slugs get
 * deprecated without notice.
 */
export const TASK_MODELS: Record<TaskType, readonly string[]> = {
  // Page photos: the free router picks a vision-capable free model, with a named vision fallback.
  dpp: ["openrouter/free", "nvidia/nemotron-3.5-super-vl:free"],
  // Doubt solving and explanations: strongest free text model first.
  qa: ["google/gemma-4-31b-it:free", "openrouter/free"],
  // Lesson slides: fastest free text model, so the first slide lands quickly.
  slides: ["nvidia/nemotron-3.5-lightning:free", "openrouter/free"],
  // Animation reasoning: small fast model, then the lightning fallback, then the router.
  animation: ["google/gemma-4-26b-a4b-it:free", "nvidia/nemotron-3.5-lightning:free", "openrouter/free"],
};

/** Unknown or missing task names fall back to the doubt-solving chain. */
export function parseTask(value: unknown): TaskType {
  return typeof value === "string" && (TASKS as readonly string[]).includes(value) ? (value as TaskType) : "qa";
}

/** Ordered model attempts for a task. The streaming client walks this list on failure. */
export function modelPlanForTask(task: TaskType | string): string[] {
  return [...TASK_MODELS[parseTask(task)]];
}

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
  if (status === 402) return "OpenRouter's free quota is unavailable right now. No paid model was used.";
  if (status === 429) return "OpenRouter's free limit was reached. Please try again in a minute.";
  if (status === 401 || status === 403) return "The OpenRouter key has no access. Check the key and account settings.";
  if (status === 404 || status === 400) return "That free model is unavailable right now. Another free model will be tried.";
  return "OpenRouter is not responding right now. Please try again.";
}
