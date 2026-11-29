import { createFileRoute } from "@tanstack/react-router";
import type { ModelMessage, UserContent } from "ai";
import { createOpenRouterCall } from "@/lib/ai/openrouter.server";
import { buildDppAnalysisPrompt, buildDppExtractPrompt, buildDppSolvePrompt } from "@/lib/ai/dpp-agent";
import { extractJson, normalizeAnalysis, normalizeBatch, normalizeSolutions } from "@/lib/dpp/schema";

const MAX_IMAGE_CHARS = 4_500_000;
const IMAGE_PATTERN = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const CALL_OPTIONS = { maxOutputTokens: 9000, timeoutMs: 150_000 };

type DppBody = { mode?: string; images?: unknown; summary?: unknown };

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

const plain = (text: string, status: number) => new Response(text, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });

function readImages(value: unknown, max: number): string[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > max) return null;
  const images = value.filter((v): v is string => typeof v === "string" && v.length < MAX_IMAGE_CHARS && IMAGE_PATTERN.test(v));
  return images.length === value.length ? images : null;
}

function imageContent(text: string, images: string[]): ModelMessage[] {
  const content: UserContent = [{ type: "text", text }];
  for (const dataUrl of images) {
    const mediaType = dataUrl.slice(5, dataUrl.indexOf(";"));
    content.push({ type: "image", image: dataUrl.split(",")[1] ?? "", mediaType });
  }
  return [{ role: "user", content }];
}

const BAD_REPLY = "Mimi ka jawab samajh nahi aaya. Dobara try karein.";

export const Route = createFileRoute("/api/dpp")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let body: DppBody;
        try {
          body = await request.json();
        } catch {
          return plain("Invalid request.", 400);
        }

        if (body.mode === "extract") {
          const images = readImages(body.images, 4);
          if (!images) return plain("Pages ki images sahi nahi hain (max 4 pages ek saath).", 400);
          const messages = imageContent(`Attached: ${images.length} page image(s), indexes 0 to ${images.length - 1}. Return the JSON object.`, images);
          const call = await createOpenRouterCall(request, messages, buildDppExtractPrompt(), CALL_OPTIONS);
          if (call instanceof Response) return call;
          const batch = normalizeBatch(extractJson(await call.text), images.length);
          if (!batch) return plain(BAD_REPLY, 502);
          return json({ data: batch });
        }

        if (body.mode === "solve") {
          const images = readImages(body.images, 3);
          if (!images) return plain("Question images sahi nahi hain (max 3 ek saath).", 400);
          const messages = imageContent(`Attached: ${images.length} question image(s), indexes 0 to ${images.length - 1}. Return the JSON object.`, images);
          const call = await createOpenRouterCall(request, messages, buildDppSolvePrompt(), CALL_OPTIONS);
          if (call instanceof Response) return call;
          const solutions = normalizeSolutions(extractJson(await call.text));
          if (!solutions) return plain(BAD_REPLY, 502);
          return json({ data: solutions });
        }

        if (body.mode === "analysis") {
          const summary = JSON.stringify(body.summary ?? null);
          if (!body.summary || summary.length > 20_000) return plain("Attempt summary sahi nahi hai.", 400);
          const messages: ModelMessage[] = [{ role: "user", content: `Attempt summary JSON:\n${summary}` }];
          const call = await createOpenRouterCall(request, messages, buildDppAnalysisPrompt(), { maxOutputTokens: 3000, timeoutMs: 90_000 });
          if (call instanceof Response) return call;
          const analysis = normalizeAnalysis(extractJson(await call.text));
          if (!analysis) return plain(BAD_REPLY, 502);
          return json({ data: analysis });
        }

        return plain("Unknown mode.", 400);
      },
    },
  },
});
