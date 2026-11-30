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

describe("Per-task model switching", () => {
  it("gives every task a free-only chain with the free router as catch-all", () => {
    for (const task of TASKS) {
      const plan = modelPlanForTask(task);
      expect(plan.length).toBeGreaterThan(0);
      expect(plan).toContain("openrouter/free");
      for (const model of plan) expect(model === "openrouter/free" || model.endsWith(":free")).toBe(true);
    }
    // Page photos: the router leads so a vision-capable free model is chosen for the pages.
    expect(modelPlanForTask("dpp")[0]).toBe("openrouter/free");
  });

  it("selects a different primary model for each task", () => {
    const primaries = TASKS.map((task) => modelPlanForTask(task)[0]);
    expect(new Set(primaries).size).toBe(TASKS.length);
    expect(modelPlanForTask("qa")[0]).toBe("google/gemma-4-31b-it:free");
    expect(modelPlanForTask("slides")[0]).toBe("nvidia/nemotron-3.5-lightning:free");
  });

  it("falls back to the doubt-solving chain for unknown task names", () => {
    expect(modelPlanForTask("admin")).toEqual(modelPlanForTask("qa"));
    expect(parseTask(undefined)).toBe("qa");
    expect(parseTask("dpp")).toBe("dpp");
  });
});
