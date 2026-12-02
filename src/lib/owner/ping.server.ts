import { PROVIDERS, providerKeySlots, type EnvLike, type ProviderId } from "../ai/providers";

/**
 * Key health pings for the `/owner` panel.
 *
 * Uses each provider's authenticated catalogue/metadata endpoint instead of a chat
 * completion, so pressing "Ping all keys" costs no model quota. Response bodies are never
 * returned or logged — a status code and an English line are enough.
 */

export type PingResult = {
  label: string;
  envName: string;
  ok: boolean;
  status: number;
  ms: number;
  note: string;
};

const PING_TIMEOUT_MS = 8_000;

function pingUrl(provider: ProviderId, baseUrl: string): string {
  // OpenRouter: authenticated key metadata. Gemini: authenticated model catalogue.
  return provider === "openrouter" ? `${baseUrl}/key` : `${baseUrl}/models`;
}

export async function pingProviderKey(
  provider: ProviderId,
  apiKey: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: boolean; status: number; note: string }> {
  const spec = PROVIDERS.find((entry) => entry.id === provider);
  if (!spec) return { ok: false, status: 0, note: "Unsupported provider." };

  const started = Date.now();
  try {
    const response = await fetchImpl(pingUrl(provider, spec.baseUrl), {
      method: "GET",
      headers: { Authorization: `Bearer ${apiKey}`, accept: "application/json" },
      signal: AbortSignal.timeout(PING_TIMEOUT_MS),
    });
    const ms = Date.now() - started;
    if (response.ok) return { ok: true, status: response.status, note: "Key is responding." };
    if (response.status === 401 || response.status === 403)
      return { ok: false, status: response.status, note: "Key was rejected by the provider." };
    if (response.status === 429)
      return { ok: true, status: response.status, note: "Key is valid but rate limited right now." };
    return { ok: false, status: response.status, note: "Provider returned an error." };
  } catch {
    return { ok: false, status: 0, note: "Could not reach the provider." };
  }
}

/** Pings every configured rotation slot, in the order the router uses them. */
export async function pingAllKeys(
  env: EnvLike,
  fetchImpl: typeof fetch = fetch,
): Promise<PingResult[]> {
  const slots: { label: string; envName: string; provider: ProviderId; key: string; index: number }[] = [];
  const providers: ProviderId[] = ["openrouter", "gemini"];

  for (const provider of providers) {
    const spec = PROVIDERS.find((entry) => entry.id === provider);
    if (!spec) continue;
    for (const slot of providerKeySlots(env, spec)) {
      const label = provider === "gemini" ? `Gemini #${slot.index + 1}` : slot.index === 0 ? "OpenRouter" : `OpenRouter #${slot.index + 1}`;
      slots.push({ label, envName: slot.envName, provider, key: slot.key, index: slot.index });
    }
  }

  return Promise.all(
    slots.map(async (slot) => {
      const started = Date.now();
      const result = await pingProviderKey(slot.provider, slot.key, fetchImpl);
      return {
        label: slot.label,
        envName: slot.envName,
        ok: result.ok,
        status: result.status,
        ms: Date.now() - started,
        note: result.note,
      };
    }),
  );
}
