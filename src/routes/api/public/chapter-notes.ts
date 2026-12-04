import { createFileRoute } from "@tanstack/react-router";
import { NotesChapterRequestSchema } from "@/lib/notes/schema";

const HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "public, max-age=60, stale-while-revalidate=300",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...HEADERS, ...(status >= 400 ? { "Cache-Control": "no-store" } : {}) } });
}

export const Route = createFileRoute("/api/public/chapter-notes")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const parsed = NotesChapterRequestSchema.safeParse({
          exam: url.searchParams.get("exam") || "JEE Main",
          board: url.searchParams.get("board") || null,
          classLevel: url.searchParams.get("classLevel") || null,
          stream: url.searchParams.get("stream") || null,
          subject: url.searchParams.get("subject") || "",
          chapter: url.searchParams.get("chapter") || "",
          language: url.searchParams.get("language") || "english",
        });
        if (!parsed.success) return json({ ok: false, error: "Invalid chapter selection." }, 400);
        try {
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const q = parsed.data;
          let query = supabaseAdmin.from("chapter_notes").select("id, content, content_version, updated_at")
            .eq("exam", q.exam).eq("subject", q.subject).eq("chapter", q.chapter)
            .eq("language", q.language).eq("status", "published")
            .not("content", "is", null).not("reviewed_at", "is", null).not("published_at", "is", null)
            .order("content_version", { ascending: false }).limit(1);
          query = q.board === null ? query.is("board", null) : query.eq("board", q.board);
          query = q.classLevel === null ? query.is("class_level", null) : query.eq("class_level", q.classLevel);
          query = q.stream === null ? query.is("stream", null) : query.eq("stream", q.stream);
          const { data, error } = await query.maybeSingle();
          if (error) throw error;
          return json({ ok: true, found: Boolean(data), note: data ? { id: data.id, content: data.content, version: data.content_version, updatedAt: data.updated_at } : null });
        } catch (error) {
          console.error("[chapter-notes] Supabase read failed:", error);
          return json({ ok: false, error: "Shared notes are temporarily unavailable. The local pilot may still be used." }, 503);
        }
      },
    },
  },
});
