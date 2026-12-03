import { extractDppBatch, solveDppBatch, type RunnerOptions } from "@/lib/ai/dpp-runner.server";
import type { QueueTask } from "./types";
import type { TaskStore } from "./store";

/**
 * Executes one already-claimed task and persists the outcome.
 *
 * A failure that is still within `maxAttempts` puts the task back in `queued` so another
 * pass can try a different key/provider; only the last attempt marks it `failed`.
 */
export async function runClaimedTask(
  store: TaskStore,
  task: QueueTask,
  options: RunnerOptions = {},
): Promise<QueueTask | null> {
  const label = task.kind === "dpp.extract" ? "extracting questions" : "writing solutions";
  const heartbeat = store.heartbeat
    ? setInterval(() => void store.heartbeat?.(task.id).catch(() => {}), 60_000)
    : null;

  try {
    await store.update(task.id, {
      progress: { step: 1, total: 2, message: `Queued worker ${label}` },
    });
    if (task.kind === "dpp.extract") {
      const outcome = await extractDppBatch(task.payload.images, options);
      return store.update(task.id, {
        status: "succeeded",
        result: outcome.batch,
        provider: outcome.provider,
        error: null,
        finishedAt: Date.now(),
        progress: { step: 2, total: 2, message: "Questions extracted" },
      });
    }

    const outcome = await solveDppBatch(task.payload.images, options);
    return store.update(task.id, {
      status: "succeeded",
      result: outcome.solutions,
      provider: outcome.provider,
      error: null,
      finishedAt: Date.now(),
      progress: { step: 2, total: 2, message: "Solutions ready" },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "The background task failed.";
    const canRetry = task.attempts < task.maxAttempts;

    return store.update(task.id, {
      status: canRetry ? "queued" : "failed",
      error: message,
      finishedAt: canRetry ? null : Date.now(),
      progress: {
        step: 0,
        total: 2,
        message: canRetry ? "Rate limited, retrying" : "Failed",
      },
    });
  } finally {
    if (heartbeat) clearInterval(heartbeat);
  }
}
