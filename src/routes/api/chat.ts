import { createFileRoute } from "@tanstack/react-router";
import { convertToModelMessages, type UIMessage } from "ai";
import { createOpenRouterCall } from "@/lib/ai/openrouter.server";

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
        const messages = await convertToModelMessages(body.messages.slice(-30));
        const call = await createOpenRouterCall(request, messages, INSTRUCTIONS);
        if (call instanceof Response) return call;
        return call.toUIMessageStreamResponse({ onError: () => "OpenRouter abhi jawab nahi de pa raha. Dobara try karein." });
      },
    },
  },
});
