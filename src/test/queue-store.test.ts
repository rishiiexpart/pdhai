import { mkdtemp, rm, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { MemoryTaskStore, applyPatch, newTask, newTaskId } from "@/lib/queue/store";
import { FileTaskStore } from "@/lib/queue/file-store.server";

const payload = { images: ["data:image/png;base64,AAAA"] };

describe("guest task ID security", () => {
  it("uses UUID-strength unpredictable IDs rather than timestamps and Math.random", () => {
    const first = newTaskId(5);
    const second = newTaskId(5);
    expect(first).toMatch(/^t_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    expect(second).toMatch(/^t_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    expect(first).not.toBe(second);
  });
});

describe("MemoryTaskStore", () => {
  it("creates queued tasks and claims them oldest first", async () => {
    const store = new MemoryTaskStore();
    const a = await store.create({ kind: "dpp.extract", payload });
    const b = await store.create({ kind: "dpp.solve", payload });

    expect(a.status).toBe("queued");
    expect(a.attempts).toBe(0);

    const first = await store.claimNext();
    expect(first?.id).toBe(a.id);
    expect(first?.status).toBe("running");
    expect(first?.attempts).toBe(1);

    const second = await store.claimNext();
    expect(second?.id).toBe(b.id);
    expect(await store.claimNext()).toBeNull();
  });

  it("prunes only finished tasks past the cutoff", async () => {
    let now = 1_000;
    const store = new MemoryTaskStore(() => now);
    const task = await store.create({ kind: "dpp.extract", payload });
    await store.update(task.id, { status: "succeeded", finishedAt: now });

    now = 2_000;
    expect(await store.prune(60_000)).toBe(0);

    now = 100_000;
    expect(await store.prune(60_000)).toBe(1);
    expect(await store.get(task.id)).toBeNull();
  });
});

describe("applyPatch", () => {
  it("keeps the id and bumps updatedAt", () => {
    const task = newTask({ kind: "dpp.extract", payload }, 5);
    const next = applyPatch(task, { status: "running" }, 9);
    expect(next.id).toBe(task.id);
    expect(next.status).toBe("running");
    expect(next.updatedAt).toBe(9);
  });
});

describe("FileTaskStore", () => {
  const dirs: string[] = [];

  afterEach(async () => {
    await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
  });

  const tempDir = async () => {
    const dir = await mkdtemp(join(tmpdir(), "dpp-queue-"));
    dirs.push(dir);
    return dir;
  };

  it("is shared between processes: a second instance sees API-created tasks", async () => {
    const dir = await tempDir();
    const api = new FileTaskStore(dir);
    const created = await api.create({ kind: "dpp.extract", payload });

    const worker = new FileTaskStore(dir);
    const claimed = await worker.claimNext();
    expect(claimed?.id).toBe(created.id);
    expect(claimed?.status).toBe("running");

    await worker.update(created.id, { status: "succeeded", result: { ok: true } });

    const status = await new FileTaskStore(dir).get(created.id);
    expect(status?.status).toBe("succeeded");
    expect(status?.result).toEqual({ ok: true });
  });

  it("never hands one task to two claimers", async () => {
    const dir = await tempDir();
    await new FileTaskStore(dir).create({ kind: "dpp.extract", payload });

    const a = new FileTaskStore(dir);
    const b = new FileTaskStore(dir);
    const [first, second] = await Promise.all([a.claimNext(), b.claimNext()]);

    // `claimNext` decides the winner with an "wx" lock file, so which claimer wins is
    // arbitrary I/O interleaving. Assert the invariant that matters: exactly one of the
    // two gets the task, it is marked running, and its attempt is counted once.
    const claimed = [first, second].filter((task) => task !== null);
    expect(claimed).toHaveLength(1);
    expect(claimed[0]?.status).toBe("running");
    expect(claimed[0]?.attempts).toBe(1);
  });

  it("makes a requeued task claimable again", async () => {
    const dir = await tempDir();
    const store = new FileTaskStore(dir);
    const task = await store.create({ kind: "dpp.extract", payload });

    const claimed = await store.claimNext();
    expect(claimed?.attempts).toBe(1);

    await store.update(task.id, { status: "queued" });
    const again = await store.claimNext();
    expect(again?.id).toBe(task.id);
    expect(again?.attempts).toBe(2);
  });


  it("recovers an abandoned running claim and safely retries it", async () => {
    let now = Date.now();
    const dir = await tempDir();
    const store = new FileTaskStore(dir, () => now, 60_000);
    const task = await store.create({ kind: "dpp.extract", payload, maxAttempts: 2 });
    const first = await store.claimNext();
    expect(first?.status).toBe("running");
    expect(first?.attempts).toBe(1);

    now += 61_000;
    const lock = join(dir, "claims", `${task.id}.lock`);
    const staleTime = new Date(now - 61_000);
    await utimes(lock, staleTime, staleTime);

    const recovered = await store.claimNext();
    expect(recovered?.id).toBe(task.id);
    expect(recovered?.status).toBe("running");
    expect(recovered?.attempts).toBe(2);
    expect(recovered?.progress.message).toBe("Starting");
  });

  it("marks an abandoned task failed when its retry budget is exhausted", async () => {
    let now = Date.now();
    const dir = await tempDir();
    const store = new FileTaskStore(dir, () => now, 60_000);
    const task = await store.create({ kind: "dpp.extract", payload, maxAttempts: 1 });
    await store.claimNext();

    now += 61_000;
    const lock = join(dir, "claims", `${task.id}.lock`);
    const staleTime = new Date(now - 61_000);
    await utimes(lock, staleTime, staleTime);

    expect(await store.claimNext()).toBeNull();
    const failed = await store.get(task.id);
    expect(failed?.status).toBe("failed");
    expect(failed?.error).toMatch(/worker stopped/i);
    expect(failed?.finishedAt).toBe(now);
  });


  it("keeps an active task claim alive when the worker heartbeats", async () => {
    let now = Date.now();
    const dir = await tempDir();
    const store = new FileTaskStore(dir, () => now, 60_000);
    const task = await store.create({ kind: "dpp.extract", payload, maxAttempts: 2 });
    await store.claimNext();

    now += 61_000;
    await store.heartbeat(task.id);
    expect(await store.claimNext()).toBeNull();
    expect((await store.get(task.id))?.status).toBe("running");
  });

  it("ignores ids that try to escape the queue directory", async () => {
    const dir = await tempDir();
    const store = new FileTaskStore(dir);
    expect(await store.get("../../etc/passwd")).toBeNull();
  });
});
