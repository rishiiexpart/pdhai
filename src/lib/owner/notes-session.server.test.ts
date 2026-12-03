import { beforeEach, describe, expect, it } from "vitest";
import { resetOwnerAuth } from "./auth.server";
import { createNotesAdminSession, isSameOriginRequest, notesAdminCookie, readCookie, verifyNotesAdminSession } from "./notes-session.server";

const env = { OWNER_PIN: "839174", OWNER_SESSION_SECRET: "test-session-secret-with-enough-entropy" };

describe("notes admin session", () => {
  beforeEach(() => resetOwnerAuth());
  it("fails closed when the session secret is missing", () => {
    expect(createNotesAdminSession(env.OWNER_PIN, { OWNER_PIN: env.OWNER_PIN })).toBeNull();
  });
  it("issues a signed, expiring session only for the correct owner PIN", () => {
    expect(createNotesAdminSession("wrong", env)).toBeNull();
    const token = createNotesAdminSession(env.OWNER_PIN, env, 1_800_000_000_000);
    expect(token).toBeTruthy();
    expect(verifyNotesAdminSession(token, env, 1_800_000_000_000)).toBe(true);
    expect(verifyNotesAdminSession(token, env, 1_800_000_000_000 + 8 * 60 * 60 * 1000 + 1000)).toBe(false);
  });
  it("rejects tampering and a different signing secret", () => {
    const token = createNotesAdminSession(env.OWNER_PIN, env)!;
    expect(verifyNotesAdminSession(token + "x", env)).toBe(false);
    expect(verifyNotesAdminSession(token, { ...env, OWNER_SESSION_SECRET: "different-secret" })).toBe(false);
  });
  it("sets HttpOnly and SameSite=Strict cookie attributes", () => {
    const cookie = notesAdminCookie("signed.token", true);
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Strict");
    expect(cookie).toContain("Secure");
    expect(cookie).toContain("Path=/api/owner");
    expect(readCookie(new Request("https://padhai.test", { headers: { cookie: "x=1; padhai_notes_admin=abc.def" } }))).toBe("abc.def");
  });
  it("requires exact same-origin writes", () => {
    expect(isSameOriginRequest(new Request("https://padhai.test/api/owner/notes-session", { headers: { origin: "https://padhai.test" } }))).toBe(true);
    expect(isSameOriginRequest(new Request("https://padhai.test/api/owner/notes-session", { headers: { origin: "https://evil.test" } }))).toBe(false);
    expect(isSameOriginRequest(new Request("https://padhai.test/api/owner/notes-session"))).toBe(false);
  });
});
