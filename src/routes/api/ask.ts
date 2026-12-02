import { createFileRoute } from "@tanstack/react-router";
import type { ModelMessage, UserContent } from "ai";
import { modelOf, routeModelCall } from "@/lib/ai/model-router";
import { isHindiQuestion } from "@/lib/ai/language";
import { buildSystemPrompt, isBlockedRequest, parseMode, refusalMessage, sanitizeChapter } from "@/lib/ai/study-agent";
import { busyMessageFor, busyTextResponse } from "@/lib/ai/student-messages";

type AskBody = {
  messages?: { role: "user" | "assistant"; content: string }[];
  lang?: string;
  chapter?: string;
  mode?: string;
  file?: { dataUrl: string; mediaType: string; name: string } | null;
};

const MAX_FILE_CHARS = 11_000_000; // ~8MB file as base64

/**
 * Doubt solving, and also the lesson/slide flow: `mode` selects the prompt and the whole
 * student app talks to this route. OpenRouter is tried first, then Gemini key 1, 2, 3.
 */
const PROVIDER_ORDER = ["openrouter", "gemini"] as const;

export const Route = createFileRoute("/api/ask")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let body: AskBody;
        try {
          body = await request.json();
        } catch {
          return new Response("Invalid request.", { status: 400 });
        }
        const history = (body.messages ?? [])
          .filter((m) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
          .slice(-20)
          .map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }));
        if (!history.length || history.at(-1)?.role !== "user") return new Response("Missing question.", { status: 400 });

        const file = body.file;
        if (file && (typeof file.dataUrl !== "string" || file.dataUrl.length > MAX_FILE_CHARS))
          return new Response("File is too large (maximum 8 MB).", { status: 400 });
        if (file && !/^(image\/(png|jpe?g|webp|gif)|application\/pdf)$/.test(file.mediaType))
          return new Response("Only images and PDFs can be uploaded.", { status: 400 });

        const messages: ModelMessage[] = history.slice(0, -1).map((m) =>
          m.role === "user" ? { role: "user", content: m.content } : { role: "assistant", content: m.content },
        );
        const lastMessage = history.at(-1);
        if (!lastMessage) return new Response("Missing question.", { status: 400 });
        const last = lastMessage.content;
        const content: UserContent = [{ type: "text", text: last }];
        if (file) {
          const data = file.dataUrl.split(",")[1] ?? "";
          content.push(
            file.mediaType.startsWith("image/")
              ? { type: "image", image: data, mediaType: file.mediaType }
              : { type: "file", data, mediaType: file.mediaType, filename: file.name.slice(0, 100) },
          );
        }
        messages.push({ role: "user", content });

        // English is the default. Keep an explicit Hinglish preference, but switch
        // automatically when the latest question is written in Hindi/Hinglish.
        const hinglish = body.lang === "hinglish" || isHindiQuestion(last);
        if (history.some((m) => m.role === "user" && isBlockedRequest(m.content)) || isBlockedRequest(last)) {
          return new Response(refusalMessage(hinglish), { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-cache, no-transform" } });
        }
        const mode = parseMode(body.mode);
        const instructions = buildSystemPrompt({ mode, hinglish, chapter: sanitizeChapter(body.chapter) });

        try {
          const call = await routeModelCall(request, messages, instructions, {
            task: "mimi_chat",
            providerOrder: PROVIDER_ORDER,
          });
          // Every provider and key is exhausted or cooling down: a warm English line, so a
          // student never sees a status code, a quota error or provider JSON.
          if (call instanceof Response) return busyTextResponse(busyMessageFor(last, String(mode)));
          return call.toTextStreamResponse({
            headers: { "Cache-Control": "no-cache, no-transform", "X-Mimi-Model": modelOf(call) },
          });
        } catch {
          return busyTextResponse(busyMessageFor(last, String(mode)));
        }
      },
    },
  },
});
