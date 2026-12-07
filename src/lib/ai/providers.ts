import { TEXT_MODELS, VISION_MODELS } from "./openrouter-config";

/**
 * Free-tier provider catalogue for the background queue.
 *
 * Every entry speaks the OpenAI chat-completions shape, so one fetch implementation with
 * key rotation covers all of them and no extra SDK is needed. Model slugs on free tiers
 * change often, so each list can be overridden with `<ID>_VISION_MODELS` /
 * `<ID>_TEXT_MODELS` (comma separated) without touching code.
 */

export type ProviderId = "groq" | "gemini" | "huggingface" | "openrouter" | "openai";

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
  /** Extra numbered variables, matched case- and separator-insensitively. */
  numberedAliases?: string[];
  vision: readonly string[];
  text: readonly string[];
  requiresExplicitPaidOptIn?: boolean;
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
    // Gemini's free tier is metered per key, so several keys are normal. Both the
    // `API_KEY1_GEMINI` style and the older `Apikey1` style resolve here: matching is
    // case- and separator-insensitive, and duplicate values collapse to one slot.
    numberedAliases: ["API_KEY1_GEMINI", "API_KEY2_GEMINI", "API_KEY3_GEMINI", "APIKEY1", "APIKEY2", "APIKEY3"],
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
    keyAliases: ["OPENROUTER_KEY"],
    numberedAliases: ["OPENROUTER_API_KEY1", "OPENROUTER_API_KEY2", "OPENROUTER_API_KEY3", "OPENROUTER_API_KEY_1", "OPENROUTER_API_KEY_2", "OPENROUTER_API_KEY_3"],
    vision: [...VISION_MODELS],
    text: [...TEXT_MODELS],
  },
  {
    id: "openai",
    label: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    keyEnv: "OPENAI_API_KEY",
    keysEnv: "OPENAI_API_KEYS",
    // No model is selected automatically; this paid provider is dormant by default.
    vision: [],
    text: [],
    requiresExplicitPaidOptIn: true,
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

/** `API_KEY1_GEMINI`, `Apikey1gemini` and `api-key-1-gemini` are the same variable. */
export function normalizeEnvName(name: string): string {
  return name.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/**
 * Exact name first, then a case/separator-insensitive scan of the environment.
 * The scan is what makes a hand-typed `Apikey1gemini` work without a redeploy.
 */
export function readEnvValue(env: EnvLike, name: string): string | undefined {
  const direct = env[name];
  if (direct && direct.trim()) return direct.trim();
  const wanted = normalizeEnvName(name);
  for (const [key, value] of Object.entries(env)) {
    if (!value || !value.trim()) continue;
    if (normalizeEnvName(key) === wanted) return value.trim();
  }
  return undefined;
}

export type KeySlot = {
  /** Position in this provider's rotation order (0 = tried first). */
  index: number;
  key: string;
  /** Variable that supplied the key, e.g. `API_KEY1_GEMINI`. */
  envName: string;
};

/**
 * Ordered, de-duplicated keys for a provider, keeping the variable each one came from
 * so the owner panel can name the slot without ever printing the key.
 */
export function providerKeySlots(env: EnvLike, spec: ProviderSpec): KeySlot[] {
  const names: string[] = [];
  const addName = (name?: string) => {
    if (name && !names.includes(name)) names.push(name);
  };

  addName(spec.keysEnv);
  addName(spec.keyEnv);
  for (const alias of spec.keyAliases ?? []) addName(alias);
  for (const alias of spec.numberedAliases ?? []) addName(alias);
  // Accept numbered keys in both suffix styles, starting at 1.
  for (let i = 1; i <= 8; i++) {
    addName(`${spec.keyEnv}_${i}`);
    addName(`${spec.keyEnv}${i}`);
  }

  const slots: KeySlot[] = [];
  const seen = new Set<string>();
  for (const name of names) {
    const raw = readEnvValue(env, name);
    if (!raw) continue;
    for (const part of raw.split(/[,\s]+/)) {
      const key = part.trim();
      if (!key || seen.has(key)) continue; // one key never occupies two slots
      seen.add(key);
      slots.push({ index: slots.length, key, envName: name });
    }
  }
  return slots;
}

/** Collects every key configured for a provider, in rotation order, without duplicates. */
export function readProviderKeys(env: EnvLike, spec: ProviderSpec): string[] {
  return providerKeySlots(env, spec).map((slot) => slot.key);
}

/** Paid providers are excluded unless both owner opt-ins are explicitly true. */
export function providerEnabled(env: EnvLike, spec: ProviderSpec): boolean {
  if (!spec.requiresExplicitPaidOptIn) return true;
  return readEnvValue(env, "OPENAI_ENABLED")?.toLowerCase() === "true" &&
    readEnvValue(env, "ALLOW_PAID_API")?.toLowerCase() === "true";
}

export function providerSpec(id: ProviderId): ProviderSpec | undefined {
  return PROVIDERS.find((spec) => spec.id === id);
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
    if (!providerEnabled(env, spec)) continue;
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
  return PROVIDERS.filter((spec) => providerEnabled(env, spec)).map((spec) => ({
    id: spec.id,
    label: spec.label,
    keys: readProviderKeys(env, spec).length,
  })).filter((p) => p.keys > 0);
}
