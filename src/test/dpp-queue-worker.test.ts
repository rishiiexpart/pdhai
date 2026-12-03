import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FileTaskStore } from "@/lib/queue/file-store.server";
import { runClaimedTask } from "@/lib/queue/process-task.server";
import { resetRotationState } from "@/lib/ai/provider-rotation";

/**
 * End-to-end queue behaviour: a task is created, claimed, processed and persisted, exactly
 * as the API + worker pair does it. The stub env keeps this credential-free; the rotation
 * test proves the failure path requeues and then gives up.
 */

const payload = { images: ["data:image/png;base64,AAAA"] };

describe("queue worker end to end", () => {
  const dirs: string[] = [];

  const tempStore = async () => {
    const dir = await mkdtemp(join(tmpdir(), "dpp-worker-"));
    dirs.push(dir);
    return { dir, store: new FileTaskStore(dir) };
  };

  afterEach(async () => {
    await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
  });

  beforeEach(() => {
    resetRotationState();
  });

  it("processes an extract task and saves the result for polling", async () => {
    const { dir, store } = await tempStore();
    const created = await store.create({ kind: "dpp.extract", payload });

    const claimed = await store.claimNext();
    expect(claimed?.id).toBe(created.id);

    const done = await runClaimedTask(store, claimed!, { env: { DPP_OFFLINE_STUB: "1" } });

    expect(done?.status).toBe("succeeded");
    expect(done?.progress.step).toBe(2);
    expect(done?.provider?.stub).toBe(true);
    const batch = done?.result as { questions?: unknown[] };
    expect(batch.questions?.length).toBeGreaterThan(0);

    // A separate reader (the status endpoint) sees the persisted result.
    const seen = await new FileTaskStore(dir).get(created.id);
    expect(seen?.status).toBe("succeeded");
    expect(seen?.result).toEqual(done?.result);
  });

  it("processes a solve task and saves the solution list", async () => {
    const { store } = await tempStore();
    await store.create({ kind: "dpp.solve", payload });
    const claimed = await store.claimNext();

    const done = await runClaimedTask(store, claimed!, { env: { DPP_OFFLINE_STUB: "1" } });

    expect(done?.status).toBe("succeeded");
    const solutions = done?.result as { ownSolution?: string }[];
    expect(Array.isArray(solutions)).toBe(true);
    expect(solutions.length).toBeGreaterThan(0);
    expect(solutions[0]?.ownSolution).toMatch(/Step 1/);
  });

  it("requeues a rate-limited task, then fails it once attempts run out", async () => {
    const { store } = await tempStore();
    const created = await store.create({ kind: "dpp.extract", payload, maxAttempts: 2 });

    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(JSON.stringify({ error: "rate limited" }), { status: 429 }));
    const options = { env: { RISHI_GROQ_API_KEY: "k1" }, fetchImpl };

    const first = await store.claimNext();
    expect(first?.attempts).toBe(1);
    const afterFirst = await runClaimedTask(store, first!, options);
    expect(afterFirst?.status).toBe("queued");
    expect(afterFirst?.error).toMatch(/rate limited/i);

    const second = await store.claimNext();
    expect(second?.id).toBe(created.id);
    expect(second?.attempts).toBe(2);
    const afterSecond = await runClaimedTask(store, second!, options);

    expect(afterSecond?.status).toBe("failed");
    expect(afterSecond?.finishedAt).toBeTypeOf("number");
    expect(await store.claimNext()).toBeNull();
  });

  it("drains several queued tasks in order", async () => {
    const { store } = await tempStore();
    const ids: string[] = [];
    for (const kind of ["dpp.extract", "dpp.solve", "dpp.extract"] as const) {
      ids.push((await store.create({ kind, payload })).id);
    }

    const order: string[] = [];
    for (;;) {
      const task = await store.claimNext();
      if (!task) break;
      order.push(task.id);
      await runClaimedTask(store, task, { env: { DPP_OFFLINE_STUB: "1" } });
    }

    expect(order).toEqual(ids);
    const listed = await store.list(10);
    expect(listed.every((task) => task.status === "succeeded")).toBe(true);
  });
});
