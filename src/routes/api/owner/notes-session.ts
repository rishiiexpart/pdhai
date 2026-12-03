import { createFileRoute } from "@tanstack/react-router";
import type { EnvLike } from "@/lib/ai/providers";
import { noteOwnerFailure, ownerFailuresLeft, ownerLocked, ownerPinSource } from "@/lib/owner/auth.server";
import { clearNotesAdminCookie, createNotesAdminSession, isSameOriginRequest, notesAdminCookie, readCookie, verifyNotesAdminSession } from "@/lib/owner/notes-session.server";

const env = process.env as unknown as EnvLike;
const HEADERS = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "Pragma": "no-cache" };
const json = (body: unknown, status: number, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { ...HEADERS, ...extra } });
const secure = (request: Request) => new URL(request.url).protocol === "https:";

export const Route = createFileRoute("/api/owner/notes-session")({
  server: { handlers: {
    GET: async ({ request }) => json({ ok: verifyNotesAdminSession(readCookie(request), env) }, 200),
    POST: async ({ request }) => {
      if (!isSameOriginRequest(request)) return json({ ok: false, error: "Same-origin request required." }, 403);
      if (ownerPinSource(env) === "missing" || !env["OWNER_SESSION_SECRET"]) return json({ ok: false, error: "Configure OWNER_PIN and OWNER_SESSION_SECRET in server secrets." }, 503);
      if (ownerLocked()) return json({ ok: false, error: "Too many incorrect PIN attempts. Try again later." }, 429);
      let body: { pin?: unknown } = {};
      try { body = await request.json(); } catch { return json({ ok: false, error: "Invalid request." }, 400); }
      const token = createNotesAdminSession(body.pin, env);
      if (!token) {
        noteOwnerFailure();
        return json({ ok: false, error: "Incorrect owner PIN.", attemptsLeft: ownerFailuresLeft() }, 401);
      }
      return json({ ok: true, expiresIn: 8 * 60 * 60 }, 200, { "Set-Cookie": notesAdminCookie(token, secure(request)) });
    },
    DELETE: async ({ request }) => {
      if (!isSameOriginRequest(request)) return json({ ok: false, error: "Same-origin request required." }, 403);
      return json({ ok: true }, 200, { "Set-Cookie": clearNotesAdminCookie(secure(request)) });
    },
  } },
});
