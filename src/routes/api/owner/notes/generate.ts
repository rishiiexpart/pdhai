import { createFileRoute } from "@tanstack/react-router";
import { ChapterNotesContentSchema, NotesChapterRequestSchema } from "@/lib/notes/schema";
import { isSameOriginRequest, readCookie, verifyNotesAdminSession } from "@/lib/owner/notes-session.server";
import { planCandidates } from "@/lib/ai/providers";
import type { EnvLike } from "@/lib/ai/providers";
import type { z } from "zod";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
});

const SYSTEM_PROMPT = `You are PadhAI's expert school and entrance-exam notes professor and professional notes designer.
Create complete, accurate, student-friendly chapter notes as STRICT JSON matching this shape:
{
"title":"...", "subtitle":"...", "overview":"...",
"learningObjectives":["..."],
"sections":[{"heading":"...","explanation":"...","keyPoints":["..."]}],
"formulas":[{"name":"...","expression":"LaTeX...","explanation":"...","units":"..."}],
"diagrams":[{"title":"...","description":"...","labels":["..."]}],
"graphs":[{"title":"...","description":"...","xAxisLabel":"time","yAxisLabel":"value","points":[{"x":0,"y":0},{"x":1,"y":1}]}],
"examples":[{"title":"...","question":"...","steps":["..."],"answer":"...","examTip":"..."}],
"examTricks":["..."], "commonMistakes":["..."], "quickRevision":["..."]
}
Requirements:
- Tailor depth, terminology and exam focus to the given board/exam, class, stream and subject.
- Science: explain concepts, derivations where relevant, formulas in valid LaTeX, units, worked numerical examples, conceptual diagrams and graph descriptions, traps and shortcuts.
- Arts/Humanities: prioritize key theories, thinkers, chronology where relevant, definitions, cause-effect, comparisons, case examples and text mind-map descriptions.
- Commerce: prioritize concepts, accounting/business/economics principles, journal/formula formats where relevant, worked examples, comparisons and exam traps.
- Use 6-10 substantial sections, not a one-page summary. Aim for comprehensive multi-page study notes.
- Diagrams and graphs are declarative data only; never output HTML, SVG, code, or image URLs. For graphs provide meaningful numeric sample points and correctly labelled axes; do not invent measured data—label conceptual curves as illustrative.
- Never invent exam frequency or PYQ counts. Clearly label general exam relevance instead.
- All factual claims must be careful and internally consistent. If uncertain, qualify instead of inventing.
- Return JSON only, with no Markdown fences or extra text.`;

export const Route = createFileRoute("/api/owner/notes/generate")({
  server: { handlers: {
    POST: async ({ request }) => {
      const env = process.env as unknown as EnvLike;
      if (!isSameOriginRequest(request)) return json({ ok: false, error: "Same-origin request required." }, 403);
      if (!verifyNotesAdminSession(readCookie(request), env)) return json({ ok: false, error: "Owner session required." }, 401);
      let body: any;
      try { body = await request.json(); } catch { return json({ ok: false, error: "Invalid JSON." }, 400); }
      const meta = NotesChapterRequestSchema.safeParse(body?.chapter);
      if (!meta.success) return json({ ok: false, error: "Invalid chapter details." }, 400);
      const q = meta.data;
      const candidates = planCandidates(env, false);
      if (!candidates.length) return json({ ok: false, error: "No text AI provider is configured. Add a supported provider key in deployment secrets." }, 503);
      const userPrompt = `Create full notes for:
Exam: ${q.exam}
Board: ${q.board ?? "Not specified"}
Class: ${q.classLevel ?? "Not specified"}
Stream: ${q.stream ?? "Not specified"}
Subject: ${q.subject}
Chapter: ${q.chapter}
Language: ${q.language}
Make this a complete chapter resource, not a tiny revision card.`;
      let parsedContent: z.infer<typeof ChapterNotesContentSchema> | null = null;
      let lastError = "All configured AI providers failed.";
      for (const candidate of candidates) {
        try {
          const response = await fetch(candidate.baseUrl + "/chat/completions", {
            method: "POST",
            headers: { Authorization: "Bearer " + candidate.key, "Content-Type": "application/json" },
            body: JSON.stringify({
              model: candidate.model,
              temperature: 0.2,
              max_tokens: 9000,
              response_format: { type: "json_object" },
              messages: [{ role: "system", content: SYSTEM_PROMPT }, { role: "user", content: userPrompt }],
            }),
            signal: AbortSignal.timeout(75_000),
          });
          if (!response.ok) { lastError = candidate.label + " returned HTTP " + response.status; continue; }
          const payload = await response.json() as { choices?: { message?: { content?: string } }[] };
          const raw = payload.choices?.[0]?.message?.content;
          if (!raw) { lastError = candidate.label + " returned an empty response."; continue; }
          const cleaned = raw.replace(/^`{3}(?:json)?\s*/i, "").replace(/\s*`{3}$/i, "");
          const result = ChapterNotesContentSchema.safeParse(JSON.parse(cleaned));
          if (!result.success) { lastError = "AI output failed notes quality/schema validation."; continue; }
          parsedContent = result.data;
          break;
        } catch (error) {
          lastError = error instanceof Error ? error.message : "AI generation failed.";
        }
      }
      if (!parsedContent) return json({ ok: false, error: "Could not generate validated notes. " + lastError }, 502);
      try {
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        let latest = supabaseAdmin.from("chapter_notes").select("content_version")
          .eq("exam", q.exam).eq("subject", q.subject).eq("chapter", q.chapter).eq("language", q.language);
        latest = q.board === null ? latest.is("board", null) : latest.eq("board", q.board);
        latest = q.classLevel === null ? latest.is("class_level", null) : latest.eq("class_level", q.classLevel);
        latest = q.stream === null ? latest.is("stream", null) : latest.eq("stream", q.stream);
        const { data: prior, error: readError } = await latest.order("content_version", { ascending: false }).limit(1).maybeSingle();
        if (readError) throw readError;
        const { data, error } = await supabaseAdmin.from("chapter_notes").insert({
          exam: q.exam, board: q.board, class_level: q.classLevel, stream: q.stream,
          subject: q.subject, chapter: q.chapter, language: q.language,
          status: "needs_review", content: parsedContent, content_version: (prior?.content_version ?? 0) + 1,
        }).select("id, status, content_version").single();
        if (error) throw error;
        return json({ ok: true, note: data, message: "Generated and saved for owner review. Not published to students." }, 201);
      } catch (error) {
        console.error("[notes-generate] Supabase save failed:", error);
        return json({ ok: false, error: "Notes were generated but could not be saved to the review queue." }, 503);
      }
    },
  } },
});
