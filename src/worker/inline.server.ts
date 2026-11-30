import { resolveTaskStore } from "@/lib/queue/server-store.server";
import { runClaimedTask } from "@/lib/queue/process-task.server";

/**
 * In-process drain used by single-container deployments where no separate worker runs.
 *
 * It only ever touches tasks nobody else claimed, so running it alongside the standalone
 * worker is safe. Disable with `DPP_INLINE_WORKER=0` when a dedicated worker owns the queue.
 */

let draining = false;

export function inlineWorkerEnabled(): boolean {
  if (typeof process === "undefined") return false;
  return process.env["DPP_INLINE_WORKER"] !== "0";
}

export async function kickInlineWorker(): Promise<void> {
  if (draining || !inlineWorkerEnabled()) return;
  draining = true;
  try {
    const store = await resolveTaskStore();
    for (;;) {
      const task = await store.claimNext();
      if (!task) break;
      await runClaimedTask(store, task);
    }
  } catch (error) {
    console.warn("[queue] inline worker stopped:", error instanceof Error ? error.message : error);
  } finally {
    draining = false;
  }
}

/** Fire-and-forget variant for request handlers: the response must not wait for the task. */
export function scheduleInlineWorker(): void {
  void kickInlineWorker();
}
