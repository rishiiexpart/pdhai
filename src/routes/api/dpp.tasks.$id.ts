import { createFileRoute } from "@tanstack/react-router";
import { resolveTaskStore } from "@/lib/queue/server-store.server";
import { authenticateStudent } from "@/lib/auth/student-auth.server";

/**
 * Guest polling endpoint for one background task.
 * The high-entropy task ID is the capability for reading that task's result.
 * Internal provider, retry and raw error details stay server-side.
 */

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

export const Route = createFileRoute("/api/dpp/tasks/$id")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        const identity = await authenticateStudent(request);
        if (!identity) return json({ error: "Sign in is required to use Rishi DPP." }, 401);
        const id = typeof params.id === "string" ? params.id : "";
        if (!id) return json({ error: "Missing task id." }, 400);

        const store = await resolveTaskStore();
        const task = await store.get(id);
        if (!task || task.payload.ownerId !== identity.userId) return json({ error: "Task not found." }, 404);

        return json({
          id: task.id,
          kind: task.kind,
          status: task.status,
          progress: task.progress,
          // Do not expose provider names, key slots, retry counts or raw upstream errors.
          error: task.status === "failed" ? "This DPP task could not be completed. Please try again." : null,
          provider: null,
          result: task.status === "succeeded" ? task.result : null,
          createdAt: task.createdAt,
          updatedAt: task.updatedAt,
          finishedAt: task.finishedAt,
        });
      },
    },
  },
});
