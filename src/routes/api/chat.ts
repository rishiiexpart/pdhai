import { createFileRoute } from "@tanstack/react-router";
import { convertToModelMessages, type UIMessage } from "ai";
import { createResponsesCall } from "@/lib/ai/responses";

const INSTRUCTIONS =
  "You are Mimi, a friendly, concise AI assistant embedded in a website. Answer clearly, use short paragraphs and markdown lists when helpful.";

export const Route = createFileRoute("/api/chat")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const apiKey = process.env["LOVABLE_API_KEY"];
        if (!apiKey) return Response.json({ error: "AI is not configured." }, { status: 500 });
        let body: { messages?: UIMessage[] };
        try {
          body = await request.json();
        } catch {
          return Response.json({ error: "Invalid request." }, { status: 400 });
        }
        if (!Array.isArray(body.messages)) return Response.json({ error: "Missing messages." }, { status: 400 });
        const messages = await convertToModelMessages(body.messages.slice(-30));
        return createResponsesCall(
          request,
          { baseURL: "https://ai.gateway.lovable.dev/v1", apiKey, model: "openai/gpt-6.1-sol" },
          messages,
          INSTRUCTIONS,
        ).response();
      },
    },
  },
});
