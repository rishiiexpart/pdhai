import { describe, expect, it } from "vitest";
import {
  freeRequestBody,
  hasImageContent,
  modelPlan,
  modelPlanForTask,
  OPENROUTER_BASE_URL,
  OPENROUTER_MODEL,
  openRouterError,
  parseTask,
  TASKS,
  TEXT_MODELS,
  VISION_MODELS,
} from "@/lib/ai/openrouter-config";

describe("OpenRouter free-only requests", () => {
  it("calls OpenRouter rather than the Lovable gateway", () => {
    expect(OPENROUTER_BASE_URL).toBe("https://openrouter.ai/api/v1");
  });
  it("routes to the live free router first, with a named vision fallback", () => {
    expect(OPENROUTER_MODEL).toBe("openrouter/free");
    expect(JSON.parse(freeRequestBody('{"model":"paid/model"}')).model).toBe("openrouter/free");
    expect(JSON.parse(freeRequestBody('{"model":"paid/model"}', VISION_MODELS[1]!)).model).toBe(VISION_MODELS[1]);
  });
  it("keeps every planned model free and ordered with vision first", () => {
    const plan = modelPlan(true);
    expect(plan).toEqual([...VISION_MODELS]);
    expect(plan[0]).toBe("openrouter/free");
    expect(modelPlan(false)).toEqual([...TEXT_MODELS]);
    for (const model of [...VISION_MODELS, ...TEXT_MODELS])
      expect(model === "openrouter/free" || model.endsWith(":free")).toBe(true);
  });
  it("detects image parts so the vision plan is used", () => {
    expect(hasImageContent([{ content: [{ type: "text", text: "hi" }] }])).toBe(false);
    expect(hasImageContent([{ content: [{ type: "text", text: "hi" }, { type: "image", image: "x" }] }])).toBe(true);
  });
  it("never permits a paid prompt or completion provider", () => {
    const body = JSON.parse(freeRequestBody('{"messages":[],"provider":{"max_price":{"prompt":10,"completion":10}}}'));
    expect(body.provider.max_price).toEqual({ prompt: 0, completion: 0 });
    expect(body.provider.sort).toBe("throughput");
  });
  it("reports free quota exhaustion without a paid fallback", () => {
    expect(openRouterError(402)).toContain("Paid model use nahi hua");
    expect(openRouterError(429)).toContain("free limit");
  });
});
