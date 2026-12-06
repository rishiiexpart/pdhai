import { createFileRoute } from "@tanstack/react-router";
import { authenticateStudent } from "@/lib/auth/student-auth.server";

const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

export const Route = createFileRoute("/api/student/test-attempt")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const identity = await authenticateStudent(request);
        if (!identity) return json({ error: "Sign in required." }, 401);
        let body: unknown;
        try { body = await request.json(); } catch { return json({ error: "Invalid test attempt." }, 400); }
        if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "Invalid test attempt." }, 400);
        const row = body as Record<string, unknown>;
        const score = Number(row.score), total = Number(row.total);
        if (typeof row.examScope !== "string" || row.examScope.length > 100 || typeof row.subject !== "string" || row.subject.length > 100 || typeof row.chapter !== "string" || row.chapter.length > 180 || !Number.isInteger(score) || !Number.isInteger(total) || score < 0 || total < score || total > 500 || typeof row.attemptedAt !== "string" || !Number.isFinite(Date.parse(row.attemptedAt))) return json({ error: "Invalid test attempt." }, 400);
        const { error } = await identity.client.from("student_test_attempts").upsert({ user_id: identity.userId, exam_scope: row.examScope, subject: row.subject, chapter: row.chapter, score, total, attempted_at: row.attemptedAt }, { onConflict: "user_id,exam_scope,attempted_at" });
        if (error) return json({ error: "Test history could not be saved." }, 503);
        return json({ ok: true });
      },
    },
  },
});
