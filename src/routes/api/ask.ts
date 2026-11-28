import { createFileRoute } from "@tanstack/react-router";
import type { ModelMessage, UserContent } from "ai";
import { createOpenRouterCall } from "@/lib/ai/openrouter.server";

type AskBody = {
  messages?: { role: "user" | "assistant"; content: string }[];
  lang?: string;
  chapter?: string;
  file?: { dataUrl: string; mediaType: string; name: string } | null;
};

const MAX_FILE_CHARS = 11_000_000; // ~8MB file as base64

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
          return new Response("File bahut badi hai (max 8MB).", { status: 400 });
        if (file && !/^(image\/(png|jpe?g|webp|gif)|application\/pdf)$/.test(file.mediaType))
          return new Response("Sirf image ya PDF upload karein.", { status: 400 });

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

        const hinglish = body.lang === "hinglish";
        const chapter = typeof body.chapter === "string" && body.chapter ? ` The student is studying the chapter "${body.chapter.slice(0, 100)}".` : "";
        const instructions = `You are Mimi, a warm, patient AI teacher inside PadhAI, an app for Indian students preparing for Class 10/12 Boards, JEE and NEET.${chapter}
Solve doubts step by step: state the concept/formula, list the given data, solve, then give the final answer with units. Keep it short and exam-focused.
Reply in ${hinglish ? "Hinglish (Hindi written in Roman script mixed with English)" : "simple English"}.
Write plain text only: no markdown symbols like ** or #. Use "Step 1:", "Step 2:" lines. Write formulas in plain text (e.g. F = m x a, v^2 = u^2 + 2as).
If a question is not about studies, gently bring the student back to studying.`;

        const call = await createOpenRouterCall(request, messages, instructions);
        if (call instanceof Response) return call;
        return call.toTextStreamResponse({ headers: { "Cache-Control": "no-cache, no-transform" } });
      },
    },
  },
});
