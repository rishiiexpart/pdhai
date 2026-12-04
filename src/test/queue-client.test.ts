import { describe, expect, it, vi } from "vitest";
import {
  QueueUnavailableError,
  TaskFailedError,
  enqueueDppTask,
  pollDppTask,
  runDppTask,
} from "@/lib/dpp/queue-client";

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const task = (status: string, extra: Record<string, unknown> = {}) => ({
  id: "t_1",
  kind: "dpp.extract",
  status,
  progress: { step: 1, total: 2 },
  error: null,
  provider: null,
  ...extra,
});

/** Polling should not actually wait in tests. */
const fast = { intervalMs: 0, sleep: async () => {} };

describe("enqueueDppTask", () => {
  it("returns the id of the accepted task", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ id: "t_9", status: "queued" }, 202));
    await expect(enqueueDppTask("dpp.extract", ["data:image/png;base64,AA"], { fetchImpl })).resolves.toBe("t_9");

    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe("/api/dpp/tasks");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual({ kind: "dpp.extract", images: ["data:image/png;base64,AA"] });
  });

  it("waits for Retry-After and retries a rejected 429 enqueue without duplicating accepted work", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: "Too many requests" }), {
        status: 429,
        headers: { "content-type": "application/json", "retry-after": "2" },
      }))
      .mockResolvedValueOnce(jsonResponse({ id: "t_after_wait", status: "queued" }, 202));
    const waits: number[] = [];

    await expect(enqueueDppTask("dpp.extract", ["x"], {
      fetchImpl,
      sleep: async (ms) => { waits.push(ms); },
    })).resolves.toBe("t_after_wait");

    expect(waits).toHaveLength(1);
    expect(waits[0]).toBeGreaterThanOrEqual(2_000);
    expect(waits[0]).toBeLessThanOrEqual(2_250);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("stops after bounded 429 retries and never falls back to direct processing", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async () =>
      new Response(JSON.stringify({ error: "Too many requests" }), {
        status: 429,
        headers: { "content-type": "application/json", "retry-after": "0" },
      }));
    const waits: number[] = [];
    const error = await enqueueDppTask("dpp.extract", ["x"], {
      fetchImpl,
      sleep: async (ms) => { waits.push(ms); },
    }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toMatch(/429/);
    expect(fetchImpl).toHaveBeenCalledTimes(4);
    expect(waits).toHaveLength(3);
  });

  it("treats a missing queue endpoint as unavailable", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ error: "not found" }, 404));
    await expect(enqueueDppTask("dpp.extract", ["x"], { fetchImpl })).rejects.toBeInstanceOf(QueueUnavailableError);
  });

  it("surfaces a real rejection as a normal error", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ error: "bad images" }, 400));
    const error = await enqueueDppTask("dpp.extract", ["x"], { fetchImpl }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(QueueUnavailableError);
    expect((error as Error).message).toMatch(/400/);
  });

  it("does not start a direct fallback when enqueue may have succeeded before a network drop", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockRejectedValue(new Error("offline"));
    const error = await enqueueDppTask("dpp.solve", ["x"], { fetchImpl }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(QueueUnavailableError);
    expect((error as Error).message).toMatch(/Could not confirm whether the DPP task was queued/);
  });
});

describe("pollDppTask", () => {
  it("keeps polling until the task succeeds, then returns the result", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(task("queued")))
      .mockResolvedValueOnce(jsonResponse(task("running")))
      .mockResolvedValueOnce(jsonResponse(task("succeeded", { result: { questions: [1, 2] } })));

    const seen: string[] = [];
    const result = await pollDppTask<{ questions: number[] }>("t_1", {
      ...fast,
      fetchImpl,
      onTick: (snapshot) => seen.push(snapshot.status),
    });

    expect(result).toEqual({ questions: [1, 2] });
    expect(seen).toEqual(["queued", "running", "succeeded"]);
    expect(fetchImpl.mock.calls[0]?.[0]).toBe("/api/dpp/tasks/t_1");
  });

  it("throws TaskFailedError with the worker's message", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(task("failed", { error: "every provider was rate limited" })));

    const error = await pollDppTask("t_1", { ...fast, fetchImpl }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TaskFailedError);
    expect((error as Error).message).toMatch(/rate limited/);
    expect((error as TaskFailedError).taskId).toBe("t_1");
  });

  it("gives up when the task never settles", async () => {
    // A fresh Response per call: reusing one instance makes the second poll throw
    // "Body is unusable" instead of exercising the timeout branch.
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async () => jsonResponse(task("running")));
    const error = await pollDppTask("t_1", { ...fast, fetchImpl, timeoutMs: 0 }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(QueueUnavailableError);
    expect((error as Error).message).toMatch(/still processing in the background/);
  });

  it("reports a vanished task as unavailable so the caller can fall back", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ error: "gone" }, 404));
    await expect(pollDppTask("t_1", { ...fast, fetchImpl })).rejects.toBeInstanceOf(QueueUnavailableError);
  });
});

describe("runDppTask", () => {
  it("enqueues then polls in one call", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ id: "t_5", status: "queued" }, 202))
      .mockResolvedValueOnce(jsonResponse({ ...task("succeeded", { result: ["done"] }), id: "t_5" }));

    await expect(runDppTask("dpp.solve", ["img"], { ...fast, fetchImpl })).resolves.toEqual(["done"]);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("does not report a polling failure as an unavailable queue after enqueue succeeded", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ id: "t_77", status: "queued" }, 202))
      .mockResolvedValueOnce(jsonResponse({ error: "temporarily missing" }, 404));

    const error = await runDppTask("dpp.extract", ["img"], { ...fast, fetchImpl }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(QueueUnavailableError);
    expect((error as Error).message).toContain("t_77");
  });
});
