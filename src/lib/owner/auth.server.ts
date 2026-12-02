import { timingSafeEqual } from "node:crypto";
import type { EnvLike } from "../ai/providers";

/**
 * Owner PIN check for the `/owner` diagnostics panel.
 *
 * The PIN is verified on the server only. A PIN kept in the browser is a convenience for
 * re-opening the panel, never an authority: every request carries it to this check.
 */

export const DEFAULT_OWNER_PIN = "8492";

/** Brute-force guard: a 4-digit PIN is only 10,000 guesses, so wrong tries are throttled. */
const MAX_FAILURES = 12;
const LOCK_MS = 5 * 60_000;
let failures: number[] = [];

export function ownerPin(env: EnvLike): string {
  const configured = (env["OWNER_PIN"] ?? "").trim();
  return configured || DEFAULT_OWNER_PIN;
}

export function ownerPinSource(env: EnvLike): "OWNER_PIN" | "default" {
  return (env["OWNER_PIN"] ?? "").trim() ? "OWNER_PIN" : "default";
}

export function checkOwnerPin(input: unknown, env: EnvLike): boolean {
  if (typeof input !== "string") return false;
  const pin = input.trim();
  if (!pin) return false;
  const expected = ownerPin(env);
  // Compare equal-length buffers only; timingSafeEqual throws on a length mismatch.
  const left = Buffer.from(pin, "utf8");
  const right = Buffer.from(expected, "utf8");
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export function ownerLocked(now: number = Date.now()): boolean {
  failures = failures.filter((at) => now - at < LOCK_MS);
  return failures.length >= MAX_FAILURES;
}

export function noteOwnerFailure(now: number = Date.now()): void {
  failures = failures.filter((at) => now - at < LOCK_MS);
  failures.push(now);
}

export function ownerFailuresLeft(now: number = Date.now()): number {
  const recent = failures.filter((at) => now - at < LOCK_MS);
  return Math.max(0, MAX_FAILURES - recent.length);
}

/** Test seam. */
export function resetOwnerAuth(): void {
  failures = [];
}
