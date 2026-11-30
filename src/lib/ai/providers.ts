import { TEXT_MODELS, VISION_MODELS } from "./openrouter-config";

/**
 * Free-tier provider catalogue for the background queue.
 *
 * Every entry speaks the OpenAI chat-completions shape, so one fetch implementation with
 * key rotation covers all of them and no extra SDK is needed. Model slugs on free tiers
 * change often, so each list can be overridden with `<ID>_VISION_MODELS` /
 * `<ID>_TEXT_MODELS` (comma separated) without touching code.
 */

export type ProviderId = "groq" | "gemini" | "huggingface" | "openrouter";

export type ProviderSpec = {
  id: ProviderId;
  label: string;
  baseUrl: string;
  /** Single-key variable, kept for compatibility with existing setups. */
  keyEnv: string;
  /** Comma-separated multi-key variable used for rotation. */
  keysEnv: string;
  /** Additional accepted variable names for the same provider. */
  keyAliases?: string[];
  vision: readonly string[];
  text: readonly string[];
};

export const PROVIDERS: readonly ProviderSpec[] = [
  {
    id: "groq",
    label: "Groq",
    baseUrl: "https://api.groq.com/openai/v1",
    keyEnv: "GROQ_API_KEY",
    keysEnv: "GROQ_API_KEYS",
    vision: ["meta-llama/llama-4-scout-17b-16e-instruct"],
    text: ["llama-3.3-70b-versatile"],
  },
  {
    id: "gemini",
    label: "Gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    keyEnv: "GEMINI_API_KEY",
    keysEnv: "GEMINI_API_KEYS",
    keyAliases: ["GOOGLE_API_KEY"],
    vision: ["gemini-2.5-flash"],
    text: ["gemini-2.5-flash"],
  },
  {
    id: "huggingface",
    label: "HuggingFace",
    baseUrl: "https://router.huggingface.co/v1",
    keyEnv: "HUGGINGFACE_API_KEY",
    keysEnv: "HUGGINGFACE_API_KEYS",
    keyAliases: ["HF_TOKEN"],
    vision: ["Qwen/Qwen2.5-VL-7B-Instruct"],
    text: ["meta-llama/Llama-3.3-70B-Instruct"],
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    keyEnv: "OPENROUTER_API_KEY",
    keysEnv: "OPENROUTER_API_KEYS",
    vision: [...VISION_MODELS],
    text: [...TEXT_MODELS],
  },
];

export type EnvLike = Record<string, string | undefined>;

function envModels(env: EnvLike, providerId: ProviderId, kind: "vision" | "text", fallback: readonly string[]): string[] {
  const raw = env[`${providerId.toUpperCase()}_${kind.toUpperCase()}_MODELS`];
  if (raw && raw.trim()) {
    const parsed = raw
      .split(",")
      .map((m) => m.trim())
      .filter(Boolean);
    if (parsed.length) return parsed;
  }
  return [...fallback];
}

/** Collects every key configured for a provider, in rotation order, without duplicates. */
export function readProviderKeys(env: EnvLike, spec: ProviderSpec): string[] {
  const keys: string[] = [];
  const push = (value: string | undefined) => {
    if (!value) return;
    for (const part of value.split(/[,\s]+/)) {
      const key = part.trim();
      if (key) keys.push(key);
    }
  };

  push(env[spec.keysEnv]);
  push(env[spec.keyEnv]);
  for (const alias of spec.keyAliases ?? []) push(env[alias]);
  // Numbered extras: GROQ_API_KEY_2, GROQ_API_KEY_3, ...
  for (let i = 2; i <= 8; i++) push(env[`${spec.keyEnv}_${i}`]);

  return [...new Set(keys)];
}

export function modelsFor(env: EnvLike, spec: ProviderSpec, kind: "vision" | "text"): string[] {
  return envModels(env, spec.id, kind, kind === "vision" ? spec.vision : spec.text);
}

export type RotationCandidate = {
  provider: ProviderId;
  label: string;
  baseUrl: string;
  model: string;
  key: string;
  keyIndex: number;
};

/**
 * Builds the failover order: provider by provider, key by key, model by model.
 *
 * Rotating keys *within* a provider before moving on is what actually defeats per-key
 * rate limits; the next provider is the second line of defence.
 */
export function planCandidates(env: EnvLike, hasImages: boolean): RotationCandidate[] {
  const kind = hasImages ? "vision" : "text";
  const out: RotationCandidate[] = [];

  for (const spec of PROVIDERS) {
    const keys = readProviderKeys(env, spec);
    if (!keys.length) continue;
    const models = modelsFor(env, spec, kind);
    if (!models.length) continue;

    for (let keyIndex = 0; keyIndex < keys.length; keyIndex++) {
      for (const model of models) {
        out.push({
          provider: spec.id,
          label: spec.label,
          baseUrl: spec.baseUrl,
          model,
          key: keys[keyIndex]!,
          keyIndex,
        });
      }
    }
  }

  return out;
}

export function configuredProviders(env: EnvLike): { id: ProviderId; label: string; keys: number }[] {
  return PROVIDERS.map((spec) => ({
    id: spec.id,
    label: spec.label,
    keys: readProviderKeys(env, spec).length,
  })).filter((p) => p.keys > 0);
}
