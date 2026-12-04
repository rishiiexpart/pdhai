import { createFileRoute } from "@tanstack/react-router";
import { ChapterNotesContentSchema, NotesChapterRequestSchema } from "@/lib/notes/schema";
import { isSameOriginRequest, readCookie, verifyNotesAdminSession } from "@/lib/owner/notes-session.server";
import type { EnvLike } from "@/lib/ai/providers";

const env = process.env as unknown as EnvLike;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
});

export const Route = createFileRoute("/api/owner/notes/save-draft")({
  server: { handlers: {
    POST: async ({ request }) => {
      if (!isSameOriginRequest(request)) return json({ ok: false, error: "Same-origin request required." }, 403);
      if (!verifyNotesAdminSession(readCookie(request), env)) return json({ ok: false, error: "Owner session required." }, 401);
      let body: any;
      try { body = await request.json(); } catch { return json({ ok: false, error: "Invalid JSON." }, 400); }
      const meta = NotesChapterRequestSchema.safeParse(body?.chapter);
      const content = ChapterNotesContentSchema.safeParse(body?.content);
      if (!meta.success || !content.success) return json({ ok: false, error: "Chapter metadata or notes content failed validation." }, 400);
      try {
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const q = meta.data;
        let latest = supabaseAdmin.from("chapter_notes").select("content_version")
          .eq("exam", q.exam).eq("subject", q.subject).eq("chapter", q.chapter).eq("language", q.language);
        latest = q.board === null ? latest.is("board", null) : latest.eq("board", q.board);
        latest = q.classLevel === null ? latest.is("class_level", null) : latest.eq("class_level", q.classLevel);
        latest = q.stream === null ? latest.is("stream", null) : latest.eq("stream", q.stream);
        const { data: prior, error: readError } = await latest.order("content_version", { ascending: false }).limit(1).maybeSingle();
        if (readError) throw readError;
        const row = {
          exam: q.exam, board: q.board, class_level: q.classLevel, stream: q.stream,
          subject: q.subject, chapter: q.chapter, language: q.language,
          status: "needs_review", content: content.data, content_version: (prior?.content_version ?? 0) + 1,
        };
        const { data, error } = await supabaseAdmin.from("chapter_notes").insert(row).select("id, status, content_version").single();
        if (error) throw error;
        return json({ ok: true, note: data, message: "Saved to the owner review queue. It is not visible to students." }, 201);
      } catch (error) {
        console.error("[notes-save-draft] Supabase write failed:", error);
        return json({ ok: false, error: "Could not save draft. Confirm the notes migration has been applied to Supabase." }, 503);
      }
    },
  } },
});
