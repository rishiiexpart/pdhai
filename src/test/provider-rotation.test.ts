import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  AllProvidersFailedError,
  NoProvidersConfiguredError,
  callWithRotation,
  resetRotationState,
} from "@/lib/ai/provider-rotation";
import { configuredProviders, planCandidates, readProviderKeys, PROVIDERS } from "@/lib/ai/providers";

const groq = PROVIDERS.find((p) => p.id === "groq")!;

const reply = (text: string) =>
  new Response(JSON.stringify({ choices: [{ message: { content: text } }] }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });

const fail = (status: number) => new Response(JSON.stringify({ error: `boom ${status}` }), { status });

const ask = (env: Record<string, string | undefined>, fetchImpl: typeof fetch) =>
  callWithRotation({
    messages: [{ role: "user", content: "hi" }],
    hasImages: false,
    env,
    fetchImpl,
  });

describe("readProviderKeys", () => {
  it("collects every key variable without duplicates", () => {
    const keys = readProviderKeys(
      {
        GROQ_API_KEY: "primary",
        GROQ_API_KEYS: "extra1, extra2",
        GROQ_API_KEY_2: "extra1",
        GROQ_API_KEY_3: "third",
      },
      groq,
    );
    expect(keys).toEqual(["extra1", "extra2", "primary", "third"]);
  });

  it("ignores unrelated providers", () => {
    expect(readProviderKeys({ GEMINI_API_KEY: "g" }, groq)).toEqual([]);
  });
});

describe("planCandidates", () => {
  it("rotates keys inside a provider before moving to the next one", () => {
    const plan = planCandidates(
      { GROQ_API_KEY: "k1", GROQ_API_KEY_2: "k2", GEMINI_API_KEY: "g1" },
      false,
    );
    expect(plan.slice(0, 2).map((c) => [c.provider, c.keyIndex])).toEqual([
      ["groq", 0],
      ["groq", 1],
    ]);
    expect(plan.at(-1)?.provider).toBe("gemini");
  });

  it("uses vision models for image work and text models otherwise", () => {
    const env = { GROQ_API_KEY: "k1" };
    expect(planCandidates(env, true)[0]?.model).toBe(groq.vision[0]);
    expect(planCandidates(env, false)[0]?.model).toBe(groq.text[0]);
  });

  it("keeps OpenAI excluded when key exists but paid opt-ins are absent", () => {
    const env = { OPENAI_API_KEY: "secret", OPENAI_TEXT_MODELS: "owner-model" };
    expect(planCandidates(env, false)).toEqual([]);
    expect(configuredProviders(env).some((item) => item.id === "openai")).toBe(false);
  });

  it("requires both paid opt-ins and an owner-selected model before planning OpenAI", () => {
    const partial = { OPENAI_API_KEY: "secret", OPENAI_ENABLED: "true", OPENAI_TEXT_MODELS: "owner-model" };
    expect(planCandidates(partial, false)).toEqual([]);
    const enabled = { ...partial, ALLOW_PAID_API: "true" };
    expect(planCandidates(enabled, false).map((item) => item.provider)).toEqual(["openai"]);
    expect(planCandidates(enabled, false)[0]?.baseUrl).toBe("https://api.openai.com/v1");
    expect(configuredProviders(enabled).some((item) => item.id === "openai")).toBe(true);
    const freeFirst = planCandidates({
      ...enabled,
      GROQ_API_KEY: "free-key",
      GROQ_TEXT_MODELS: "free-model",
      OPENROUTER_API_KEY: "router-key",
      OPENROUTER_TEXT_MODELS: "router-free-model",
    }, false);
    expect(freeFirst.at(-1)?.provider).toBe("openai");
  });

  it("does not choose an OpenAI model automatically, even with both opt-ins", () => {
    expect(planCandidates({ OPENAI_API_KEY: "secret", OPENAI_ENABLED: "true", ALLOW_PAID_API: "true" }, false)).toEqual([]);
  });

  it("honours model overrides from the environment", () => {
    const plan = planCandidates({ GROQ_API_KEY: "k1", GROQ_TEXT_MODELS: "a, b" }, false);
    expect(plan.map((c) => c.model)).toEqual(["a", "b"]);
  });
});

describe("callWithRotation", () => {
  beforeEach(() => {
    resetRotationState();
  });

  it("fails over to the next key when the first is rate limited", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(fail(429))
      .mockResolvedValueOnce(reply("rotated ok"));

    const result = await ask({ GROQ_API_KEY: "k1", GROQ_API_KEY_2: "k2" }, fetchImpl);

    expect(result.text).toBe("rotated ok");
    expect(result.keyIndex).toBe(1);
    expect(result.attempts).toHaveLength(1);
    expect(result.attempts[0]?.status).toBe(429);
  });

  it("skips a retired model and keeps the same key", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(fail(404)).mockResolvedValueOnce(reply("model two"));

    const result = await ask({ GROQ_API_KEY: "k1", GROQ_TEXT_MODELS: "gone-model, live-model" }, fetchImpl);

    expect(result.model).toBe("live-model");
    expect(result.keyIndex).toBe(0);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("retires a key after an auth failure instead of retrying it", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(fail(401));
    const env = { GROQ_API_KEY: "bad" };

    await expect(ask(env, fetchImpl)).rejects.toBeInstanceOf(AllProvidersFailedError);
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    // Second call must not touch the retired key again.
    await expect(ask(env, fetchImpl)).rejects.toBeInstanceOf(AllProvidersFailedError);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("routes to OpenAI only after both explicit paid opt-ins and model configuration", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(reply("OpenAI test reply"));
    const result = await ask({ OPENAI_API_KEY: "test-key", OPENAI_ENABLED: "true", ALLOW_PAID_API: "true", OPENAI_TEXT_MODELS: "owner-selected-model" }, fetchImpl);
    expect(result.provider).toBe("openai");
    expect(result.text).toBe("OpenAI test reply");
    expect(String(fetchImpl.mock.calls[0]?.[0])).toBe("https://api.openai.com/v1/chat/completions");
  });

  it("tries the next candidate when a provider returns an empty reply", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(reply("   "))
      .mockResolvedValueOnce(reply("second model answered"));

    const result = await ask({ GROQ_API_KEY: "k1", GROQ_TEXT_MODELS: "m1, m2" }, fetchImpl);
    expect(result.text).toBe("second model answered");
    expect(result.model).toBe("m2");
  });

  it("throws a clear error when nothing is configured", async () => {
    await expect(ask({}, vi.fn<typeof fetch>())).rejects.toBeInstanceOf(NoProvidersConfiguredError);
  });

  it("reports every attempt when all providers fail", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(fail(429));
    const error = await ask({ GROQ_API_KEY: "k1" }, fetchImpl).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(AllProvidersFailedError);
    expect((error as AllProvidersFailedError).attempts.length).toBeGreaterThan(0);
    expect((error as Error).message).toMatch(/rate limited/i);
  });
});
