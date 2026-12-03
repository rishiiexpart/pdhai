import { afterEach, describe, expect, it } from "vitest";
import { enforceRateLimit, resetRateLimits } from "@/lib/http/rate-limit.server";

describe("enforceRateLimit", () => {
  afterEach(() => resetRateLimits());

  it("allows requests within the window and rejects excess requests", () => {
    const request = new Request("https://example.test/api/ask", {
      headers: { "cf-connecting-ip": "203.0.113.10" },
    });
    const policy = { scope: "ask", limit: 2, windowMs: 60_000 };
    expect(enforceRateLimit(request, policy, 1_000)).toBeNull();
    expect(enforceRateLimit(request, policy, 2_000)).toBeNull();
    const blocked = enforceRateLimit(request, policy, 3_000);
    expect(blocked?.status).toBe(429);
    expect(blocked?.headers.get("retry-after")).toBe("58");
  });

  it("isolates scopes and client IPs", () => {
    const a = new Request("https://example.test", { headers: { "cf-connecting-ip": "203.0.113.1" } });
    const b = new Request("https://example.test", { headers: { "cf-connecting-ip": "203.0.113.2" } });
    const policy = { scope: "ask", limit: 1, windowMs: 60_000 };
    expect(enforceRateLimit(a, policy, 1_000)).toBeNull();
    expect(enforceRateLimit(a, policy, 1_001)?.status).toBe(429);
    expect(enforceRateLimit(b, policy, 1_001)).toBeNull();
    expect(enforceRateLimit(a, { ...policy, scope: "chat" }, 1_001)).toBeNull();
  });

  it("fails open when the trusted proxy does not provide a client IP", () => {
    const request = new Request("https://example.test");
    expect(enforceRateLimit(request, { scope: "ask", limit: 1, windowMs: 1000 })).toBeNull();
  });
});
