export const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";
export const OPENROUTER_MODEL = "openrouter/free";

// Restrict both sides of the router: never allow a paid provider fallback.
export function freeRequestBody(body: string) {
  return JSON.stringify({
    ...JSON.parse(body),
    model: OPENROUTER_MODEL,
    provider: { max_price: { prompt: 0, completion: 0 } },
    // Free routed models are often reasoning models; without a cap they spend the whole token budget thinking and return no visible answer.
    reasoning: { effort: "low", exclude: true },
  });
}

export function openRouterError(status: number) {
  if (status === 402) return "OpenRouter free quota abhi available nahi hai. Paid model use nahi hua.";
  if (status === 429) return "OpenRouter ki free limit aa gayi hai. Thodi der baad try karein.";
  if (status === 401 || status === 403) return "OpenRouter key ko access nahi mila. Key aur account settings check karein.";
  return "OpenRouter abhi jawab nahi de pa raha. Dobara try karein.";
}
