import { isTerminal, type DppTaskKind, type QueueTask, type TaskPayload } from "./types";

/**
 * Storage contract for the background DPP queue.
 *
 * Two drivers implement it: an in-memory map (works in any runtime, used when no queue
 * directory is configured) and a file-backed store in `file-store.server.ts` (Node only,
 * shared between the API process and the standalone worker).
 */
export interface TaskStore {
  create(input: { kind: DppTaskKind; payload: TaskPayload; maxAttempts?: number }): Promise<QueueTask>;
  get(id: string): Promise<QueueTask | null>;
  update(id: string, patch: Partial<Omit<QueueTask, "id">>): Promise<QueueTask | null>;
  /** Refreshes the lease for a currently running file-backed task. */
  heartbeat?(id: string): Promise<void>;
  /** Atomically moves the oldest queued task to `running`; null when the queue is empty. */
  claimNext(): Promise<QueueTask | null>;
  list(limit?: number): Promise<QueueTask[]>;
  /** Deletes finished tasks older than `maxAgeMs`; returns how many were removed. */
  prune(maxAgeMs: number): Promise<number>;
}

export const DEFAULT_MAX_ATTEMPTS = 2;
export const DEFAULT_TASK_PROGRESS = { step: 0, total: 2, message: "Waiting for a worker" } as const;

/**
 * Task IDs are bearer capabilities for guest polling, so they must be unpredictable.
 * UUIDs provide 122 bits of randomness; timestamps and Math.random() are not sufficient.
 * Keep the optional timestamp argument for backwards-compatible callers/tests.
 */
export function newTaskId(_now = Date.now()): string {
  return `t_${globalThis.crypto.randomUUID()}`;
}

const SEQ_REGISTRY = Symbol.for("padhai.dpp.queue.seq");
type SeqRegistry = { [SEQ_REGISTRY]?: number };

/**
 * Monotonic creation counter, seeded from the clock so separate processes still interleave
 * sensibly. Two tasks created in the same millisecond would otherwise be ordered by their
 * random id, which is not FIFO.
 */
function nextSeq(now: number): number {
  const holder = globalThis as SeqRegistry;
  const next = Math.max(holder[SEQ_REGISTRY] ?? 0, now * 1000) + 1;
  holder[SEQ_REGISTRY] = next;
  return next;
}

/** Oldest first, with a total order so every driver picks the same next task. */
export function compareFifo(a: QueueTask, b: QueueTask): number {
  if (a.createdAt !== b.createdAt) return a.createdAt - b.createdAt;
  const bySeq = (a.seq ?? 0) - (b.seq ?? 0);
  if (bySeq !== 0) return bySeq;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export function newTask(
  input: { kind: DppTaskKind; payload: TaskPayload; maxAttempts?: number },
  now = Date.now(),
): QueueTask {
  return {
    id: newTaskId(now),
    kind: input.kind,
    status: "queued",
    payload: input.payload,
    attempts: 0,
    maxAttempts: Math.max(1, input.maxAttempts ?? DEFAULT_MAX_ATTEMPTS),
    seq: nextSeq(now),
    createdAt: now,
    updatedAt: now,
    startedAt: null,
    finishedAt: null,
    progress: { ...DEFAULT_TASK_PROGRESS },
    result: null,
    error: null,
    provider: null,
  };
}

/** Applies a patch the same way every driver does, so status/attempt bookkeeping stays consistent. */
export function applyPatch(task: QueueTask, patch: Partial<Omit<QueueTask, "id">>, now = Date.now()): QueueTask {
  return { ...task, ...patch, id: task.id, updatedAt: now };
}

export class MemoryTaskStore implements TaskStore {
  private readonly tasks = new Map<string, QueueTask>();

  constructor(private readonly now: () => number = Date.now) {}

  async create(input: { kind: DppTaskKind; payload: TaskPayload; maxAttempts?: number }): Promise<QueueTask> {
    const task = newTask(input, this.now());
    this.tasks.set(task.id, task);
    return task;
  }

  async get(id: string): Promise<QueueTask | null> {
    return this.tasks.get(id) ?? null;
  }

  async update(id: string, patch: Partial<Omit<QueueTask, "id">>): Promise<QueueTask | null> {
    const current = this.tasks.get(id);
    if (!current) return null;
    const next = applyPatch(current, patch, this.now());
    this.tasks.set(id, next);
    return next;
  }

  async claimNext(): Promise<QueueTask | null> {
    const queued = [...this.tasks.values()].filter((t) => t.status === "queued").sort(compareFifo);
    const task = queued[0];
    if (!task) return null;
    const now = this.now();
    const next: QueueTask = {
      ...task,
      status: "running",
      attempts: task.attempts + 1,
      startedAt: now,
      updatedAt: now,
      progress: { step: 0, total: 2, message: "Starting" },
    };
    this.tasks.set(task.id, next);
    return next;
  }

  async list(limit = 20): Promise<QueueTask[]> {
    return [...this.tasks.values()].sort((a, b) => compareFifo(b, a)).slice(0, limit);
  }

  async prune(maxAgeMs: number): Promise<number> {
    const cutoff = this.now() - maxAgeMs;
    let removed = 0;
    for (const [id, task] of this.tasks) {
      if (isTerminal(task.status) && (task.finishedAt ?? task.updatedAt) < cutoff) {
        this.tasks.delete(id);
        removed++;
      }
    }
    return removed;
  }

  /** Test helper: drops every task. */
  clear(): void {
    this.tasks.clear();
  }
}

const REGISTRY = Symbol.for("padhai.dpp.queue.store");

type Registry = { [REGISTRY]?: TaskStore };

/** Registers the process-wide store (the worker and the API each install their own driver). */
export function setTaskStore(store: TaskStore): TaskStore {
  (globalThis as Registry)[REGISTRY] = store;
  return store;
}

export function peekTaskStore(): TaskStore | null {
  return (globalThis as Registry)[REGISTRY] ?? null;
}

let memory: TaskStore | null = null;

/** Default driver: process-local, no filesystem access, safe in every runtime. */
export function memoryTaskStore(): TaskStore {
  if (!memory) memory = new MemoryTaskStore();
  return memory;
}

export function getTaskStore(): TaskStore {
  return peekTaskStore() ?? memoryTaskStore();
}
