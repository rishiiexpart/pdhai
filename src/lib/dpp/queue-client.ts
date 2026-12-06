import type { DppTaskKind, ProviderInfo, QueueTask, TaskProgress, TaskStatus } from "@/lib/queue/types";

/**
 * Browser-side queue client: enqueue a DPP task, then poll its status until it settles.
 *
 * Falls back to the synchronous `/api/dpp` route (see `pipeline.ts`) when the queue
 * endpoints are not available, so an older deployment keeps working.
 */

export class QueueUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "QueueUnavailableError";
  }
}

export class TaskFailedError extends Error {
  constructor(
    message: string,
    readonly taskId: string,
  ) {
    super(message);
    this.name = "TaskFailedError";
  }
}

export type TaskSnapshot = {
  id: string;
  status: TaskStatus;
  progress: TaskProgress;
  error: string | null;
  provider: ProviderInfo | null;
};

export type QueueClientOptions = {
  fetchImpl?: typeof fetch;
  /** Delay between status checks. */
  intervalMs?: number;
  /** Stop waiting after this long; the accepted background task is not cancelled. */
  timeoutMs?: number;
  /** Injectable wait used by polling and enqueue backoff tests. */
  sleep?: (ms: number) => Promise<void>;
  onTick?: (snapshot: TaskSnapshot) => void;
  signal?: AbortSignal;
};

const TASKS_PATH = "/api/dpp/tasks";
const DEFAULT_INTERVAL_MS = 1200;
const MAX_ENQUEUE_RATE_LIMIT_RETRIES = 3;

function studentAuthHeader(): Record<string, string> {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key || !key.startsWith("sb-") || !key.endsWith("-auth-token")) continue;
      const value = JSON.parse(localStorage.getItem(key) || "null") as { access_token?: unknown } | null;
      if (typeof value?.access_token === "string") return { authorization: `Bearer ${value.access_token}` };
    }
  } catch { /* browser storage may be unavailable */ }
  return {};
}

/** Honour the server's Retry-After response; use bounded exponential backoff if absent. */
function retryAfterMs(response: Response, attempt: number): number {
  const value = response.headers.get("retry-after")?.trim();
  if (value) {
    const seconds = Number(value);
    if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
    const date = Date.parse(value);
    if (Number.isFinite(date)) return Math.max(0, date - Date.now());
  }
  return Math.min(30_000, 1_000 * 2 ** attempt);
}
// Background tasks may legitimately take a long time. By default keep polling until
// the worker returns a terminal state; tests/callers may still supply an explicit timeout.
const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function statusesThatMeanUnavailable(status: number): boolean {
  // A 503 can be returned after a server has accepted work; only definite missing-route
  // responses are safe to use as a reason for direct fallback.
  return status === 404 || status === 405 || status === 501;
}

/** Creates a task and resolves with its id. Throws {@link QueueUnavailableError} when there is no queue. */
export async function enqueueDppTask(
  kind: DppTaskKind,
  images: string[],
  options: QueueClientOptions = {},
): Promise<string> {
  const doFetch = options.fetchImpl ?? fetch;

  const sleep = options.sleep ?? defaultSleep;
  let response: Response;
  let rateLimitRetries = 0;
  for (;;) {
    try {
      response = await doFetch(TASKS_PATH, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json", ...studentAuthHeader() },
        body: JSON.stringify({ kind, images }),
        ...(options.signal ? { signal: options.signal } : {}),
      });
    } catch {
      // The server may have accepted the task before the connection dropped. Do not
      // fall back to direct processing: that could create duplicate AI work.
      throw new Error("Could not confirm whether the DPP task was queued. Please check before retrying.");
    }

    // A 429 means this enqueue was rejected, so retrying this same request after the
    // server's cooldown is safe. Never retry ambiguous network failures or accepted tasks.
    if (response.status !== 429 || rateLimitRetries >= MAX_ENQUEUE_RATE_LIMIT_RETRIES) break;
    const delay = retryAfterMs(response, rateLimitRetries);
    await sleep(delay + Math.floor(Math.random() * 251));
    rateLimitRetries++;
  }

  if (statusesThatMeanUnavailable(response.status)) {
    throw new QueueUnavailableError(`The task queue is not available (HTTP ${response.status}).`);
  }
  if (response.status !== 202 && response.status !== 200) {
    const detail = await response.text().catch(() => "");
    throw new Error(`Could not queue the DPP task (HTTP ${response.status}). ${detail.slice(0, 200)}`.trim());
  }

  const body = (await response.json().catch(() => null)) as { id?: unknown } | null;
  if (!body || typeof body.id !== "string" || !body.id) {
    // A malformed acknowledgement is ambiguous: the server may still be processing it.
    throw new Error("The queue accepted an unclear response. Check task status before retrying.");
  }
  return body.id;
}

/** Polls one task until it succeeds (returns the result) or fails (throws). */
export async function pollDppTask<T>(id: string, options: QueueClientOptions = {}): Promise<T> {
  const doFetch = options.fetchImpl ?? fetch;
  const sleep = options.sleep ?? defaultSleep;
  const interval = options.intervalMs ?? DEFAULT_INTERVAL_MS;
  const deadline = options.timeoutMs === undefined
    ? Number.POSITIVE_INFINITY
    : Date.now() + options.timeoutMs;
  const url = `${TASKS_PATH}/${encodeURIComponent(id)}`;

  for (;;) {
    let response: Response;
    try {
      response = await doFetch(url, {
        headers: { accept: "application/json", ...studentAuthHeader() },
        ...(options.signal ? { signal: options.signal } : {}),
      });
    } catch {
      throw new QueueUnavailableError("Lost contact with the task queue.");
    }

    if (statusesThatMeanUnavailable(response.status)) {
      throw new QueueUnavailableError(`The task queue is not available (HTTP ${response.status}).`);
    }
    if (!response.ok) throw new Error(`Task status check failed (HTTP ${response.status}).`);

    const task = (await response.json()) as QueueTask;
    options.onTick?.({
      id: task.id,
      status: task.status,
      progress: task.progress,
      error: task.error,
      provider: task.provider,
    });

    if (task.status === "succeeded") return task.result as T;
    if (task.status === "failed") throw new TaskFailedError(task.error ?? "The background task failed.", task.id);

    if (Date.now() > deadline) {
      // A timeout does not mean the worker stopped. Keep this distinct from an
      // unavailable queue so the pipeline never starts a duplicate direct request.
      throw new Error("DPP is still processing in the background. The task was not cancelled; check its status before retrying.");
    }
    await sleep(interval);
  }
}

/** Enqueue + poll in one call. */
export async function runDppTask<T>(
  kind: DppTaskKind,
  images: string[],
  options: QueueClientOptions = {},
): Promise<T> {
  const id = await enqueueDppTask(kind, images, options);
  try {
    return await pollDppTask<T>(id, options);
  } catch (error) {
    if (error instanceof QueueUnavailableError) {
      // Once enqueue succeeds, a polling failure cannot safely trigger direct fallback:
      // the original worker may still be running and may still persist its result.
      throw new Error(`Background task ${id} was accepted, but its status could not be confirmed. Do not submit it again yet.`);
    }
    throw error;
  }
}
