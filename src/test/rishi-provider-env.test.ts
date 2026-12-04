import { describe, expect, it } from "vitest";
import { rishiProviderEnv } from "@/lib/ai/dpp-runner.server";

describe("Rishi provider credentials", () => {
  it("maps Rishi-only provider secrets to the isolated DPP router", () => {
    expect(rishiProviderEnv({
      RISHI_GROQ_API_KEYS: "groq-one,groq-two",
      RISHI_GEMINI_API_KEY: "gemini-one",
      RISHI_OPENROUTER_TEXT_MODELS: "model-a,model-b",
      RISHI_OPENAI_ENABLED: "false",
      RISHI_ALLOW_PAID_API: "false",
      RISHI_OPENAI_TEXT_MODELS: "owner-selected-model",
    })).toEqual({
      GROQ_API_KEYS: "groq-one,groq-two",
      GEMINI_API_KEY: "gemini-one",
      OPENROUTER_TEXT_MODELS: "model-a,model-b",
      OPENAI_ENABLED: "false",
      ALLOW_PAID_API: "false",
      OPENAI_TEXT_MODELS: "owner-selected-model",
    });
  });

  it("maps OpenAI switches without enabling paid usage", () => {
    expect(rishiProviderEnv({ RISHI_OPENAI_API_KEY: "owner-key", RISHI_OPENAI_ENABLED: "false", RISHI_ALLOW_PAID_API: "false" })).toEqual({ OPENAI_API_KEY: "owner-key", OPENAI_ENABLED: "false", ALLOW_PAID_API: "false" });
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
