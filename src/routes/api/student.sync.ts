import { createFileRoute } from "@tanstack/react-router";
import { authenticateStudent } from "@/lib/auth/student-auth.server";

const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

export const Route = createFileRoute("/api/student/sync")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const identity = await authenticateStudent(request);
        if (!identity) return json({ error: "Sign in required." }, 401);
        const [profile, progress] = await Promise.all([
          identity.client.from("student_profiles").select("exam_profile").eq("user_id", identity.userId).maybeSingle(),
          identity.client.from("student_progress").select("exam_scope,progress").eq("user_id", identity.userId),
        ]);
        if (profile.error || progress.error) return json({ error: "Your learning data could not be loaded." }, 503);
        return json({ profile: profile.data?.exam_profile ?? null, progress: Object.fromEntries((progress.data ?? []).map((row) => [row.exam_scope, row.progress])) });
      },
      PUT: async ({ request }) => {
        const identity = await authenticateStudent(request);
        if (!identity) return json({ error: "Sign in required." }, 401);
        let body: unknown;
        try { body = await request.json(); } catch { return json({ error: "Invalid sync request." }, 400); }
        if (!body || typeof body !== "object" || Array.isArray(body) || JSON.stringify(body).length > 700_000) return json({ error: "Invalid or oversized sync data." }, 413);
        const record = body as Record<string, unknown>;
        if (record.profile !== null && record.profile !== undefined) {
          if (!record.profile || typeof record.profile !== "object" || Array.isArray(record.profile)) return json({ error: "Invalid student profile." }, 400);
          const p = record.profile as Record<string, unknown>;
          if (!["jee", "neet", "board"].includes(String(p.exam))) return json({ error: "Invalid exam profile." }, 400);
          const examProfile = {
            exam: p.exam,
            board: typeof p.board === "string" ? p.board.slice(0, 20) : null,
            cls: typeof p.cls === "number" && [11, 12].includes(p.cls) ? p.cls : null,
            stream: typeof p.stream === "string" ? p.stream.slice(0, 30) : null,
            updatedAt: typeof p.updatedAt === "string" ? p.updatedAt.slice(0, 40) : new Date().toISOString(),
          };
          const { error } = await identity.client.from("student_profiles").upsert({ user_id: identity.userId, exam_profile: examProfile, updated_at: new Date().toISOString() });
          if (error) return json({ error: "Your profile could not be saved." }, 503);
        }
        if (record.progress !== undefined) {
          if (!record.progress || typeof record.progress !== "object" || Array.isArray(record.progress)) return json({ error: "Invalid progress data." }, 400);
          for (const [exam_scope, progress] of Object.entries(record.progress as Record<string, unknown>).slice(0, 20)) {
            if (!/^(jee|neet|board::[a-z0-9_-]+::(11|12)::[a-z]+)$/i.test(exam_scope)) continue;
            if (!progress || typeof progress !== "object" || Array.isArray(progress)) continue;
            const { error } = await identity.client.from("student_progress").upsert({ user_id: identity.userId, exam_scope, progress, updated_at: new Date().toISOString() });
            if (error) return json({ error: "Your learning progress could not be saved." }, 503);
          }
        }
        return json({ ok: true });
      },
    },
  },
});
