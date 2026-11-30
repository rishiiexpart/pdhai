import { FileTaskStore } from "@/lib/queue/file-store.server";
import { runClaimedTask } from "@/lib/queue/process-task.server";
import type { TaskStore } from "@/lib/queue/store";
import { configuredProviders } from "@/lib/ai/providers";

/**
 * Standalone background worker for the DPP queue.
 *
 *   npm run worker           # poll forever
 *   npm run worker:once      # drain the queue, then exit (CI / cron)
 *
 * It reads and writes the same files as the API process, so enqueued tasks are picked up
 * even though the two run in separate processes.
 */

const args = process.argv.slice(2);
const once = args.includes("--once");
const dir = process.env["DPP_QUEUE_DIR"] ?? ".dpp-queue";
const pollMs = Number(process.env["DPP_QUEUE_POLL_MS"] ?? 1000);

const store: TaskStore = new FileTaskStore(dir);
let stopping = false;

const log = (...parts: unknown[]) => console.log("[dpp-worker]", ...parts);

async function drain(): Promise<{ processed: number; failed: number }> {
  let processed = 0;
  let failed = 0;

  for (;;) {
    if (stopping) break;
    const task = await store.claimNext();
    if (!task) break;

    log(`claimed ${task.id} (${task.kind}) attempt ${task.attempts}/${task.maxAttempts}`);
    const done = await runClaimedTask(store, task);
    processed++;

    if (done?.status === "succeeded") {
      log(`done ${task.id} via ${done.provider?.id ?? "unknown"}/${done.provider?.model ?? "?"}`);
    } else if (done?.status === "failed") {
      failed++;
      log(`failed ${task.id}: ${done.error ?? "unknown error"}`);
    } else {
      log(`requeued ${task.id}: ${done?.error ?? "retryable error"}`);
    }
  }

  return { processed, failed };
}

async function main(): Promise<void> {
  const providers = configuredProviders(process.env);
  log(`queue dir: ${dir}`);
  log(
    providers.length
      ? `providers: ${providers.map((p) => `${p.label}(${p.keys} key${p.keys === 1 ? "" : "s"})`).join(", ")}`
      : "providers: none configured (set GROQ_API_KEY / GEMINI_API_KEY / HUGGINGFACE_API_KEY / OPENROUTER_API_KEY)",
  );
  if (process.env["DPP_OFFLINE_STUB"] === "1") log("offline stub enabled: results are NOT real model output");

  const shutdown = () => {
    if (stopping) return;
    stopping = true;
    log("stopping after the current task");
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  let total = 0;
  for (;;) {
    const { processed } = await drain();
    total += processed;

    if (once) {
      log(`drained ${total} task(s), exiting`);
      return;
    }
    if (stopping) {
      log(`stopped after ${total} task(s)`);
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, pollMs));
  }
}

main().catch((error) => {
  console.error("[dpp-worker] fatal:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
