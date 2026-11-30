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
  /** Atomically moves the oldest queued task to `running`; null when the queue is empty. */
  claimNext(): Promise<QueueTask | null>;
  list(limit?: number): Promise<QueueTask[]>;
  /** Deletes finished tasks older than `maxAgeMs`; returns how many were removed. */
  prune(maxAgeMs: number): Promise<number>;
}

export const DEFAULT_MAX_ATTEMPTS = 2;
export const DEFAULT_TASK_PROGRESS = { step: 0, total: 2, message: "Waiting for a worker" } as const;

export function newTaskId(now = Date.now()): string {
  return `t_${now.toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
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
    const queued = [...this.tasks.values()].filter((t) => t.status === "queued").sort((a, b) => a.createdAt - b.createdAt);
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
    return [...this.tasks.values()].sort((a, b) => b.createdAt - a.createdAt).slice(0, limit);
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
