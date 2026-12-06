import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(path, "utf8");

describe("PadhAI student authentication", () => {
  it("provides email/password, Google OAuth, account recovery and cloud sync", () => {
    const auth = read("public/padhai-auth.js");
    expect(auth).toContain("signInWithPassword");
    expect(auth).toContain("signUp({ email, password })");
    expect(auth).toContain('provider: "google"');
    expect(auth).toContain("resetPasswordForEmail");
    expect(auth).toContain("/api/student/sync");
    expect(auth).toContain("padhai-account-");
  });

  it("loads auth as an external module without changing the single inline app script", () => {
    const html = read("public/padhai.html");
    expect(html).toContain('<script type="module" src="/padhai-auth.js"></script>');
    expect(html).toContain('/padhai-auth.css');
    expect(html.match(/<script>/g)).toHaveLength(1);
  });

  it("keeps public learning available while protecting personal progress, Notes, Tests and Rishi DPP", () => {
    const auth = read("public/padhai-auth.js");
    const dpp = read("src/components/dpp/DppApp.tsx");
    expect(auth).toContain('const gatedNav = label === "Notes"');
    expect(auth).toContain('notesCard.textContent?.includes("Chapter Notes")');
    expect(auth).not.toContain('label === "Tests"');
    expect(auth).toContain('target.closest(".prog-card, .rishi-feature, .material-card")');
    expect(dpp).toContain("if (!signedIn)");
    expect(dpp).toContain("Sign in to use Rishi DPP");
  });

  it("verifies student bearer tokens server-side and binds DPP queue tasks to their owner", () => {
    const helper = read("src/lib/auth/student-auth.server.ts");
    const direct = read("src/routes/api/dpp.ts");
    const enqueue = read("src/routes/api/dpp.tasks.ts");
    const poll = read("src/routes/api/dpp.tasks.$id.ts");
    expect(helper).toContain("auth.getClaims(token)");
    expect(direct).toContain("authenticateStudent(request)");
    expect(enqueue).toContain("ownerId: identity.userId");
    expect(poll).toContain("task.payload.ownerId !== identity.userId");
  });

  it("creates user-owned profile and progress tables with row-level security", () => {
    const migration = read("supabase/migrations/20261206074114_student_accounts.sql");
    for (const table of ["student_profiles", "student_progress", "student_dpp_history", "student_test_attempts"]) {
      expect(migration).toContain(`create table if not exists public.${table}`);
      expect(migration).toContain(`alter table public.${table} enable row level security`);
    }
    expect(migration).toContain("auth.uid() = user_id");
  });

  it("registers all new API routes in the generated route tree", () => {
    const routes = read("src/routeTree.gen.ts");
    for (const path of ["/api/auth/config", "/api/student/sync", "/api/student/dpp", "/api/student/test-attempt"]) {
      expect(routes).toContain(path);
    }
  });
});
