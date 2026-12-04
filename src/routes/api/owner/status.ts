import { createFileRoute } from "@tanstack/react-router";
import type { EnvLike } from "@/lib/ai/providers";
import { checkOwnerPin, noteOwnerFailure, ownerFailuresLeft, ownerLocked, ownerPinSource } from "@/lib/owner/auth.server";
import { pingAllKeys } from "@/lib/owner/ping.server";
import { buildOwnerStatus } from "@/lib/owner/status";
import { createNotesAdminSession, notesAdminCookie, isSameOriginRequest } from "@/lib/owner/notes-session.server";

/**
 * Owner diagnostics endpoint. Every response is `no-store` and requires the PIN; keys are
 * reported as masked fingerprints only.
 */

const env = process.env as unknown as EnvLike;

const HEADERS = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" };

function json(payload: unknown, status: number): Response {
  return new Response(JSON.stringify(payload), { status, headers: HEADERS });
}

export const Route = createFileRoute("/api/owner/status")({
  server: {
    handlers: {
      GET: async ({ request }) => respond(request, request.headers.get("x-owner-pin") ?? "", false),
      POST: async ({ request }) => {
        let body: { pin?: unknown; action?: unknown } | null = null;
        try {
          body = await request.json();
        } catch {
          body = null;
        }
        const pin = typeof body?.pin === "string" ? body.pin : (request.headers.get("x-owner-pin") ?? "");
        return respond(request, pin, body?.action === "ping");
      },
    },
  },
});

async function respond(request: Request, pin: string, ping: boolean): Promise<Response> {
  if (!isSameOriginRequest(request)) return json({ ok: false, error: "Same-origin request required." }, 403);
  if (ownerPinSource(env) === "missing") {
    return json({ ok: false, error: "Owner diagnostics are not configured. Set OWNER_PIN in the deployment secrets." }, 503);
  }
  if (ownerLocked()) {
    return json(
      { ok: false, error: "Too many incorrect PIN attempts. Please wait a few minutes and try again.", locked: true },
      429,
    );
  }
  if (!checkOwnerPin(pin, env)) {
    noteOwnerFailure();
    return json({ ok: false, error: "Incorrect owner PIN.", attemptsLeft: ownerFailuresLeft() }, 401);
  }

  const status = buildOwnerStatus(env);
  if (ping) status.pings = await pingAllKeys(env);
  const session = createNotesAdminSession(pin, env);
  if (!session) return json({ ok: false, error: "Owner notes session is not configured. Set OWNER_SESSION_SECRET." }, 503);
  const response = json({ ok: true, status }, 200);
  response.headers.append("Set-Cookie", notesAdminCookie(session, new URL(request.url).protocol === "https:"));
  return response;
}
