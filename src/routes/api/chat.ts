import { createFileRoute } from "@tanstack/react-router";
import { convertToModelMessages, type UIMessage } from "ai";
import { routeModelCall } from "@/lib/ai/model-router";
import { isHindiQuestion } from "@/lib/ai/language";
import { BUSY_DOUBT_MESSAGE, busyJsonResponse, busyMessageFor } from "@/lib/ai/student-messages";
import { isRecord, readJsonObject } from "@/lib/http/request-validation";
import { enforceRateLimit } from "@/lib/http/rate-limit.server";

const INSTRUCTIONS =
  "You are Mimi, a friendly, concise AI assistant embedded in a website. Answer clearly, use short paragraphs and markdown lists when helpful.";
const MAX_BODY_BYTES = 1_000_000;
const MAX_MESSAGES = 100;
const MAX_PARTS_PER_MESSAGE = 100;
const MAX_TOTAL_TEXT = 120_000;

function validMessages(value: unknown): value is UIMessage[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > MAX_MESSAGES) return false;
  let totalText = 0;
  for (const message of value) {
    if (!isRecord(message) || (message["role"] !== "user" && message["role"] !== "assistant")) return false;
    if (!Array.isArray(message["parts"]) || message["parts"].length > MAX_PARTS_PER_MESSAGE) return false;
    for (const part of message["parts"]) {
      if (!isRecord(part) || typeof part["type"] !== "string") return false;
      if (part["type"] === "text") {
        if (typeof part["text"] !== "string") return false;
        totalText += part["text"].length;
        if (totalText > MAX_TOTAL_TEXT) return false;
      }
    }
  }
  return value.some((message) => isRecord(message) && message["role"] === "user");
}

export const Route = createFileRoute("/api/chat")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const limited = enforceRateLimit(request, { scope: "mimi-chat", limit: 30, windowMs: 60_000 });
        if (limited) return limited;
        const parsed = await readJsonObject(request, MAX_BODY_BYTES);
        if (!parsed.ok) return Response.json({ error: parsed.error }, { status: parsed.status });
        if (!validMessages(parsed.value["messages"])) {
          return Response.json({ error: "Messages are missing or invalid." }, { status: 400 });
        }
        const history = parsed.value["messages"].slice(-30);
        const latestUser = [...history].reverse().find((message) => message.role === "user");
        const latestText = latestUser?.parts
          .map((part) => (part.type === "text" ? part.text : ""))
          .join(" ") ?? "";
        const language = isHindiQuestion(latestText)
          ? "Reply naturally in Hinglish (Hindi in Roman script mixed with English), matching the student's Hindi/Hinglish question."
          : "Reply entirely in clear, simple English.";

        let messages: Awaited<ReturnType<typeof convertToModelMessages>>;
        try {
          messages = await convertToModelMessages(history);
        } catch {
          return Response.json({ error: "The message format could not be processed." }, { status: 400 });
        }
        try {
          const call = await routeModelCall(request, messages, `${INSTRUCTIONS}\n${language}`, { task: "mimi_chat" });
          if (call instanceof Response) return busyJsonResponse(busyMessageFor(latestText));
          return call.toUIMessageStreamResponse({
            onError: () => BUSY_DOUBT_MESSAGE,
          });
        } catch {
          return busyJsonResponse(busyMessageFor(latestText));
        }
      },
    },
  },
});
