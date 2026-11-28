import { describe, expect, it } from "vitest";
import { freeRequestBody, OPENROUTER_BASE_URL, OPENROUTER_MODEL, openRouterError } from "@/lib/ai/openrouter-config";

describe("OpenRouter free-only requests", () => {
  it("calls OpenRouter rather than the Lovable gateway", () => {
    expect(OPENROUTER_BASE_URL).toBe("https://openrouter.ai/api/v1");
  });
  it("always selects the free router", () => {
    expect(OPENROUTER_MODEL).toBe("openrouter/free");
    expect(JSON.parse(freeRequestBody('{"model":"paid/model"}')).model).toBe("openrouter/free");
  });
  it("never permits a paid prompt or completion provider", () => {
    const body = JSON.parse(freeRequestBody('{"messages":[],"provider":{"max_price":{"prompt":10,"completion":10}}}'));
    expect(body.provider.max_price).toEqual({ prompt: 0, completion: 0 });
  });
  it("reports free quota exhaustion without a paid fallback", () => {
    expect(openRouterError(402)).toContain("Paid model use nahi hua");
    expect(openRouterError(429)).toContain("free limit");
  });
});