import { createHmac, timingSafeEqual } from "node:crypto";
import type { EnvLike } from "../ai/providers";
import { checkOwnerPin } from "./auth.server";

export const NOTES_ADMIN_COOKIE = "padhai_notes_admin";
const SESSION_TTL_SECONDS = 8 * 60 * 60;
const COOKIE_PATH = "/api/owner/notes";

function sessionSecret(env: EnvLike): string {
  return (env["OWNER_SESSION_SECRET"] ?? "").trim();
}

function signature(value: string, secret: string): string {
  return createHmac("sha256", secret).update(value).digest("base64url");
}

export function createNotesAdminSession(pin: unknown, env: EnvLike, now = Date.now()): string | null {
  const secret = sessionSecret(env);
  if (!secret || !checkOwnerPin(pin, env)) return null;
  const payload = Buffer.from(JSON.stringify({ v: 1, exp: Math.floor(now / 1000) + SESSION_TTL_SECONDS })).toString("base64url");
  return `${payload}.${signature(payload, secret)}`;
}

export function verifyNotesAdminSession(token: string | null | undefined, env: EnvLike, now = Date.now()): boolean {
  const secret = sessionSecret(env);
  if (!secret || !token || token.length > 1024) return false;
  const [payload, supplied, extra] = token.split(".");
  if (!payload || !supplied || extra !== undefined) return false;
  const expected = signature(payload, secret);
  const a = Buffer.from(supplied);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return false;
  try {
    const decoded = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { v?: unknown; exp?: unknown };
    return decoded.v === 1 && typeof decoded.exp === "number" && Number.isInteger(decoded.exp) && decoded.exp > Math.floor(now / 1000);
  } catch {
    return false;
  }
}

export function notesAdminCookie(token: string, secure: boolean): string {
  return `${NOTES_ADMIN_COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=${COOKIE_PATH}; Max-Age=${SESSION_TTL_SECONDS}${secure ? "; Secure" : ""}`;
}

export function clearNotesAdminCookie(secure: boolean): string {
  return `${NOTES_ADMIN_COOKIE}=; HttpOnly; SameSite=Strict; Path=${COOKIE_PATH}; Max-Age=0${secure ? "; Secure" : ""}`;
}

export function readCookie(request: Request, name = NOTES_ADMIN_COOKIE): string | null {
  const cookie = request.headers.get("cookie") ?? "";
  for (const item of cookie.split(";")) {
    const index = item.indexOf("=");
    if (index < 0 || item.slice(0, index).trim() !== name) continue;
    return item.slice(index + 1).trim() || null;
  }
  return null;
}

/** Reject cross-site browser writes. SameSite cookies provide a second independent guard. */
export function isSameOriginRequest(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}
