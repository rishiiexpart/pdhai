/**
 * Task shapes for the background DPP queue.
 *
 * The queue carries the two LLM-bound stages of DPP generation (page extraction and
 * solution writing). Cropping stays in the browser because it needs a canvas.
 */

export const DPP_TASK_KINDS = ["dpp.extract", "dpp.solve"] as const;
export type DppTaskKind = (typeof DPP_TASK_KINDS)[number];

export const TASK_STATUSES = ["queued", "running", "succeeded", "failed"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export type TaskProgress = { step: number; total: number; message?: string };

export type TaskPayload = { images: string[]; ownerId?: string };

/** Which provider/key/model actually answered, so a stuck queue can be diagnosed. */
export type ProviderInfo = { id: string; model: string; keyIndex: number; stub?: boolean };

export type QueueTask = {
  id: string;
  kind: DppTaskKind;
  status: TaskStatus;
  payload: TaskPayload;
  /** Incremented on every claim, so a poisoned task cannot loop forever. */
  attempts: number;
  maxAttempts: number;
  /**
   * Monotonic creation counter. Timestamps alone cannot order tasks created in the same
   * millisecond, so FIFO falls back to this. Absent on tasks written by older builds.
   */
  seq?: number;
  createdAt: number;
  updatedAt: number;
  startedAt: number | null;
  finishedAt: number | null;
  progress: TaskProgress;
  /** Validated payload: a BatchResult for extract tasks, SolutionItem[] for solve tasks. */
  result: unknown;
  error: string | null;
  provider: ProviderInfo | null;
};

export function isDppTaskKind(value: unknown): value is DppTaskKind {
  return typeof value === "string" && (DPP_TASK_KINDS as readonly string[]).includes(value);
}

export function isTerminal(status: TaskStatus): boolean {
  return status === "succeeded" || status === "failed";
}
