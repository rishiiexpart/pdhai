import { createFileRoute } from "@tanstack/react-router";
import { convertToModelMessages, type UIMessage } from "ai";
import { routeModelCall } from "@/lib/ai/model-router";
import { isHindiQuestion } from "@/lib/ai/language";
import { busyJsonResponse, busyMessageFor } from "@/lib/ai/student-messages";

const INSTRUCTIONS =
  "You are Mimi, a friendly, concise AI assistant embedded in a website. Answer clearly, use short paragraphs and markdown lists when helpful.";

export const Route = createFileRoute("/api/chat")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let body: { messages?: UIMessage[] };
        try {
          body = await request.json();
        } catch {
          return Response.json({ error: "Invalid request." }, { status: 400 });
        }
        if (!Array.isArray(body.messages)) return Response.json({ error: "Missing messages." }, { status: 400 });
        const history = body.messages.slice(-30);
        const latestUser = [...history].reverse().find((message) => message.role === "user");
        const latestText = latestUser?.parts
          .map((part) => (part.type === "text" ? part.text : ""))
          .join(" ") ?? "";
        const language = isHindiQuestion(latestText)
          ? "Reply naturally in Hinglish (Hindi in Roman script mixed with English), matching the student's Hindi/Hinglish question."
          : "Reply entirely in clear, simple English.";
        const messages = await convertToModelMessages(history);
        try {
          const call = await routeModelCall(request, messages, `${INSTRUCTIONS}\n${language}`, { task: "mimi_chat" });
          // Router exhausted every free model and key: a clean English line, never provider JSON.
          if (call instanceof Response) return busyJsonResponse(busyMessageFor(latestText));
          return call.toUIMessageStreamResponse({
            onError: () => "Mimi is a bit busy right now. Please try again in a moment! ✨",
          });
        } catch {
          return busyJsonResponse(busyMessageFor(latestText));
        }
      },
    },
  },
});
