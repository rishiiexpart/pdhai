import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RouterOptions } from "@/lib/ai/model-router";
import type { ModelCaller, StreamResult } from "@/lib/ai/providers/provider-types";
import { BUSY_LESSON_MESSAGE } from "@/lib/ai/student-messages";

const mocks = vi.hoisted(() => ({
  handler: undefined as ((input: { request: Request }) => Promise<Response>) | undefined,
  readCache: vi.fn(),
  claimCache: vi.fn(),
  finishCache: vi.fn(),
  releaseCache: vi.fn(),
  caller: vi.fn<ModelCaller>(),
  options: undefined as RouterOptions | undefined,
}));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (config: { server: { handlers: { POST: typeof mocks.handler } } }) => {
    mocks.handler = config.server.handlers.POST;
    return config;
  },
}));
vi.mock("@/lib/learning/cache.server", () => ({
  digest: async (key: string) => key,
  readCache: mocks.readCache,
  claimCache: mocks.claimCache,
  finishCache: mocks.finishCache,
  releaseCache: mocks.releaseCache,
}));
vi.mock("@/lib/ai/model-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/ai/model-router")>();
  return {
    ...actual,
    routeModelCall: (request: Request, messages: Parameters<typeof actual.routeModelCall>[1], system: string, options: RouterOptions) => {
      mocks.options = options;
      return actual.routeModelCall(request, messages, system, {
        ...options,
        now: () => 0,
        env: { OPENROUTER_API_KEY: "test-or", API_KEY1_GEMINI: "test-g1", API_KEY2_GEMINI: "test-g2", API_KEY3_GEMINI: "test-g3" },
        caller: mocks.caller,
      });
    },
  };
});

import "@/routes/api/public/lesson";
import { resetRouterState } from "@/lib/ai/model-router";

const lesson = [1, 2, 3].map(n => `SLIDE: Force ${n}\nPOINTS: F = ma\nSAY: Notice how more force changes acceleration.`).join("\n");
const context = { exam: "jee", subject: "Physics", chapter: "Laws of Motion", topic: "Newton’s second law: F = ma", lang: "english" };

function reply(text: string) {
  return {
    ok: true as const, status: 200,
    result: { text: Promise.resolve(text), textStream: new ReadableStream<string>({ start(c) { c.enqueue(text); c.close(); } }) } as unknown as StreamResult,
  };
}

async function post(personal = false): Promise<Response> {
  const handler = mocks.handler;
  if (!handler) throw new Error("Lesson handler missing");
  return handler({ request: new Request("http://localhost/api/public/lesson", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ context, personal }),
  }) });
}

beforeEach(() => {
  vi.clearAllMocks();
  resetRouterState();
  mocks.readCache.mockResolvedValue(null);
  mocks.claimCache.mockResolvedValue("test-claim");
  mocks.finishCache.mockResolvedValue(undefined);
  mocks.releaseCache.mockResolvedValue(undefined);
  mocks.caller.mockImplementation(async () => reply(lesson));
  mocks.options = undefined;
});

describe("topic lesson rotation and cache", () => {
  it("rotates OpenRouter to Gemini #1, #2, #3 and saves only the complete result", async () => {
    const seen: string[] = [];
    mocks.caller.mockImplementation(async input => {
      seen.push(`${input.provider}:${input.keyIndex}`);
      return input.provider === "gemini" && input.keyIndex === 2
        ? reply(lesson) : { ok: false, status: 429, message: "private quota detail" };
    });
    const response = await post();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ text: lesson, source: "master" });
    expect(seen).toEqual(["openrouter:0", "gemini:0", "gemini:1", "gemini:2"]);
    expect(mocks.options?.maxOutputTokens).toBe(4000);
    expect(mocks.finishCache).toHaveBeenCalledWith("topic", expect.any(String), "test-claim", { text: lesson });
  });

  it("returns saved master lessons without any provider call", async () => {
    mocks.readCache.mockResolvedValue({ text: lesson });
    expect(await (await post()).json()).toEqual({ text: lesson, source: "master" });
    expect(mocks.caller).not.toHaveBeenCalled();
    expect(mocks.claimCache).not.toHaveBeenCalled();
  });

  it("never overwrites a master with a personal explanation", async () => {
    expect(await (await post(true)).json()).toEqual({ text: lesson, source: "personal" });
    expect(mocks.readCache).not.toHaveBeenCalled();
    expect(mocks.claimCache).not.toHaveBeenCalled();
    expect(mocks.finishCache).not.toHaveBeenCalled();
  });

  it("rejects incomplete provider lessons and continues to a complete answer", async () => {
    mocks.caller.mockResolvedValueOnce(reply("SLIDE: Incomplete\nPOINTS: F = ma")).mockResolvedValueOnce(reply(lesson));
    expect(await (await post()).json()).toEqual({ text: lesson, source: "master" });
    expect(mocks.caller).toHaveBeenCalledTimes(2);
    expect(mocks.finishCache).toHaveBeenCalledWith("topic", expect.any(String), "test-claim", { text: lesson });
  });

  it("keeps provider failures private and releases the cache claim", async () => {
    mocks.caller.mockResolvedValue({ ok: false, status: 429, message: "OpenRouter secret quota detail" });
    const response = await post();
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: BUSY_LESSON_MESSAGE });
    expect(mocks.finishCache).not.toHaveBeenCalled();
    expect(mocks.releaseCache).toHaveBeenCalledWith("topic", expect.any(String), "test-claim");
  });

  it("waits for an existing generation rather than duplicating provider work", async () => {
    mocks.claimCache.mockResolvedValue(null);
    const response = await post();
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ pending: true });
    expect(mocks.caller).not.toHaveBeenCalled();
  });
});