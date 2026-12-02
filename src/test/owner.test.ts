import { beforeEach, describe, expect, it } from "vitest";
import { recentAttempts, resetFailoverLog } from "@/lib/ai/failover-log";
import { resetRouterState, routeModelCall } from "@/lib/ai/model-router";
import { PROVIDERS, providerKeySlots, readProviderKeys, type EnvLike } from "@/lib/ai/providers";
import type { ModelCaller, StreamResult } from "@/lib/ai/providers/provider-types";
import {
  BUSY_DOUBT_MESSAGE,
  BUSY_LESSON_MESSAGE,
  busyMessageFor,
  busyTextResponse,
} from "@/lib/ai/student-messages";
import {
  checkOwnerPin,
  noteOwnerFailure,
  ownerFailuresLeft,
  ownerLocked,
  resetOwnerAuth,
} from "@/lib/owner/auth.server";
import { buildOwnerStatus, maskKey } from "@/lib/owner/status";

const gemini = PROVIDERS.find((entry) => entry.id === "gemini")!;

function fakeStream(): StreamResult {
  return {
    textStream: {
      getReader: () => {
        let sent = false;
        return {
          read: async () => {
            if (sent) return { done: true, value: undefined };
            sent = true;
            return { done: false, value: "Newton's second law is F = ma." };
          },
          cancel: async () => {},
          releaseLock: () => {},
        };
      },
    },
    text: Promise.resolve("Newton's second law is F = ma."),
  } as unknown as StreamResult;
}

beforeEach(() => {
  resetRouterState();
  resetFailoverLog();
  resetOwnerAuth();
});

describe("gemini key aliases", () => {
  it("reads API_KEY1_GEMINI, API_KEY2_GEMINI and API_KEY3_GEMINI in rotation order", () => {
    const env: EnvLike = {
      API_KEY1_GEMINI: "key-one",
      API_KEY2_GEMINI: "key-two",
      API_KEY3_GEMINI: "key-three",
    };
    expect(readProviderKeys(env, gemini)).toEqual(["key-one", "key-two", "key-three"]);
  });

  it("accepts hand-typed names regardless of case and separators", () => {
    expect(readProviderKeys({ Apikey1gemini: "one" }, gemini)).toEqual(["one"]);
    expect(readProviderKeys({ "api-key-2-gemini": "two" }, gemini)).toEqual(["two"]);
    expect(readProviderKeys({ Apikey3: "three" }, gemini)).toEqual(["three"]);
  });

  it("still accepts the standard Gemini names", () => {
    expect(readProviderKeys({ GEMINI_API_KEY: "std" }, gemini)).toEqual(["std"]);
    expect(readProviderKeys({ GOOGLE_API_KEY: "google" }, gemini)).toEqual(["google"]);
    expect(readProviderKeys({ GEMINI_API_KEYS: "a, b" }, gemini)).toEqual(["a", "b"]);
  });

  it("collapses the same secret configured under two names into one slot", () => {
    const env: EnvLike = {
      GEMINI_API_KEY: "same-secret",
      API_KEY1_GEMINI: "same-secret",
      API_KEY2_GEMINI: "different-secret",
    };
    expect(readProviderKeys(env, gemini)).toEqual(["same-secret", "different-secret"]);
  });

  it("reports which variable each rotation slot came from", () => {
    const slots = providerKeySlots({ API_KEY2_GEMINI: "only-two" }, gemini);
    expect(slots).toHaveLength(1);
    expect(slots[0]?.envName).toBe("API_KEY2_GEMINI");
    expect(slots[0]?.index).toBe(0);
  });
});

describe("student-facing fallbacks", () => {
  it("uses the exact requested English wording", () => {
    expect(BUSY_DOUBT_MESSAGE).toBe("Mimi is a bit busy right now. Please try again in a few moments! ✨");
    expect(BUSY_LESSON_MESSAGE).toContain("Mimi is a bit busy preparing lessons right now.");
    expect(BUSY_LESSON_MESSAGE).toContain("✨");
  });

  it("never leaks a status code, provider name, quota wording or JSON", () => {
    for (const message of [BUSY_DOUBT_MESSAGE, BUSY_LESSON_MESSAGE, busyMessageFor("teach me this topic")]) {
      expect(message).not.toMatch(/429|401|403|503|HTTP|quota|rate limit|openrouter|gemini|\{|\}|"[a-z_]+":/i);
    }
  });

  it("serves the busy line as plain text with a 200 so the app shows the message", async () => {
    const response = busyTextResponse(BUSY_DOUBT_MESSAGE);
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toContain("text/plain");
    expect(await response.text()).toBe(BUSY_DOUBT_MESSAGE);
  });

  it("uses the lesson wording for a lesson request and the doubt wording otherwise", () => {
    expect(busyMessageFor("teach me this topic")).toBe(BUSY_LESSON_MESSAGE);
    expect(busyMessageFor("What is Newton's second law?")).toBe(BUSY_DOUBT_MESSAGE);
    // The parsed request mode wins over the text heuristic.
    expect(busyMessageFor("go on", "LESSON_FLOW")).toBe(BUSY_LESSON_MESSAGE);
    expect(busyMessageFor("make slides", "DOUBT")).toBe(BUSY_LESSON_MESSAGE);
  });
});

describe("owner PIN", () => {
  it("fails closed when OWNER_PIN is not configured", () => {
    const candidate = String.fromCharCode(56, 52, 57, 50);
    expect(checkOwnerPin(candidate, {})).toBe(false);
    expect(checkOwnerPin("anything", {})).toBe(false);
    expect(checkOwnerPin("", {})).toBe(false);
    expect(checkOwnerPin(1234 as unknown, {})).toBe(false);
  });

  it("prefers OWNER_PIN from the environment when it is set", () => {
    expect(checkOwnerPin("1357", { OWNER_PIN: "1357" })).toBe(true);
    expect(checkOwnerPin("not-the-configured-pin", { OWNER_PIN: "1357" })).toBe(false);
  });

  it("locks the panel after repeated wrong guesses", () => {
    expect(ownerLocked()).toBe(false);
    for (let attempt = 0; attempt < 12; attempt++) noteOwnerFailure();
    expect(ownerLocked()).toBe(true);
    expect(ownerFailuresLeft()).toBe(0);
    resetOwnerAuth();
    expect(ownerLocked()).toBe(false);
  });
});

describe("owner status snapshot", () => {
  it("reports the four canonical keys and never exposes a full key", () => {
    const env: EnvLike = { OPENROUTER_API_KEY: "or-secret-1234", API_KEY1_GEMINI: "gem-secret-5678" };
    const status = buildOwnerStatus(env, 1_000);
    expect(status.keys.map((key) => key.envName)).toEqual([
      "OPENROUTER_API_KEY",
      "API_KEY1_GEMINI",
      "API_KEY2_GEMINI",
      "API_KEY3_GEMINI",
    ]);
    expect(status.keys.map((key) => key.configured)).toEqual([true, true, false, false]);
    const serialized = JSON.stringify(status);
    expect(serialized).not.toContain("or-secret-1234");
    expect(serialized).not.toContain("gem-secret-5678");
    expect(status.checkedAt).toBe(1_000);
  });

  it("lists rotation slots in the order the router uses them", () => {
    const status = buildOwnerStatus({ OPENROUTER_API_KEY: "or", API_KEY1_GEMINI: "g1", API_KEY2_GEMINI: "g2" }, 1_000);
    expect(status.rotation.map((slot) => slot.envName)).toEqual(["OPENROUTER_API_KEY", "API_KEY1_GEMINI", "API_KEY2_GEMINI"]);
    expect(status.lastSwitch.length).toBeGreaterThan(0);
  });

  it("masks a key down to its last four characters", () => {
    const masked = maskKey("abcdefgh1234");
    expect(masked.endsWith("1234")).toBe(true);
    expect(masked).not.toContain("abcdefgh");
  });
});

describe("provider priority rotation", () => {
  it("fails over OpenRouter -> Gemini #1 -> Gemini #2 and stops at the first success", async () => {
    const calls: string[] = [];
    const caller: ModelCaller = async (options) => {
      calls.push(`${options.provider}#${options.keyIndex}`);
      if (options.provider === "openrouter") return { ok: false, status: 429, message: "rate limited" };
      if (options.keyIndex === 0) return { ok: false, status: 429, message: "rate limited" };
      return { ok: true, status: 200, result: fakeStream() };
    };

    const result = await routeModelCall(
      new Request("http://localhost/api/ask", { method: "POST" }),
      [{ role: "user", content: "What is Newton's second law?" }],
      "system",
      {
        task: "mimi_chat",
        models: ["gemini:gemini-3.5-flash-lite", "openrouter:nvidia/nemotron-3.5-lightning:free"],
        providerOrder: ["openrouter", "gemini"],
        caller,
        env: { OPENROUTER_API_KEY: "or", API_KEY1_GEMINI: "g1", API_KEY2_GEMINI: "g2" },
        now: () => 1_000,
      },
    );

    expect(result).not.toBeInstanceOf(Response);
    expect(calls).toEqual(["openrouter#0", "gemini#0", "gemini#1"]);
    // The owner panel can explain the switch, and it records no secret.
    const log = recentAttempts();
    expect(log).toHaveLength(3);
    expect(log.at(-1)?.ok).toBe(true);
    expect(JSON.stringify(log)).not.toContain("g1");
  });

  it("returns a failure Response when every provider and key is exhausted", async () => {
    const caller: ModelCaller = async () => ({ ok: false, status: 429, message: "rate limited" });
    const result = await routeModelCall(
      new Request("http://localhost/api/ask", { method: "POST" }),
      [{ role: "user", content: "hello" }],
      "system",
      {
        task: "mimi_chat",
        models: ["gemini:gemini-3.5-flash-lite", "openrouter:nvidia/nemotron-3.5-lightning:free"],
        providerOrder: ["openrouter", "gemini"],
        caller,
        env: { OPENROUTER_API_KEY: "or", API_KEY1_GEMINI: "g1" },
        now: () => 1_000,
      },
    );
    // The route converts this Response into the clean English line before it reaches a student.
    expect(result).toBeInstanceOf(Response);
    expect((result as Response).status).toBe(503);
  });
});
