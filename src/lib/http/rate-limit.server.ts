/**
 * Best-effort per-instance rate limiting for public AI endpoints.
 *
 * Production must also enforce a distributed limit at the edge/shared store: this map is
 * intentionally process-local and cannot coordinate multiple serverless instances.
 * Only proxy-provided client IP headers are used; when neither is present, the edge layer
 * is responsible for abuse controls and this helper fails open for local development.
 */
type Policy = { scope: string; limit: number; windowMs: number };
type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();
const MAX_BUCKETS = 10_000;

export function enforceRateLimit(request: Request, policy: Policy, now = Date.now()): Response | null {
  const ip = request.headers.get("cf-connecting-ip")?.trim() || request.headers.get("x-real-ip")?.trim();
  if (!ip) return null;

  const key = `${policy.scope}:${ip}`;
  let bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    bucket = { count: 0, resetAt: now + policy.windowMs };
    buckets.set(key, bucket);
  }

  if (bucket.count >= policy.limit) {
    const retryAfter = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
    return Response.json(
      { error: "Too many requests. Please wait a moment and try again." },
      { status: 429, headers: { "Cache-Control": "no-store", "Retry-After": String(retryAfter) } },
    );
  }

  bucket.count++;
  if (buckets.size > MAX_BUCKETS) {
    for (const [entryKey, entry] of buckets) {
      if (entry.resetAt <= now) buckets.delete(entryKey);
      if (buckets.size <= MAX_BUCKETS) break;
    }
    while (buckets.size > MAX_BUCKETS) {
      const oldest = buckets.keys().next().value;
      if (oldest === undefined) break;
      buckets.delete(oldest);
    }
  }
  return null;
}

/** Test seam. */
export function resetRateLimits(): void {
  buckets.clear();
}
