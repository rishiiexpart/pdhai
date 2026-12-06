import type { ModelMessage, UserContent } from "ai";
import { modelOf, routeModelCall } from "../src/lib/ai/model-router";
import { isHindiQuestion } from "../src/lib/ai/language";
import { buildSystemPrompt, isBlockedRequest, parseMode, refusalMessage, sanitizeChapter } from "../src/lib/ai/study-agent";
import { busyMessageFor, busyTextResponse } from "../src/lib/ai/student-messages";

type AskMessage = { role: "user" | "assistant"; content: string };
type AskBody = {
  messages: AskMessage[];
  lang?: string;
  chapter?: string;
  mode?: string;
  file?: { dataUrl: string; mediaType: string; name: string } | null;
};

const MAX_FILE_CHARS = 11_000_000;
const MAX_BODY_BYTES = 12_000_000;
const MAX_MESSAGES = 100;
const ALLOWED_FILE_TYPES = /^(image\/(png|jpe?g|webp|gif)|application\/pdf)$/;
const PROVIDER_ORDER = ["openrouter", "gemini"] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function readJsonObject(request: Request): Promise<Record<string, unknown> | Response> {
  const declaredLength = request.headers.get("content-length");
  if (declaredLength && /^\d+$/.test(declaredLength) && Number(declaredLength) > MAX_BODY_BYTES) {
    return new Response("Request body is too large.", { status: 413 });
  }
  let raw: string;
  try {
    raw = await request.text();
  } catch {
    return new Response("Invalid request body.", { status: 400 });
  }
  if (new TextEncoder().encode(raw).byteLength > MAX_BODY_BYTES) {
    return new Response("Request body is too large.", { status: 413 });
  }
  try {
    const value: unknown = JSON.parse(raw);
    return isRecord(value) ? value : new Response("Request body must be a JSON object.", { status: 400 });
  } catch {
    return new Response("Invalid JSON request.", { status: 400 });
  }
}

function parseAskBody(value: Record<string, unknown>): AskBody | null {
  if (!Array.isArray(value.messages) || value.messages.length < 1 || value.messages.length > MAX_MESSAGES) return null;
  const messages: AskMessage[] = [];
  for (const item of value.messages) {
    if (!isRecord(item) || (item.role !== "user" && item.role !== "assistant")) return null;
    if (typeof item.content !== "string" || item.content.length > 4000) return null;
    messages.push({ role: item.role, content: item.content });
  }
  if (messages.at(-1)?.role !== "user") return null;
  if (value.lang !== undefined && (typeof value.lang !== "string" || value.lang.length > 30)) return null;
  if (value.mode !== undefined && (typeof value.mode !== "string" || value.mode.length > 40)) return null;
  if (value.chapter !== undefined && (typeof value.chapter !== "string" || value.chapter.length > 200)) return null;

  let file: AskBody["file"];
  if (value.file === null || value.file === undefined) {
    file = null;
  } else {
    if (!isRecord(value.file)) return null;
    const { dataUrl, mediaType, name } = value.file;
    if (typeof dataUrl !== "string" || dataUrl.length > MAX_FILE_CHARS) return null;
    if (typeof mediaType !== "string" || !ALLOWED_FILE_TYPES.test(mediaType)) return null;
    if (typeof name !== "string" || name.length > 255) return null;
    if (!dataUrl.startsWith(`data:${mediaType};base64,`) || !/^data:[^,]+;base64,[A-Za-z0-9+/=\\r\\n]+$/.test(dataUrl)) return null;
    file = { dataUrl, mediaType, name };
  }
  return {
    messages,
    ...(typeof value.lang === "string" ? { lang: value.lang } : {}),
    ...(typeof value.chapter === "string" ? { chapter: value.chapter } : {}),
    ...(typeof value.mode === "string" ? { mode: value.mode } : {}),
    file,
  };
}

const rateBuckets = new Map<string, { count: number; resetAt: number }>();
function enforceRateLimit(request: Request): Response | null {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const ip = forwarded || request.headers.get("cf-connecting-ip")?.trim() || request.headers.get("x-real-ip")?.trim();
  if (!ip) return null;
  const now = Date.now();
  const key = `mimi-ask:${ip}`;
  let bucket = rateBuckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    bucket = { count: 0, resetAt: now + 60_000 };
    rateBuckets.set(key, bucket);
  }
  if (bucket.count >= 30) {
    return new Response("Too many questions at once. Try again in a minute.", {
      status: 429,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Retry-After": String(Math.max(1, Math.ceil((bucket.resetAt - now) / 1000))) },
    });
  }
  bucket.count++;
  return null;
}

async function handleAsk(request: Request): Promise<Response> {
  const limited = enforceRateLimit(request);
  if (limited) return limited;

  const parsed = await readJsonObject(request);
  if (parsed instanceof Response) return parsed;
  const body = parseAskBody(parsed);
  if (!body) return new Response("Invalid request fields or missing question.", { status: 400 });

  const history = body.messages.slice(-20);
  const lastMessage = history.at(-1);
  if (!lastMessage) return new Response("Missing question.", { status: 400 });
  const last = lastMessage.content;
  const messages: ModelMessage[] = history.slice(0, -1).map((m) =>
    m.role === "user" ? { role: "user", content: m.content } : { role: "assistant", content: m.content },
  );
  const content: UserContent = [{ type: "text", text: last }];
  if (body.file) {
    const data = body.file.dataUrl.split(",")[1] ?? "";
    content.push(
      body.file.mediaType.startsWith("image/")
        ? { type: "image", image: data, mediaType: body.file.mediaType }
        : { type: "file", data, mediaType: body.file.mediaType, filename: body.file.name.slice(0, 100) },
    );
  }
  messages.push({ role: "user", content });

  const hinglish = body.lang === "hinglish" || isHindiQuestion(last);
  if (history.some((m) => m.role === "user" && isBlockedRequest(m.content)) || isBlockedRequest(last)) {
    return new Response(refusalMessage(hinglish), {
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-cache, no-transform" },
    });
  }

  const mode = parseMode(body.mode);
  const instructions = buildSystemPrompt({ mode, hinglish, chapter: sanitizeChapter(body.chapter) });
  try {
    const call = await routeModelCall(request, messages, instructions, { task: "mimi_chat", providerOrder: PROVIDER_ORDER });
    if (call instanceof Response) return busyTextResponse(busyMessageFor(last, String(mode)));
    return call.toTextStreamResponse({
      headers: { "Cache-Control": "no-cache, no-transform", "X-Mimi-Model": modelOf(call) },
    });
  } catch {
    return busyTextResponse(busyMessageFor(last, String(mode)));
  }
}

export const config = {
  api: { bodyParser: { sizeLimit: "12mb" } },
  maxDuration: 60,
};

export default async function handler(req: any, res: any) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    res.status(405).send("Method not allowed.");
    return;
  }

  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers ?? {})) {
    if (typeof value === "string") headers.set(key, value);
    else if (Array.isArray(value)) headers.set(key, value.join(", "));
  }
  const rawBody = typeof req.body === "string" ? req.body : JSON.stringify(req.body ?? {});
  const request = new Request("https://padhai.invalid/api/ask", { method: "POST", headers, body: rawBody });
  const response = await handleAsk(request);

  res.statusCode = response.status;
  response.headers.forEach((value, key) => res.setHeader(key, value));
  if (!response.body) {
    res.end();
    return;
  }
  const reader = response.body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      res.write(value);
    }
  } finally {
    res.end();
  }
}
