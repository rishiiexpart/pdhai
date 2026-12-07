import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const page = readFileSync("src/routes/mimi.tsx", "utf8");
const api = readFileSync("supabase/functions/ask/index.ts", "utf8");

describe("Mimi chat transport", () => {
  it("posts to the API route that actually exists", () => {
    expect(page).toContain("/functions/v1/ask");
    expect(page).toContain("VITE_SUPABASE_PUBLISHABLE_KEY");
    expect(page).not.toContain('fetch("/api/ask"');
  });

  it("sends the role/content message shape accepted by the ask endpoint", () => {
    expect(page).toContain('history.map(({ role, text: content }) => ({ role, content }))');
    expect(api).toContain('history.at(-1)?.role !== "user"');
  });

  it("reads the plain-text response stream returned by the endpoint", () => {
    expect(page).toContain("response.body.getReader()");
    expect(page).toContain("new TextDecoder()");
    expect(api).toContain("plainTextStream(upstream.body)");
  });

  it("supports stopping an active response and reports server errors", () => {
    expect(page).toContain("const controller = new AbortController()");
    expect(page).toContain("signal: controller.signal");
    expect(page).toContain("abortRef.current?.abort()");
    expect(page).toContain("if (!response.ok)");
  });
});
