import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  appendDiscoveredModels,
  isExcludedModel,
  isFreePricedModel,
  MODEL_ORDER,
  modelOf,
  modelPlanFor,
  parseModelRef,
  raceMode,
  refreshModelCatalog,
  resetRouterState,
  routeModelCall,
  ROUTER_TASKS,
} from "@/lib/ai/model-router";
import type { ModelCaller, ProviderOutcome, StreamResult } from "@/lib/ai/providers/provider-types";

/** Minimal streamText stand-in: `textStream` for the peek path, `text` for the JSON path. */
function fakeResult(text: string): StreamResult {
  const stream = new ReadableStream<string>({
    start(controller) {
      controller.enqueue(text);
      controller.close();
    },
  });
  return { text: Promise.resolve(text), textStream: stream } as unknown as StreamResult;
}

const ok = (text: string): ProviderOutcome => ({ ok: true, status: 200, result: fakeResult(text) });
const fail = (status: number, message = `HTTP ${status}`): ProviderOutcome => ({ ok: false, status, message });

/** `now: () => 0` keeps the hourly catalogue refresh from firing a real network call. */
const OPTIONS = { now: () => 0 } as const;
const ENV = { GEMINI_API_KEY: "g1,g2", OPENROUTER_API_KEY: "o1" };

const request = () => new Request("http://localhost/api/dpp", { method: "POST" });

beforeEach(() => {
  resetRouterState();
  vi.restoreAllMocks();
});

describe("model order", () => {
  it("keeps every eligible model for each task, in the exact given order", () => {
    expect(MODEL_ORDER.dpp_extract).toEqual([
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
    ]);
    expect(MODEL_ORDER.dpp_solve).toHaveLength(17);
    expect(MODEL_ORDER.mimi_chat).toHaveLength(17);
    expect(MODEL_ORDER.dpp_analysis).toHaveLength(13);
    expect(MODEL_ORDER.dpp_analysis[0]).toBe("gemini:gemini-3.1-flash-lite");
    expect(MODEL_ORDER.mimi_chat[0]).toBe("gemini:gemini-3.5-flash-lite");
    // The universal free router is always the last resort.
    for (const task of ROUTER_TASKS) {
      expect(MODEL_ORDER[task].at(-1)).toBe("openrouter:openrouter/free");
    }
  });

  it("never lists a model twice within one task", () => {
    for (const task of ROUTER_TASKS) {
      expect(new Set(MODEL_ORDER[task]).size).toBe(MODEL_ORDER[task].length);
    }
  });

  it("excludes the non-chat endpoints by name", () => {
    for (const id of [
      "openrouter/decider-v1.3",
      "decider-flash-v1.3",
      "span-01-lite",
      "cohere/rerank-4",
      "text-embed-3-large",
      "gemini-live-2.5-flash",
      "gemini-tts-2",
      "gemini-transcribe-2",
      "gemini-image-3",
      "gemini-video-3",
      "gemini-4-argon",
      "gemini-3.1-pro-preview",
      "gemini-2.5-flash",
    ]) {
      expect(isExcludedModel(id), id).toBe(true);
    }
    expect(isExcludedModel("google/gemma-4-31b-it:free")).toBe(false);
    expect(isExcludedModel("nvidia/nemotron-3.5-super-vl:free")).toBe(false);
  });

  it("parses provider prefixes and defaults bare ids to OpenRouter", () => {
    expect(parseModelRef("gemini:gemini-3.8-flash")).toEqual({ provider: "gemini", id: "gemini-3.8-flash" });
    expect(parseModelRef("openrouter:nvidia/x:free")).toEqual({ provider: "openrouter", id: "nvidia/x:free" });
    expect(parseModelRef("vendor/model:free")).toEqual({ provider: "openrouter", id: "vendor/model:free" });
  });
});

describe("free-model discovery", () => {
  const catalog = [
    {
      id: "free/big:free",
      pricing: { prompt: "0", completion: "0" },
      context_length: 200_000,
      architecture: { input_modalities: ["text", "image"] },
    },
    {
      id: "free/small:free",
      pricing: { prompt: "0", completion: "0" },
      context_length: 8_000,
      architecture: { input_modalities: ["text"] },
    },
    { id: "paid/model", pricing: { prompt: "0.000001", completion: "0.000002" }, context_length: 999_999 },
    { id: "openrouter/decider-v1.3", pricing: { prompt: "0", completion: "0" }, context_length: 100_000 },
  ];

  it("treats only a zero prompt AND completion price as free", () => {
    expect(isFreePricedModel({ pricing: { prompt: "0", completion: "0" } })).toBe(true);
    expect(isFreePricedModel({ pricing: { prompt: "0", completion: "0.1" } })).toBe(false);
    // A missing price is not proof of free.
    expect(isFreePricedModel({})).toBe(false);
  });

  it("appends only image-capable free models to dpp_extract, sorted by context length", () => {
    const { models, skipped } = appendDiscoveredModels("dpp_extract", catalog);
    expect(models.slice(MODEL_ORDER.dpp_extract.length)).toEqual(["openrouter:free/big:free"]);
    expect(skipped).toContain("free/small:free"); // text-only
    expect(skipped).toContain("paid/model");
    expect(skipped).toContain("openrouter/decider-v1.3");
  });

  it("appends text free models to chat tasks, largest context first, after the pinned list", () => {
    const { models } = appendDiscoveredModels("mimi_chat", catalog);
    const added = models.slice(MODEL_ORDER.mimi_chat.length);
    expect(added).toEqual(["openrouter:free/big:free", "openrouter:free/small:free"]);
    expect(models.slice(0, MODEL_ORDER.mimi_chat.length)).toEqual([...MODEL_ORDER.mimi_chat]);
  });

  it("never duplicates a model already in the pinned list", () => {
    const { models } = appendDiscoveredModels("mimi_chat", [
      {
        id: "nvidia/nemotron-3.5-lightning:free",
        pricing: { prompt: "0", completion: "0" },
        context_length: 1,
        architecture: { input_modalities: ["text"] },
      },
    ]);
    expect(models).toEqual([...MODEL_ORDER.mimi_chat]);
  });

  it("loads the live catalogue once and serves it from the pinned list afterwards", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ data: catalog }), { status: 200 }));
    await refreshModelCatalog({ fetchImpl: fetchImpl as unknown as typeof fetch, now: () => 0 });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(modelPlanFor("mimi_chat", 0)).toContain("openrouter:free/big:free");
  });

  it("keeps the pinned lists when the catalogue is unreachable", async () => {
    vi.spyOn(console, "info").mockImplementation(() => {});
    const fetchImpl = vi.fn(async () => new Response("nope", { status: 503 }));
    await refreshModelCatalog({ fetchImpl: fetchImpl as unknown as typeof fetch, now: () => 0 });
    expect(modelPlanFor("mimi_chat", 0)).toEqual([...MODEL_ORDER.mimi_chat]);
  });
});

describe("race mode", () => {
  it("defaults to sequential and only accepts parallel_all explicitly", () => {
    expect(raceMode({})).toBe("sequential");
    expect(raceMode({ RACE_MODE: "" })).toBe("sequential");
    expect(raceMode({ RACE_MODE: "nonsense" })).toBe("sequential");
    expect(raceMode({ RACE_MODE: "parallel_all" })).toBe("parallel_all");
    expect(raceMode({ RACE_MODE: " PARALLEL_ALL " })).toBe("parallel_all");
  });
});

describe("sequential routing", () => {
  it("tries every model in order and stops at the first valid answer", async () => {
    const tried: string[] = [];
    const caller: ModelCaller = async (input) => {
      tried.push(input.model);
      if (input.model === "gemini-3.8-flash") return fail(404);
      if (input.model === "nvidia/nemotron-3-ultra-550b-a55b:free") return fail(404);
      return ok("a valid answer");
    };

    const result = await routeModelCall(request(), [], "system", {
      ...OPTIONS,
      env: ENV,
      caller,
      models: MODEL_ORDER.dpp_solve,
    });

    expect(result).not.toBeInstanceOf(Response);
    expect(tried).toEqual([
      "gemini-3.8-flash",
      "nvidia/nemotron-3-ultra-550b-a55b:free",
      "baidu/ernie-5.5-flash-preview:free",
    ]);
    expect(modelOf(result)).toBe("openrouter:baidu/ernie-5.5-flash-preview:free");
  });

  it("does not stop after the first few models", async () => {
    const tried: string[] = [];
    const caller: ModelCaller = async (input) => {
      tried.push(input.model);
      return fail(404);
    };

    const result = await routeModelCall(request(), [], "system", {
      ...OPTIONS,
      env: ENV,
      caller,
      models: MODEL_ORDER.dpp_solve,
    });

    expect(result).toBeInstanceOf(Response);
    expect((result as Response).status).toBe(503);
    expect(tried).toEqual(MODEL_ORDER.dpp_solve.map((ref) => parseModelRef(ref).id));
  });

  it("rotates to the next key of the same provider when one is exhausted", async () => {
    const seen: number[] = [];
    const caller: ModelCaller = async (input) => {
      seen.push(input.keyIndex);
      return input.keyIndex === 0 ? fail(429) : ok("answer from the second key");
    };

    const result = await routeModelCall(request(), [], "system", {
      ...OPTIONS,
      env: ENV,
      caller,
      models: ["gemini:gemini-3.8-flash"],
    });

    expect(seen).toEqual([0, 1]);
    expect(result).not.toBeInstanceOf(Response);
    expect(modelOf(result)).toBe("gemini:gemini-3.8-flash");
  });

  it("retires a rejected key without breaking the chain", async () => {
    const seen: number[] = [];
    const caller: ModelCaller = async (input) => {
      seen.push(input.keyIndex);
      return input.keyIndex === 0 ? fail(401) : ok("answer");
    };

    await routeModelCall(request(), [], "system", { ...OPTIONS, env: ENV, caller, models: ["gemini:gemini-3.8-flash"] });
    seen.length = 0;

    const second = await routeModelCall(request(), [], "system", {
      ...OPTIONS,
      env: ENV,
      caller,
      models: ["gemini:gemini-3.8-flash"],
    });

    expect(seen).toEqual([1]); // the rejected key is never tried again
    expect(second).not.toBeInstanceOf(Response);
  });

  it("moves to the next model when the reply is unusable", async () => {
    const caller: ModelCaller = async (input) =>
      input.model === "gemini-3.8-flash" ? ok("not json at all") : ok('{"questions":[]}');

    const result = await routeModelCall(request(), [], "system", {
      ...OPTIONS,
      env: ENV,
      caller,
      models: ["gemini:gemini-3.8-flash", "gemini:gemini-3.6-flash"],
      validate: (text) => text.trim().startsWith("{"),
    });

    expect(result).not.toBeInstanceOf(Response);
    expect(modelOf(result)).toBe("gemini:gemini-3.6-flash");
  });

  it("never calls a model that is not provably free", async () => {
    vi.spyOn(console, "info").mockImplementation(() => {});
    const tried: string[] = [];
    const caller: ModelCaller = async (input) => {
      tried.push(input.model);
      return ok("answer");
    };

    await routeModelCall(request(), [], "system", {
      ...OPTIONS,
      env: ENV,
      caller,
      models: ["openrouter:some/paid-model", "openrouter:google/gemma-4-31b-it:free"],
    });

    expect(tried).toEqual(["google/gemma-4-31b-it:free"]);
  });

  it("returns a readable 503 instead of throwing when no key is configured", async () => {
    const caller: ModelCaller = async () => ok("never reached");
    const result = await routeModelCall(request(), [], "system", { ...OPTIONS, env: {}, caller });
    expect(result).toBeInstanceOf(Response);
    expect((result as Response).status).toBe(503);
    expect(await (result as Response).text()).toContain("GEMINI_API_KEY");
  });

  it("survives a provider that throws and still reaches a working model", async () => {
    // A throwing provider cools its KEY, so a same-provider fallback is deliberately
    // skipped for a moment; the chain must still recover through another provider.
    const caller: ModelCaller = async (input) => {
      if (input.provider === "gemini") throw new Error("socket hang up");
      return ok("recovered");
    };

    const result = await routeModelCall(request(), [], "system", {
      ...OPTIONS,
      env: ENV,
      caller,
      models: ["gemini:gemini-3.8-flash", "openrouter:google/gemma-4-31b-it:free"],
    });

    expect(result).not.toBeInstanceOf(Response);
    expect(modelOf(result)).toBe("openrouter:google/gemma-4-31b-it:free");
  });
});

describe("parallel_all mode", () => {
  it("calls every eligible model at once and takes the first valid answer", async () => {
    const tried: string[] = [];
    const caller: ModelCaller = async (input) => {
      tried.push(input.model);
      return ok("answer");
    };

    const result = await routeModelCall(request(), [], "system", {
      ...OPTIONS,
      env: { ...ENV, RACE_MODE: "parallel_all" },
      caller,
      models: ["gemini:gemini-3.8-flash", "gemini:gemini-3.6-flash"],
    });

    expect(tried).toHaveLength(2);
    expect(result).not.toBeInstanceOf(Response);
    expect(modelOf(result)).toBe("gemini:gemini-3.8-flash");
  });
});
