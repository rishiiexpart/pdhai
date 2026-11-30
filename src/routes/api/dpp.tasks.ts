import { createFileRoute } from "@tanstack/react-router";
import { isDppTaskKind, type DppTaskKind } from "@/lib/queue/types";
import { resolveTaskStore } from "@/lib/queue/server-store.server";
import { readImages } from "@/lib/dpp/extract-guard";
import { scheduleInlineWorker } from "@/worker/inline.server";

/**
 * Enqueue endpoint for background DPP work.
 *
 * POST /api/dpp/tasks  -> 202 { id, status }   (task queued, worker picks it up)
 * GET  /api/dpp/tasks  -> recent tasks, for debugging a stuck queue
 */

/** Mirrors the batch sizes the browser pipeline sends. */
const MAX_IMAGES: Record<DppTaskKind, number> = {
  "dpp.extract": 4,
  "dpp.solve": 3,
};

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

type EnqueueBody = { kind?: unknown; images?: unknown };

export const Route = createFileRoute("/api/dpp/tasks")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let body: EnqueueBody;
        try {
          body = (await request.json()) as EnqueueBody;
        } catch {
          return json({ error: "Send a JSON body with kind and images." }, 400);
        }

        if (!isDppTaskKind(body.kind)) {
          return json({ error: "kind must be 'dpp.extract' or 'dpp.solve'." }, 400);
        }

        const images = readImages(body.images, MAX_IMAGES[body.kind]);
        if ("error" in images) return json({ error: images.error }, 400);

        const store = await resolveTaskStore();
        const task = await store.create({ kind: body.kind, payload: { images: images.images } });

        // Single-container deployments have no separate worker: start draining in-process.
        scheduleInlineWorker();

        return json({ id: task.id, kind: task.kind, status: task.status }, 202);
      },

      GET: async () => {
        const store = await resolveTaskStore();
        const tasks = await store.list(20);
        return json({
          tasks: tasks.map((task) => ({
            id: task.id,
            kind: task.kind,
            status: task.status,
            attempts: task.attempts,
            progress: task.progress,
            error: task.error,
            provider: task.provider,
            createdAt: task.createdAt,
            finishedAt: task.finishedAt,
          })),
        });
      },
    },
  },
});
