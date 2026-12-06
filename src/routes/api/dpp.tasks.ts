import { createFileRoute } from "@tanstack/react-router";
import { isDppTaskKind, type DppTaskKind } from "@/lib/queue/types";
import { resolveTaskStore } from "@/lib/queue/server-store.server";
import { readImages } from "@/lib/dpp/extract-guard";
import { scheduleInlineWorker } from "@/worker/inline.server";
import { readJsonObject } from "@/lib/http/request-validation";
import { enforceRateLimit } from "@/lib/http/rate-limit.server";
import { authenticateStudent } from "@/lib/auth/student-auth.server";

/**
 * Guest-accessible enqueue endpoint for background DPP work.
 * Task polling is available only through the unguessable task ID returned by POST.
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
const MAX_BODY_BYTES = 20_000_000;

export const Route = createFileRoute("/api/dpp/tasks")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const identity = await authenticateStudent(request);
        if (!identity) return json({ error: "Sign in is required to use Rishi DPP." }, 401);
        const limited = enforceRateLimit(request, { scope: "dpp-enqueue", limit: 12, windowMs: 60_000 });
        if (limited) return limited;
        const parsed = await readJsonObject(request, MAX_BODY_BYTES);
        if (!parsed.ok) return json({ error: parsed.error }, parsed.status);
        const body = parsed.value as EnqueueBody;

        if (!isDppTaskKind(body.kind)) {
          return json({ error: "kind must be 'dpp.extract' or 'dpp.solve'." }, 400);
        }

        const images = readImages(body.images, MAX_IMAGES[body.kind]);
        if ("error" in images) return json({ error: images.error }, 400);

        const store = await resolveTaskStore();
        const task = await store.create({ kind: body.kind, payload: { images: images.images, ownerId: identity.userId } });

        // Single-container deployments have no separate worker: start draining in-process.
        scheduleInlineWorker();

        return json({ id: task.id, kind: task.kind, status: task.status }, 202);
      },
    },
  },
});
