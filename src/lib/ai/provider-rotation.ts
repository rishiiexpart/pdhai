import { planCandidates, type EnvLike, type ProviderId, type RotationCandidate } from "./providers";

/**
 * Key-rotation executor for free-tier models.
 *
 * On a 429/402 the offending key goes on a cooldown and the next key (then the next
 * provider) is tried immediately, so a rate limit costs one request instead of the job.
 * An auth failure retires the key for the process lifetime, and a bad model slug only
 * skips that model.
 */

export type ContentPart = { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } };
export type ChatMessage = { role: "system" | "user"; content: string | ContentPart[] };

export type RotationAttempt = {
  provider: ProviderId;
  model: string;
  keyIndex: number;
  status: number;
  ok: boolean;
  error?: string;
};

export type RotationSuccess = {
  text: string;
  provider: ProviderId;
  model: string;
  keyIndex: number;
  attempts: RotationAttempt[];
};

export type CallOptions = {
  messages: ChatMessage[];
  /** Prepended as a system message. */
  system?: string;
  hasImages: boolean;
  maxTokens?: number;
  temperature?: number;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  env?: EnvLike;
  now?: () => number;
};

const KEY_COOLDOWN_MS = 60_000;
const SERVER_COOLDOWN_MS = 15_000;
const MODEL_COOLDOWN_MS = 30_000;

const cooldowns = new Map<string, number>();
const retiredKeys = new Set<string>();

/** Test seam: clears cooldown and retirement state between cases. */
export function resetRotationState(): void {
  cooldowns.clear();
  retiredKeys.clear();
}

export class NoProvidersConfiguredError extends Error {
  constructor() {
    super(
      "No AI provider keys are configured. Add GROQ_API_KEY, GEMINI_API_KEY, HUGGINGFACE_API_KEY or OPENROUTER_API_KEY to process background DPP tasks.",
    );
    this.name = "NoProvidersConfiguredError";
  }
}

export class AllProvidersFailedError extends Error {
  readonly attempts: RotationAttempt[];

  constructor(attempts: RotationAttempt[]) {
    const summary = summarize(attempts);
    super(`Every free provider was rate limited or unavailable. ${summary}`);
    this.name = "AllProvidersFailedError";
    this.attempts = attempts;
  }
}

function summarize(attempts: RotationAttempt[]): string {
  if (!attempts.length) return "No candidates were attempted.";
  const last = attempts[attempts.length - 1]!;
  const rateLimited = attempts.filter((a) => a.status === 429 || a.status === 402).length;
  const auth = attempts.filter((a) => a.status === 401 || a.status === 403).length;
  const parts = [`Tried ${attempts.length} provider/model/key combination(s).`];
  if (rateLimited) parts.push(`${rateLimited} were rate limited.`);
  if (auth) parts.push(`${auth} had an invalid key.`);
  parts.push(`Last error: ${last.provider}/${last.model} -> ${last.error ?? `HTTP ${last.status}`}.`);
  return parts.join(" ");
}

function candidateKey(c: { provider: ProviderId; keyIndex: number }): string {
  return `${c.provider}:${c.keyIndex}`;
}

function modelKey(c: { provider: ProviderId; model: string }): string {
  return `${c.provider}:${c.model}`;
}

function cooldown(map: Map<string, number>, key: string, ms: number, now: number): void {
  map.set(key, now + ms);
}

function readText(payload: unknown): string {
  const choices = (payload as { choices?: { message?: { content?: unknown } }[] } | null)?.choices;
  const content = choices?.[0]?.message?.content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => (typeof part === "string" ? part : typeof part?.text === "string" ? part.text : ""))
      .join("");
  }
  return "";
}

async function errorText(response: Response): Promise<string> {
  try {
    const text = await response.text();
    return text.slice(0, 300) || response.statusText;
  } catch {
    return response.statusText;
  }
}

/**
 * Calls the first provider/key/model that answers, rotating on failure.
 * Throws {@link AllProvidersFailedError} when every candidate is exhausted.
 */
export async function callWithRotation(options: CallOptions): Promise<RotationSuccess> {
  const env = options.env ?? ((typeof process === "undefined" ? {} : process.env) as EnvLike);
  const now = options.now ?? Date.now;
  const doFetch = options.fetchImpl ?? fetch;
  const candidates: RotationCandidate[] = planCandidates(env, options.hasImages);

  if (!candidates.length) throw new NoProvidersConfiguredError();

  const messages: ChatMessage[] = options.system
    ? [{ role: "system", content: options.system }, ...options.messages]
    : options.messages;

  const attempts: RotationAttempt[] = [];

  for (const candidate of candidates) {
    const at = now();
    const keyId = candidateKey(candidate);
    const modelId = modelKey(candidate);
    const record = (status: number, error?: string) => {
      attempts.push({
        provider: candidate.provider,
        model: candidate.model,
        keyIndex: candidate.keyIndex,
        status,
        ok: false,
        ...(error ? { error } : {}),
      });
    };

    if (retiredKeys.has(keyId)) {
      record(401, "key retired after an auth error");
      continue;
    }
    const keyUntil = cooldowns.get(keyId) ?? 0;
    if (keyUntil > at) {
      record(429, `key cooling down for ${Math.ceil((keyUntil - at) / 1000)}s`);
      continue;
    }
    const modelUntil = cooldowns.get(modelId) ?? 0;
    if (modelUntil > at) {
      record(404, "model cooling down after a bad response");
      continue;
    }

    try {
      const response = await doFetch(`${candidate.baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${candidate.key}`,
          ...(candidate.provider === "openrouter" ? { "http-referer": "https://padhai.app", "x-title": "PadhAI DPP Queue" } : {}),
        },
        body: JSON.stringify({
          model: candidate.model,
          messages,
          max_tokens: options.maxTokens ?? 4096,
          temperature: options.temperature ?? 0.2,
          stream: false,
        }),
        signal: AbortSignal.timeout(options.timeoutMs ?? 120_000),
      });

      if (!response.ok) {
        const detail = await errorText(response);
        const status = response.status;

        if (status === 429 || status === 402) {
          cooldown(cooldowns, keyId, KEY_COOLDOWN_MS, now());
          record(status, detail);
          continue;
        }
        if (status === 401 || status === 403) {
          retiredKeys.add(keyId);
          record(status, detail);
          continue;
        }
        if (status === 404 || status === 400 || status === 422) {
          // Usually a retired model slug: skip this model everywhere, keep the key.
          cooldown(cooldowns, modelId, MODEL_COOLDOWN_MS, now());
          record(status, detail);
          continue;
        }
        cooldown(cooldowns, keyId, SERVER_COOLDOWN_MS, now());
        record(status, detail);
        continue;
      }

      const text = readText(await response.json());
      if (!text.trim()) {
        cooldown(cooldowns, modelId, MODEL_COOLDOWN_MS, now());
        record(200, "provider returned an empty reply");
        continue;
      }

      return {
        text,
        provider: candidate.provider,
        model: candidate.model,
        keyIndex: candidate.keyIndex,
        attempts,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      cooldown(cooldowns, keyId, SERVER_COOLDOWN_MS, now());
      record(0, message);
    }
  }

  throw new AllProvidersFailedError(attempts);
}
