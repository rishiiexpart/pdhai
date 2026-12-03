import { describe, expect, it } from "vitest";
import { rishiProviderEnv } from "@/lib/ai/dpp-runner.server";

describe("Rishi provider credentials", () => {
  it("maps Rishi-only provider secrets to the isolated DPP router", () => {
    expect(rishiProviderEnv({
      RISHI_GROQ_API_KEYS: "groq-one,groq-two",
      RISHI_GEMINI_API_KEY: "gemini-one",
      RISHI_OPENROUTER_TEXT_MODELS: "model-a,model-b",
    })).toEqual({
      GROQ_API_KEYS: "groq-one,groq-two",
      GEMINI_API_KEY: "gemini-one",
      OPENROUTER_TEXT_MODELS: "model-a,model-b",
    });
  });

  it("never falls back to Mimi or legacy unprefixed credentials", () => {
    expect(rishiProviderEnv({
      GROQ_API_KEY: "mimi-groq",
      GEMINI_API_KEYS: "mimi-gemini-1,mimi-gemini-2",
      OPENROUTER_API_KEY: "mimi-openrouter",
    })).toEqual({});
  });

  it("ignores unsupported and empty secret values", () => {
    expect(rishiProviderEnv({
      RISHI_CUSTOM_API_KEY: "not-a-supported-provider",
      RISHI_GROQ_API_KEYS: " ",
    })).toEqual({});
  });
});
