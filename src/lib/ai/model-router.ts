import type { ModelMessage } from "ai";
import { OPENROUTER_BASE_URL, openRouterError } from "./openrouter-config";
import { recordAttempt } from "./failover-log";
import { PROVIDERS, readProviderKeys, type EnvLike } from "./providers";
import { streamWithGemini } from "./providers/gemini.server";
import { streamWithOpenRouter } from "./providers/openrouter.server";
import type { ModelCaller, ProviderOutcome, RouterProviderId, StreamResult } from "./providers/provider-types";

/**
 * Ordered free-model router.
 *
 * Every task tries EVERY eligible free model below, in the order given, until one returns
 * a valid answer. Nothing is truncated to the "first few" and nothing is raced unless
 * RACE_MODE explicitly asks for it.
 *
 * This list is the authority for the four router tasks. `openrouter-config.ts` keeps its
 * older `TASK_MODELS` chains for the legacy queue/worker path; those are no longer used by
 * the HTTP routes.
 */

export const ROUTER_TASKS = ["dpp_extract", "dpp_solve", "mimi_chat", "dpp_analysis"] as const;
export type RouterTask = (typeof ROUTER_TASKS)[number];

/** `provider:model-id`. Gemini ids are bare; OpenRouter ids keep their `vendor/name` slug. */
export const MODEL_ORDER: Record<RouterTask, readonly string[]> = {
  dpp_extract: [
    "gemini:gemini-3.8-flash",
    "gemini:gemini-3.6-flash",
    "openrouter:nvidia/nemotron-3.5-super-vl:free",
    "openrouter:google/gemma-4-31b-it:free",
    "openrouter:google/gemma-4-26b-a4b-it:free",
    "openrouter:nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
    "gemini:gemini-3.5-flash-lite",
    "gemini:gemini-3.1-flash-lite",
    "gemini:gemini-3-flash-preview",
    "openrouter:openrouter/free",
  ],
  dpp_solve: [
    "gemini:gemini-3.8-flash",
    "openrouter:nvidia/nemotron-3-ultra-550b-a55b:free",
    "openrouter:baidu/ernie-5.5-flash-preview:free",
    "gemini:gemini-3.6-flash",
    "openrouter:poolside/laguna-xs-2.1:free",
    "openrouter:recursive/flint-v1.0:free",
    "openrouter:particle-ai/particle-1:free",
    "openrouter:google/gemma-4-31b-it:free",
    "openrouter:nvidia/nemotron-3.5-super-vl:free",
    "openrouter:google/gemma-4-26b-a4b-it:free",
    "openrouter:nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
    "gemini:gemini-3.5-flash-lite",
    "gemini:gemini-3.1-flash-lite",
    "openrouter:nvidia/nemotron-3.5-lightning:free",
    "openrouter:liquid/lfm-3-1.7b:free",
    "gemini:gemini-3-flash-preview",
    "openrouter:openrouter/free",
  ],
  mimi_chat: [
    "gemini:gemini-3.5-flash-lite",
    "openrouter:nvidia/nemotron-3.5-lightning:free",
    "gemini:gemini-3.1-flash-lite",
    "openrouter:google/gemma-4-26b-a4b-it:free",
    "openrouter:nvidia/nemotron-3.5-super-vl:free",
    "openrouter:google/gemma-4-31b-it:free",
    "openrouter:nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
    "openrouter:liquid/lfm-3-1.7b:free",
    "gemini:gemini-3.6-flash",
    "gemini:gemini-3.8-flash",
    "openrouter:nvidia/nemotron-3-ultra-550b-a55b:free",
    "openrouter:baidu/ernie-5.5-flash-preview:free",
    "openrouter:recursive/flint-v1.0:free",
    "openrouter:particle-ai/particle-1:free",
    "openrouter:poolside/laguna-xs-2.1:free",
    "gemini:gemini-3-flash-preview",
    "openrouter:openrouter/free",
  ],
  dpp_analysis: [
    "gemini:gemini-3.1-flash-lite",
    "gemini:gemini-3.5-flash-lite",
    "openrouter:nvidia/nemotron-3.5-lightning:free",
    "openrouter:liquid/lfm-3-1.7b:free",
    "openrouter:google/gemma-4-26b-a4b-it:free",
    "openrouter:recursive/flint-v1.0:free",
    "openrouter:particle-ai/particle-1:free",
    "openrouter:baidu/ernie-5.5-flash-preview:free",
    "openrouter:nvidia/nemotron-3-ultra-550b-a55b:free",
    "gemini:gemini-3.8-flash",
    "openrouter:google/gemma-4-31b-it:free",
    "openrouter:poolside/laguna-xs-2.1:free",
    "openrouter:openrouter/free",
  ],
};

/** Two attempts per model: one for a flaky provider, then move on to the next model. */
const ATTEMPTS_PER_MODEL = 2;
const KEY_COOLDOWN_MS = 60_000;
const SERVER_COOLDOWN_MS = 15_000;
const MODEL_COOLDOWN_MS = 30_000;
const CATALOG_TTL_MS = 3_600_000;
const CATALOG_URL = `${OPENROUTER_BASE_URL}/models`;
const NO_KEYS_MESSAGE =
  "No AI provider key is configured yet. Add GEMINI_API_KEY or OPENROUTER_API_KEY in Settings.";

/**
 * Never routed, even when OpenRouter lists them as free: scoring/eval endpoints, rerank and
 * embedding models, and the Gemini non-chat modalities and paid previews.
 */
const EXCLUDED_PATTERNS: readonly RegExp[] = [
  /decider/i,
  /span-01/i,
  /rerank/i,
  /embed/i,
  /gemini.*live/i,
  /(^|[/:-])tts([/:-]|$)/i,
  /transcribe/i,
  /(^|[/:-])image([/:-]|$)/i,
  /(^|[/:-])video([/:-]|$)/i,
  /argon/i,
  /gemini-3\.1-pro/i,
  /gemini-2\.5/i,
];

export type ParsedModelRef = { provider: RouterProviderId; id: string };

export function parseModelRef(ref: string): ParsedModelRef {
  const trimmed = ref.trim();
  const match = /^(gemini|openrouter):(.+)$/.exec(trimmed);
  if (match) return { provider: match[1] as RouterProviderId, id: match[2]!.trim() };
  return { provider: "openrouter", id: trimmed };
}

function refOf(parsed: ParsedModelRef): string {
  return `${parsed.provider}:${parsed.id}`;
}

// ---------------------------------------------------------------- free-model discovery

type CatalogModel = {
  id?: unknown;
  context_length?: unknown;
  pricing?: { prompt?: unknown; completion?: unknown };
  architecture?: { input_modalities?: unknown };
};

/** OpenRouter reports zero price as the string "0"; a missing price is not proof of free. */
export function isFreePricedModel(model: CatalogModel): boolean {
  const prompt = Number(model.pricing?.prompt);
  const completion = Number(model.pricing?.completion);
  return prompt === 0 && completion === 0;
}

export function isExcludedModel(id: string): boolean {
  return EXCLUDED_PATTERNS.some((pattern) => pattern.test(id));
}

function supportsImageInput(model: CatalogModel): boolean {
  const modalities = model.architecture?.input_modalities;
  return Array.isArray(modalities) && modalities.includes("image");
}

/**
 * Append discovered free models after the pinned list: free, not excluded, not already
 * present, and image-capable for dpp_extract, sorted by context length (largest first).
 */
export function appendDiscoveredModels(
  task: RouterTask,
  catalog: readonly CatalogModel[],
  list: readonly string[] = MODEL_ORDER[task],
): { models: string[]; skipped: string[] } {
  const known = new Set(list.map((entry) => parseModelRef(entry).id));
  const skipped: string[] = [];
  const candidates: { id: string; context: number }[] = [];

  for (const model of catalog) {
    const id = typeof model?.id === "string" ? model.id.trim() : "";
    if (!id || known.has(id)) continue;
    if (isExcludedModel(id)) {
      skipped.push(id);
      continue;
    }
    if (!isFreePricedModel(model)) {
      skipped.push(id);
      continue;
    }
    if (task === "dpp_extract" && !supportsImageInput(model)) {
      skipped.push(id);
      continue;
    }
    candidates.push({ id, context: Number(model.context_length) || 0 });
  }

  candidates.sort((a, b) => b.context - a.context);
  return { models: [...list, ...candidates.map((entry) => `openrouter:${entry.id}`)], skipped };
}

const discovered: Record<RouterTask, string[]> = {
  dpp_extract: [],
  dpp_solve: [],
  mimi_chat: [],
  dpp_analysis: [],
};
/** Ids OpenRouter reported as free, so the paid-model guard accepts them without ":free". */
const freeIds = new Set<string>();
let catalogLoadedAt = 0;
let catalogRefresh: Promise<void> | null = null;
let hourlyTimer: ReturnType<typeof setInterval> | null = null;

export async function refreshModelCatalog(
  options: { fetchImpl?: typeof fetch; now?: () => number } = {},
): Promise<void> {
  if (catalogRefresh) return catalogRefresh;
  const doFetch = options.fetchImpl ?? fetch;
  const now = options.now ?? Date.now;

  catalogRefresh = (async () => {
    try {
      const response = await doFetch(CATALOG_URL, {
        headers: { accept: "application/json" },
        signal: AbortSignal.timeout(15_000),
      });
      if (!response.ok) {
        console.info(`[model-router] model catalogue unavailable (HTTP ${response.status}); pinned lists stay in use.`);
        return;
      }
      const payload = (await response.json()) as { data?: unknown };
      const catalog = Array.isArray(payload?.data) ? (payload.data as CatalogModel[]) : [];

      for (const model of catalog) {
        const id = typeof model?.id === "string" ? model.id.trim() : "";
        if (id && isFreePricedModel(model)) freeIds.add(id);
      }

      for (const task of ROUTER_TASKS) {
        const { models, skipped } = appendDiscoveredModels(task, catalog);
        discovered[task] = models.slice(MODEL_ORDER[task].length);
        if (skipped.length) {
          // Model ids only. Keys are never part of this structure.
          console.info(`[model-router] ${task}: skipped ${skipped.length} discovered model(s): ${skipped.join(", ")}`);
        }
      }
      catalogLoadedAt = now();
    } catch {
      console.info("[model-router] model catalogue refresh failed; pinned lists stay in use.");
    } finally {
      catalogRefresh = null;
    }
  })();

  return catalogRefresh;
}

function ensureCatalog(now: number, fetchImpl?: typeof fetch) {
  if (now - catalogLoadedAt < CATALOG_TTL_MS) return;
  void refreshModelCatalog(fetchImpl ? { fetchImpl } : {});
}

/** Startup (first request) plus a one-hour timer, as required. */
function ensureHourlyRefresh(fetchImpl?: typeof fetch) {
  if (hourlyTimer) return;
  hourlyTimer = setInterval(() => {
    void refreshModelCatalog(fetchImpl ? { fetchImpl } : {});
  }, CATALOG_TTL_MS);
  (hourlyTimer as unknown as { unref?: () => void }).unref?.();
}

/** Pinned list first, then discovered free models sorted by context length. */
export function modelPlanFor(task: RouterTask, now: number = Date.now(), fetchImpl?: typeof fetch): string[] {
  ensureHourlyRefresh(fetchImpl);
  ensureCatalog(now, fetchImpl);
  return [...MODEL_ORDER[task], ...discovered[task]];
}

// ------------------------------------------------------------- race mode / cooldowns

export type RaceMode = "sequential" | "parallel_all";

/** RACE_MODE defaults to sequential; anything else is treated as sequential. */
export function raceMode(env: EnvLike): RaceMode {
  return (env["RACE_MODE"] ?? "").trim().toLowerCase() === "parallel_all" ? "parallel_all" : "sequential";
}

const cooldowns = new Map<string, number>();
const retiredKeys = new Set<string>();

export function resetRouterState(): void {
  cooldowns.clear();
  retiredKeys.clear();
  freeIds.clear();
  catalogLoadedAt = 0;
  catalogRefresh = null;
  for (const task of ROUTER_TASKS) discovered[task] = [];
}

function cooled(key: string, now: number): boolean {
  return (cooldowns.get(key) ?? 0) > now;
}

function cool(key: string, now: number, ms: number) {
  cooldowns.set(key, now + ms);
}

// ------------------------------------------------------------------------ model tag

/** Which model actually answered, for the optional `meta.model` field. */
const modelByResult = new WeakMap<object, string>();

export function modelOf(call: unknown): string {
  if (!call || typeof call !== "object") return "";
  return modelByResult.get(call as object) ?? "";
}

// ------------------------------------------------------------------------ the router

export type RouterOptions = {
  task?: RouterTask;
  /** Explicit override; prefixed or bare (bare means OpenRouter). */
  models?: readonly string[];
  /**
   * Provider priority, e.g. `["openrouter", "gemini"]`: every key of the first provider
   * is tried before the second provider is touched, and inside a provider each key is
   * tried in order (Gemini #1 -> #2 -> #3). Omit for the plain MODEL_ORDER walk.
   */
  providerOrder?: readonly RouterProviderId[];
  maxOutputTokens?: number;
  timeoutMs?: number;
  /** Rejects a reply that parsed but is unusable, so the next model is tried. */
  validate?: (text: string) => boolean;
  env?: EnvLike;
  fetchImpl?: typeof fetch;
  now?: () => number;
  caller?: ModelCaller;
};

function envOf(): EnvLike {
  return (typeof process === "undefined" ? {} : process.env) as EnvLike;
}

function keysFor(provider: RouterProviderId, env: EnvLike): string[] {
  const spec = PROVIDERS.find((entry) => entry.id === provider);
  return spec ? readProviderKeys(env, spec) : [];
}

const defaultCaller: ModelCaller = (request) =>
  request.provider === "gemini" ? streamWithGemini(request) : streamWithOpenRouter(request);

async function hasVisibleText(result: StreamResult): Promise<boolean> {
  const reader = result.textStream.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return false;
      if (typeof value === "string" && value.trim()) return true;
    }
  } catch {
    return false;
  } finally {
    // Only this tee branch is released; the response created later still receives the text.
    void reader.cancel().catch(() => {});
  }
}

/** Accept a reply: full text for validated (JSON) tasks, first token for streaming ones. */
async function acceptReply(result: StreamResult, validate?: (text: string) => boolean): Promise<boolean> {
  if (!validate) return hasVisibleText(result);
  try {
    const text = await result.text;
    return Boolean(text.trim()) && validate(text);
  } catch {
    return false;
  }
}

async function safeCall(caller: ModelCaller, input: Parameters<ModelCaller>[0]): Promise<ProviderOutcome> {
  try {
    return await caller(input);
  } catch {
    return { ok: false, status: 503, message: "The free model provider could not be reached." };
  }
}

export async function routeModelCall(
  request: Request,
  messages: ModelMessage[],
  system: string,
  options: RouterOptions = {},
): Promise<StreamResult | Response> {
  const env = options.env ?? envOf();
  const now = options.now ?? Date.now;
  const task: RouterTask = options.task ?? "mimi_chat";
  const caller = options.caller ?? defaultCaller;
  const maxOutputTokens = options.maxOutputTokens ?? 4000;
  const timeoutMs = options.timeoutMs ?? 90_000;
  const { validate } = options;

  const keysByProvider: Record<RouterProviderId, string[]> = {
    gemini: keysFor("gemini", env),
    openrouter: keysFor("openrouter", env),
  };
  if (!keysByProvider.gemini.length && !keysByProvider.openrouter.length) {
    return new Response(NO_KEYS_MESSAGE, { status: 503 });
  }

  const plan = options.models?.length ? options.models : modelPlanFor(task, now(), options.fetchImpl);
  const candidates = plan
    .map(parseModelRef)
    .filter((parsed) => {
      // Paid-model guard: OpenRouter calls must be provably free; Gemini free tier is per key.
      if (parsed.provider === "gemini") return true;
      const free = parsed.id === "openrouter/free" || parsed.id.endsWith(":free") || freeIds.has(parsed.id);
      if (!free) console.info(`[model-router] ${task}: not provably free, skipped: ${parsed.id}`);
      return free;
    })
    .filter((parsed) => keysByProvider[parsed.provider].length > 0);

  if (!candidates.length) {
    return new Response(openRouterError(429), { status: 503 });
  }

  if (raceMode(env) === "parallel_all") {
    // WARNING: parallel_all spends quota from EVERY eligible model at once, because all of
    // them are called simultaneously. It exists for latency emergencies, not as a default.
    return raceEveryModel(candidates, keysByProvider, request, messages, system, {
      maxOutputTokens,
      timeoutMs,
      validate,
      caller,
      now,
    });
  }

  let lastMessage = "";

  type StepOutcome =
    | { kind: "skip" }
    | { kind: "retry" }
    | { kind: "next" }
    | { kind: "done"; result: StreamResult };

  /** One provider/model/key attempt, with the shared cooldown and retirement rules. */
  const attemptOnce = async (candidate: ParsedModelRef, keyIndex: number): Promise<StepOutcome> => {
    const modelKey = refOf(candidate);
    const keyId = `${candidate.provider}:${keyIndex}`;
    if (retiredKeys.has(keyId) || cooled(keyId, now())) return { kind: "skip" };

    const outcome = await safeCall(caller, {
      provider: candidate.provider,
      model: candidate.id,
      apiKey: keysByProvider[candidate.provider][keyIndex]!,
      keyIndex,
      messages,
      system,
      maxOutputTokens,
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(timeoutMs)]),
    });

    if (!outcome.ok) {
      lastMessage = outcome.message;
      // Owner panel only: provider, key slot, status. The key itself is never recorded.
      recordAttempt({ task, provider: candidate.provider, keyIndex, model: candidate.id, status: outcome.status, ok: false });
      if (outcome.status === 429 || outcome.status === 402) {
        cool(keyId, now(), KEY_COOLDOWN_MS);
        return { kind: "retry" }; // same model, next key
      }
      if (outcome.status === 401 || outcome.status === 403) {
        retiredKeys.add(keyId);
        return { kind: "retry" }; // rejected key never blocks the chain
      }
      if (outcome.status === 404 || outcome.status === 400 || outcome.status === 422) {
        cool(modelKey, now(), MODEL_COOLDOWN_MS);
        return { kind: "next" };
      }
      cool(keyId, now(), SERVER_COOLDOWN_MS);
      return { kind: "retry" };
    }

    if (await acceptReply(outcome.result, validate)) {
      recordAttempt({ task, provider: candidate.provider, keyIndex, model: candidate.id, status: outcome.status, ok: true });
      modelByResult.set(outcome.result, modelKey);
      return { kind: "done", result: outcome.result };
    }
    // Empty or unusable reply: cool this model and try the next one.
    cool(modelKey, now(), MODEL_COOLDOWN_MS);
    lastMessage = "The free model returned an unusable reply.";
    return { kind: "next" };
  };

  // Explicit provider priority: key-major inside a provider, so an exhausted Gemini key
  // hands over to the next key before the next Gemini model is tried.
  if (options.providerOrder?.length) {
    for (const provider of options.providerOrder) {
      const models = candidates.filter((candidate) => candidate.provider === provider);
      const keys = keysByProvider[provider];
      for (let keyIndex = 0; keyIndex < keys.length; keyIndex++) {
        for (const model of models) {
          if (cooled(refOf(model), now())) continue;
          const outcome = await attemptOnce(model, keyIndex);
          if (outcome.kind === "done") return outcome.result;
        }
      }
    }
    return new Response(lastMessage || openRouterError(429), { status: 503 });
  }

  for (const candidate of candidates) {
    const modelKey = refOf(candidate);
    if (cooled(modelKey, now())) continue;
    const keys = keysByProvider[candidate.provider];

    let moveOn = false;
    for (let attempt = 0; attempt < ATTEMPTS_PER_MODEL && !moveOn; attempt++) {
      for (let keyIndex = 0; keyIndex < keys.length; keyIndex++) {
        const outcome = await attemptOnce(candidate, keyIndex);
        if (outcome.kind === "done") return outcome.result;
        if (outcome.kind === "next") {
          moveOn = true;
          break;
        }
      }
    }
  }

  return new Response(lastMessage || openRouterError(429), { status: 503 });
}

async function raceEveryModel(
  candidates: ParsedModelRef[],
  keysByProvider: Record<RouterProviderId, string[]>,
  request: Request,
  messages: ModelMessage[],
  system: string,
  config: {
    maxOutputTokens: number;
    timeoutMs: number;
    validate?: ((text: string) => boolean) | undefined;
    caller: ModelCaller;
    now: () => number;
  },
): Promise<StreamResult | Response> {
  const controller = new AbortController();
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(config.timeoutMs), controller.signal]);
  const state: { winner: StreamResult | null; message: string } = { winner: null, message: "" };

  const attempts = candidates.map(async (candidate): Promise<StreamResult | null> => {
    if (cooled(refOf(candidate), config.now())) return null;
    const outcome = await safeCall(config.caller, {
      provider: candidate.provider,
      model: candidate.id,
      apiKey: keysByProvider[candidate.provider][0]!,
      keyIndex: 0,
      messages,
      system,
      maxOutputTokens: config.maxOutputTokens,
      signal,
    });
    if (!outcome.ok) {
      state.message = outcome.message;
      return null;
    }
    if (!(await acceptReply(outcome.result, config.validate))) return null;
    modelByResult.set(outcome.result, refOf(candidate));
    return outcome.result;
  });

  await new Promise<void>((resolve) => {
    let pending = attempts.length;
    if (!pending) {
      resolve();
      return;
    }
    for (const attempt of attempts) {
      void attempt
        .then((result) => {
          if (result && !state.winner) {
            state.winner = result;
            controller.abort(); // first valid answer wins; abort the rest
            resolve();
            return;
          }
          pending -= 1;
          if (pending === 0) resolve();
        })
        .catch(() => {
          pending -= 1;
          if (pending === 0) resolve();
        });
    }
  });

  if (state.winner) return state.winner;
  return new Response(state.message || openRouterError(429), { status: 503 });
}
