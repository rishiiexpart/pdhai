import { describe, expect, it } from "vitest";
import { isRecord, readJsonObject } from "@/lib/http/request-validation";

describe("readJsonObject", () => {
  it("accepts a JSON object", async () => {
    const result = await readJsonObject(new Request("https://example.test", {
      method: "POST",
      body: JSON.stringify({ mode: "extract" }),
      headers: { "content-type": "application/json" },
    }), 100);
    expect(result).toEqual({ ok: true, value: { mode: "extract" } });
  });

  it("rejects malformed JSON", async () => {
    const result = await readJsonObject(new Request("https://example.test", {
      method: "POST", body: "{",
    }), 100);
    expect(result).toMatchObject({ ok: false, status: 400 });
  });

  it("rejects arrays, null and primitive top-level values", async () => {
    for (const body of ["[]", "null", "42", '"hello"']) {
      const result = await readJsonObject(new Request("https://example.test", {
        method: "POST", body,
      }), 100);
      expect(result).toMatchObject({ ok: false, status: 400 });
    }
  });

  it("rejects oversized bodies using actual UTF-8 bytes", async () => {
    const result = await readJsonObject(new Request("https://example.test", {
      method: "POST", body: JSON.stringify({ text: "éééé" }),
    }), 10);
    expect(result).toMatchObject({ ok: false, status: 413 });
  });

  it("rejects an oversized declared content length before reading", async () => {
    const result = await readJsonObject(new Request("https://example.test", {
      method: "POST", body: "{}",
      headers: { "content-length": "500" },
    }), 100);
    expect(result).toMatchObject({ ok: false, status: 413 });
  });
});

describe("isRecord", () => {
  it("only accepts non-null, non-array objects", () => {
    expect(isRecord({})).toBe(true);
    expect(isRecord(null)).toBe(false);
    expect(isRecord([])).toBe(false);
    expect(isRecord("x")).toBe(false);
  });
});
