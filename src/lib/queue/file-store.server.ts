import { mkdir, open, readFile, readdir, rename, stat, unlink, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { isTerminal, type DppTaskKind, type QueueTask, type TaskPayload } from "./types";
import { applyPatch, compareFifo, newTask, type TaskStore } from "./store";

/**
 * Durable, process-shared queue used by the standalone worker and any Node server that
 * sets `DPP_QUEUE_DIR`. One JSON file per task keeps writes independent; a per-task lock
 * file makes `claimNext` exclusive so two workers never take the same task.
 *
 * Layout:
 *   <dir>/tasks/<id>.json   task document, written atomically (tmp file + rename)
 *   <dir>/claims/<id>.lock  present while a worker owns the task
 */
export class FileTaskStore implements TaskStore {
  private readonly tasksDir: string;
  private readonly claimsDir: string;

  constructor(
    private readonly dir: string,
    private readonly now: () => number = Date.now,
    private readonly staleAfterMs = 10 * 60_000,
  ) {
    this.tasksDir = join(dir, "tasks");
    this.claimsDir = join(dir, "claims");
  }

  private async ensureDirs(): Promise<void> {
    await mkdir(this.tasksDir, { recursive: true });
    await mkdir(this.claimsDir, { recursive: true });
  }

  private taskPath(id: string): string {
    return join(this.tasksDir, `${safeId(id)}.json`);
  }

  private lockPath(id: string): string {
    return join(this.claimsDir, `${safeId(id)}.lock`);
  }

  private async write(task: QueueTask): Promise<void> {
    await this.ensureDirs();
    const target = this.taskPath(task.id);
    const temp = `${target}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`;
    await writeFile(temp, JSON.stringify(task), "utf8");
    // Rename is atomic on the same filesystem: readers never see a half-written task.
    await rename(temp, target);
  }

  async create(input: { kind: DppTaskKind; payload: TaskPayload; maxAttempts?: number }): Promise<QueueTask> {
    const task = newTask(input, this.now());
    await this.write(task);
    return task;
  }

  async get(id: string): Promise<QueueTask | null> {
    try {
      const raw = await readFile(this.taskPath(id), "utf8");
      return JSON.parse(raw) as QueueTask;
    } catch {
      return null;
    }
  }

  async update(id: string, patch: Partial<Omit<QueueTask, "id">>): Promise<QueueTask | null> {
    const current = await this.get(id);
    if (!current) return null;
    const next = applyPatch(current, patch, this.now());
    await this.write(next);
    // A requeued task must be claimable again, so the lock goes away on every hand-off.
    if (next.status === "queued" || isTerminal(next.status)) await this.release(id);
    return next;
  }

  async heartbeat(id: string): Promise<void> {
    const task = await this.get(id);
    if (!task || task.status !== "running") return;
    const time = new Date(this.now());
    await utimes(this.lockPath(id), time, time).catch(() => {});
  }

  async claimNext(): Promise<QueueTask | null> {
    await this.ensureDirs();
    await this.recoverStaleClaims();
    for (const task of await this.allTasks()) {
      if (task.status !== "queued") continue;
      const lock = this.lockPath(task.id);
      try {
        // "wx" fails when the lock exists, which is what makes the claim exclusive.
        await (await open(lock, "wx")).close();
      } catch {
        continue;
      }
      // Re-read after locking: another worker may have finished the task in between.
      const fresh = await this.get(task.id);
      if (!fresh || fresh.status !== "queued") {
        await this.release(task.id);
        continue;
      }
      const now = this.now();
      return this.update(task.id, {
        status: "running",
        attempts: fresh.attempts + 1,
        startedAt: now,
        progress: { step: 0, total: 2, message: "Starting" },
      });
    }
    return null;
  }


  /**
   * Recover claims left behind by a crashed worker. Model calls have a bounded timeout;
   * a ten-minute default lease gives normal work ample room while preventing permanent
   * queue stalls. A per-task recovery marker ensures only one process performs recovery.
   */
  private async recoverStaleClaims(): Promise<void> {
    const cutoff = this.now() - this.staleAfterMs;
    for (const task of await this.allTasks()) {
      const lock = this.lockPath(task.id);
      const recovery = `${lock}.recovery`;
      let recoveryHandle;
      try {
        recoveryHandle = await open(recovery, "wx");
      } catch {
        // A recovery process can itself crash; reclaim its marker after a short lease.
        try {
          if ((await stat(recovery)).mtimeMs <= this.now() - 60_000) {
            await unlink(recovery);
            recoveryHandle = await open(recovery, "wx");
          }
        } catch {
          continue;
        }
      }
      if (!recoveryHandle) continue;

      try {
        const fresh = await this.get(task.id);
        if (!fresh) continue;
        let lockMtime: number | null = null;
        try {
          lockMtime = (await stat(lock)).mtimeMs;
        } catch {
          // A missing lock is recoverable only for a task whose running lease expired.
        }

        if (fresh.status === "queued") {
          if (lockMtime !== null && lockMtime <= cutoff) await unlink(lock).catch(() => {});
          continue;
        }

        if (fresh.status !== "running" || fresh.startedAt === null || fresh.startedAt > cutoff) continue;
        if (lockMtime !== null && lockMtime > cutoff) continue;

        const exhausted = fresh.attempts >= fresh.maxAttempts;
        await unlink(lock).catch(() => {});
        await this.update(fresh.id, {
          status: exhausted ? "failed" : "queued",
          error: "Worker stopped before completing this task.",
          finishedAt: exhausted ? this.now() : null,
          progress: {
            step: 0,
            total: 2,
            message: exhausted ? "Failed after interrupted attempts" : "Recovered after worker interruption",
          },
        });
      } finally {
        await recoveryHandle?.close().catch(() => {});
        await unlink(recovery).catch(() => {});
      }
    }
  }

  async list(limit = 20): Promise<QueueTask[]> {
    const tasks = await this.allTasks();
    return tasks.sort((a, b) => compareFifo(b, a)).slice(0, limit);
  }

  async prune(maxAgeMs: number): Promise<number> {
    const cutoff = this.now() - maxAgeMs;
    let removed = 0;
    for (const task of await this.allTasks()) {
      if (!isTerminal(task.status)) continue;
      if ((task.finishedAt ?? task.updatedAt) >= cutoff) continue;
      await unlink(this.taskPath(task.id)).catch(() => {});
      await this.release(task.id);
      removed++;
    }
    return removed;
  }

  private async release(id: string): Promise<void> {
    await unlink(this.lockPath(id)).catch(() => {});
  }

  private async allTasks(): Promise<QueueTask[]> {
    await this.ensureDirs();
    let files: string[];
    try {
      files = await readdir(this.tasksDir);
    } catch {
      return [];
    }
    const tasks: QueueTask[] = [];
    for (const file of files) {
      if (!file.endsWith(".json")) continue;
      const task = await this.get(file.slice(0, -".json".length));
      if (task) tasks.push(task);
    }
    return tasks.sort(compareFifo);
  }
}

/** Ids are generated, but a caller-supplied value must never escape the queue directory. */
function safeId(id: string): string {
  return id.replace(/[^A-Za-z0-9_-]/g, "");
}
