import { createFileRoute } from "@tanstack/react-router";
import { authenticateStudent } from "@/lib/auth/student-auth.server";

const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

export const Route = createFileRoute("/api/student/dpp")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const identity = await authenticateStudent(request);
        if (!identity) return json({ error: "Sign in required." }, 401);
        let body: unknown;
        try { body = await request.json(); } catch { return json({ error: "Invalid DPP record." }, 400); }
        if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "Invalid DPP record." }, 400);
        const row = body as Record<string, unknown>;
        const count = Number(row.count);
        if (typeof row.id !== "string" || row.id.length > 100 || typeof row.title !== "string" || row.title.length > 120 || !Number.isInteger(count) || count < 0 || count > 500) return json({ error: "Invalid DPP record." }, 400);
        const { error } = await identity.client.from("student_dpp_history").upsert({ user_id: identity.userId, dpp_id: row.id, title: row.title, question_count: count }, { onConflict: "user_id,dpp_id" });
        if (error) return json({ error: "DPP history could not be saved." }, 503);
        return json({ ok: true });
      },
    },
  },
});
