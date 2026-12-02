import { timingSafeEqual } from "node:crypto";
import type { EnvLike } from "../ai/providers";

/**
 * Owner PIN check for the `/owner` diagnostics panel.
 *
 * The PIN is verified on the server only. There is deliberately no built-in fallback:
 * diagnostics stay locked until OWNER_PIN is configured in the deployment environment.
 */

/** Brute-force guard: wrong tries are throttled. */
const MAX_FAILURES = 12;
const LOCK_MS = 5 * 60_000;
let failures: number[] = [];

export function ownerPin(env: EnvLike): string {
  return (env["OWNER_PIN"] ?? "").trim();
}

export function ownerPinSource(env: EnvLike): "OWNER_PIN" | "missing" {
  return ownerPin(env) ? "OWNER_PIN" : "missing";
}

export function checkOwnerPin(input: unknown, env: EnvLike): boolean {
  if (typeof input !== "string") return false;
  const pin = input.trim();
  const expected = ownerPin(env);
  // Missing configuration must fail closed; never fall back to a public/default PIN.
  if (!pin || !expected) return false;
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
