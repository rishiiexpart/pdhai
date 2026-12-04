import { createFileRoute } from "@tanstack/react-router";
import { isSameOriginRequest, readCookie, verifyNotesAdminSession } from "@/lib/owner/notes-session.server";
import type { EnvLike } from "@/lib/ai/providers";

const env = process.env as unknown as EnvLike;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
});

export const Route = createFileRoute("/api/owner/notes/publish")({
  server: { handlers: {
    POST: async ({ request }) => {
      if (!isSameOriginRequest(request)) return json({ ok: false, error: "Same-origin request required." }, 403);
      if (!verifyNotesAdminSession(readCookie(request), env)) return json({ ok: false, error: "Owner session required." }, 401);
      let body: { noteId?: unknown } = {};
      try { body = await request.json(); } catch { return json({ ok: false, error: "Invalid JSON." }, 400); }
      if (typeof body.noteId !== "string" || !/^[0-9a-f-]{36}$/i.test(body.noteId)) return json({ ok: false, error: "Valid noteId required." }, 400);
      try {
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const now = new Date().toISOString();
        const { data, error } = await supabaseAdmin.from("chapter_notes")
          .update({ status: "published", reviewed_at: now, published_at: now, updated_at: now })
          .eq("id", body.noteId).eq("status", "needs_review")
          .not("content", "is", null).select("id, status, content_version").maybeSingle();
        if (error) throw error;
        if (!data) return json({ ok: false, error: "Draft not found or it is not awaiting review." }, 404);
        return json({ ok: true, note: data, message: "Approved and published. Students can now read this version." });
      } catch (error) {
        console.error("[notes-publish] Supabase publish failed:", error);
        return json({ ok: false, error: "Could not publish. Confirm the notes migration has been applied." }, 503);
      }
    },
  } },
});
