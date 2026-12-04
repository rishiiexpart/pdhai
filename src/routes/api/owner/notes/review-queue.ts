import { createFileRoute } from "@tanstack/react-router";
import { isSameOriginRequest, readCookie, verifyNotesAdminSession } from "@/lib/owner/notes-session.server";
import type { EnvLike } from "@/lib/ai/providers";

const env = process.env as unknown as EnvLike;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
});

export const Route = createFileRoute("/api/owner/notes/review-queue")({
  server: { handlers: {
    GET: async ({ request }) => {
      if (!isSameOriginRequest(request)) return json({ ok: false, error: "Same-origin request required." }, 403);
      if (!verifyNotesAdminSession(readCookie(request), env)) return json({ ok: false, error: "Owner session required." }, 401);
      try {
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data, error } = await supabaseAdmin.from("chapter_notes")
          .select("id, exam, board, class_level, stream, subject, chapter, language, status, content, content_version, created_at")
          .eq("status", "needs_review").order("created_at", { ascending: true }).limit(100);
        if (error) throw error;
        return json({ ok: true, drafts: data ?? [] });
      } catch (error) {
        console.error("[notes-review-queue] Supabase read failed:", error);
        return json({ ok: false, error: "Could not load the review queue." }, 503);
      }
    },
  } },
});
