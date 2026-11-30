import { memoryTaskStore, peekTaskStore, setTaskStore, type TaskStore } from "./store";

let resolving: Promise<TaskStore> | null = null;

/**
 * Picks the queue driver for the current process.
 *
 * `DPP_QUEUE_DIR` set on Node => file-backed store, so the API and the standalone worker
 * share one queue. Otherwise the in-memory store is used and an in-process worker drains
 * it (single-container deployments).
 */
export async function resolveTaskStore(): Promise<TaskStore> {
  const existing = peekTaskStore();
  if (existing) return existing;
  if (!resolving) {
    resolving = (async () => {
      const dir = typeof process === "undefined" ? undefined : process.env["DPP_QUEUE_DIR"];
      const onNode = typeof process !== "undefined" && Boolean(process.versions?.node);
      if (dir && onNode) {
        const { FileTaskStore } = await import("./file-store.server");
        return setTaskStore(new FileTaskStore(dir));
      }
      return setTaskStore(memoryTaskStore());
    })().catch((error) => {
      // A read-only filesystem must not take the API down: fall back to memory.
      console.warn("[queue] file store unavailable, using memory store:", error instanceof Error ? error.message : error);
      resolving = null;
      return setTaskStore(memoryTaskStore());
    });
  }
  return resolving;
}

/** Test seam: forget the resolved driver so a new environment can be picked up. */
export function resetTaskStore(): void {
  resolving = null;
}
