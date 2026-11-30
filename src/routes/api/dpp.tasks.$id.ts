import { createFileRoute } from "@tanstack/react-router";
import { resolveTaskStore } from "@/lib/queue/server-store.server";

/**
 * Polling endpoint for one background task.
 *
 * GET /api/dpp/tasks/:id -> { id, status, progress, result?, error?, provider? }
 *
 * `result` is only present once the task has succeeded, so a client can treat it as the
 * final answer and stop polling.
 */

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

export const Route = createFileRoute("/api/dpp/tasks/$id")({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const id = typeof params.id === "string" ? params.id : "";
        if (!id) return json({ error: "Missing task id." }, 400);

        const store = await resolveTaskStore();
        const task = await store.get(id);
        if (!task) return json({ error: "Task not found." }, 404);

        return json({
          id: task.id,
          kind: task.kind,
          status: task.status,
          progress: task.progress,
          attempts: task.attempts,
          maxAttempts: task.maxAttempts,
          error: task.error,
          provider: task.provider,
          result: task.status === "succeeded" ? task.result : null,
          createdAt: task.createdAt,
          updatedAt: task.updatedAt,
          finishedAt: task.finishedAt,
        });
      },
    },
  },
});
