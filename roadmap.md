# Roadmap

## Visual-only refresh (2026-12-06)
- [x] Inspect current student views, theme controls, installation assets and protected avatar/classroom code.
- [x] Apply premium light tokens and existing-screen bottom shortcuts without replacing student sections.
- [ ] Refresh app icons and favicon; verify themes, navigation, screenshots and existing tests without publishing.

## Phone installation (2026-12-06)
- [x] Add manifest-only PadhAI installation, app icons and student install button without changing lessons.
- [x] Verify browser installation paths and existing tests: 392×769, 915×412 and 1280×720 pass; native prompt simulated, menu help checked; 214 tests pass and preview build OK. Physical-phone installation waits for publication.
- [ ] Publish install support — waits for user publication approval.

## Scoped fixes (2026-12-03)
- [x] Fix the two speech keywords and connect topic lessons to existing rotation with safe English errors; preserve cache and student UI.
- [x] Repair existing ask/chat compile errors without changing validation behavior; 158 tests pass, preview build OK, real topic opens and repeat returns the same master lesson. Provider failover verified with controlled tests, not live quota exhaustion.

- [x] PadhAI HTML app ko project mein lana, students Mimi se doubt pooch saken
- [x] "Ask Mimi" har screen par dikhe (upar header + neeche button), phone browser bar se upar
- [x] Har screen par Mimi button dabakar jawab aata hai — 11 screens check kiye
- [ ] Publish — user bolne par hi
- [x] Mimi doubts ko saved OpenRouter key se connect kiya; asli sawaal ka jawab aur free-only tests pass
- [x] OpenRouter se 5 teaching slides aur standalone chat ke asli jawab jaanche
- [ ] Build 1: Dashboard aur chapter ke purane sections hatana
- [ ] Build 1: Har chapter mein 4–6 asli topics aur topic par 2–3 text + voice slides
- [ ] Build 1: Topic, doubt, tests aur phone/desktop flow jaanchkar save karna
- [x] Design 1: blue/white theme, Home button, movable Ask Mimi, row layout, progress + analysis, resume card, streak
- [ ] Build 2: shared topic master, browser-only personal re-explanation, in-slide doubts
- [ ] Build 2: question-level shared solution reuse with safe exact matching
- [ ] Saved DPP: diagnose missing entries, repair local listing and save failures, verify reload
- [ ] Build 2: concrete cache/isolation tests and real lesson/DPP checks
- [x] Build 3 (part 1): teacher-style Mimi speech, smartboard lines with live marker synced to speech, Pause/Replay/Speed, Visual/Simple toggle
- [ ] Build 3 (part 2): topic-specific moving diagrams (pulley, projectile, molecules) — AppJet prompt diya jayega

## Product and technical audit decisions (2026-12-03)

### Phase 3 — Product Audit

- [x] Batch 1 decisions: syllabus coverage = complete/audit official ASSEB, CBSE, JEE and NEET coverage; Notes/Practice = preserve; Tests = audit question-bank quality.
- [x] Batch 2 decisions: Mimi teaching = preserve; PYQ system = separate verified PYQs from AI-generated PYQ-style questions; content accuracy = strengthen validation.
- [x] Batch 3 decisions: student progress = evaluate cloud-sync readiness before implementation; accessibility = redesign with an accessibility-first student experience; student feedback = build a central feedback collection/review workflow.

### Phase 3 — Batch 3 audit findings

- The student dashboard in `public/padhai.html` shows overall progress and analysis entry points; progress is currently stored in browser localStorage.
- DPP player answers/session state and question ratings also use localStorage, while generated DPP content/images use IndexedDB on the current device.
- DPP review/player components include some accessible labels and feedback controls; this does not establish a complete accessibility audit.
- A DPP feedback interaction reports that feedback is saved, but the inspected evidence indicates browser-local rating storage rather than a verified central feedback workflow.
- The standalone Mimi chat has a labelled message input. Full keyboard/screen-reader coverage and the complete mobile learning journey still require runtime testing.
- No product code was changed as part of this audit.

### Cloud sync readiness audit (approved scope: evaluate first; no implementation)

- Supabase browser client is configured with a publishable key, persistent auth session, and auto-refresh. This confirms client auth plumbing, not a complete student account/progress sync implementation.
- Server admin client uses `SUPABASE_SERVICE_ROLE_KEY` and its comments explicitly state it bypasses RLS; it must remain server-only and never be exposed to browser bundles.
- The checked-in generated Supabase database types and migration currently describe only shared `topic_lessons` and `question_solutions` cache tables. They do not show student profile, progress, test-attempt, bookmark, or DPP-sync tables.
- Both shared cache tables have RLS enabled. Anonymous/authenticated users can SELECT only rows with completed payloads; writes and cache-claim RPC execution are granted to service_role. This is a shared content cache, not per-student storage.
- No student-specific auth/profile/progress schema or user-scoped RLS policies were found in the inspected repository paths/search. This is a repository-scope finding, not proof that no tables exist in the live Supabase project.
- Recommendation: before cloud sync, inventory the live Supabase schema and Auth configuration; design per-user tables with ownership constraints and RLS; define what data syncs, retention/deletion, conflict resolution, backup/restore, and offline behavior; then test cross-account isolation.
- No cloud-sync code, schema, or auth behavior was changed.

## Phase 4 — Implementation & Quality Upgrade

### Batch 1 — Approved plan required before implementation (plan only; no code changes)

**Priority 1: API input validation and predictable errors**
- Inspect the exact request/response contracts for `api/ask` and chat endpoints, including body parsing, type/length limits, required fields, and malformed JSON handling.
- Validate inputs before expensive AI/provider work; keep error responses consistent and avoid exposing provider secrets or internal stack traces.
- Add focused tests for valid requests, missing fields, wrong types, oversized input, malformed JSON, and provider failure.
- Preserve current successful Mimi flows and response formats unless a compatibility fix is necessary.

**Priority 2: Security and abuse controls**
- Trace authentication/authorization and rate limiting on public AI endpoints, upload endpoints, and owner/admin-only actions.
- Verify limits are enforced server-side and cannot be bypassed merely by changing browser state or opening another tab.
- Review CSRF/origin protections where cookie-authenticated mutations exist; verify upload type/size checks and safe error handling.
- Confirm `SUPABASE_SERVICE_ROLE_KEY` and all provider keys are server-only. Never log or expose secret values.
- Add/adjust tests for unauthorized access, rate-limit behavior, and cross-user access boundaries. Do not introduce paid services or surprise usage charges.

**Priority 3: DPP queue crash recovery**
- Map queue state transitions, worker lifecycle, lock-file creation/release, and atomic file writes before editing.
- Define safe recovery for stale locks, interrupted jobs, duplicate submissions, and worker restarts; ensure a job is not silently lost or processed concurrently twice.
- Add deterministic tests for stale-lock recovery, interrupted processing, duplicate enqueue, and successful retry.
- Preserve existing queue format and user-visible DPP behavior where possible.

**Batch 1 implementation order**
1. Read the current endpoint, middleware/auth, upload, and queue code plus existing tests; record exact files and risks.
2. Agree on minimal changes and migration/backward-compatibility needs.
3. Implement validation and security controls in small, testable changes.
4. Implement queue recovery only after its state model is documented.
5. Run targeted tests, then the full available test suite and build; report any unrun runtime/deployment checks honestly.

**Acceptance criteria**
- Invalid API input is rejected safely and consistently; valid existing Mimi requests still work.
- Public endpoints have documented server-side abuse limits; privileged actions reject unauthorized users.
- No secret key is included in client bundles, responses, or logs.
- Queue recovery handles stale/interrupted work without data loss or unsafe duplicate processing.
- Tests cover the critical success and failure paths; build/test results are recorded.
- No cloud-sync, accessibility redesign, central feedback, or unrelated UI rewrite is included in Batch 1 unless separately approved.

**Approval gate:** This is a proposed plan only. Do not edit application code, database schema, secrets, or deployment configuration until the user explicitly approves Phase 4 Batch 1 implementation scope.

### Phase 4 Batch 1 — implementation progress (branch: `phase-4-batch-1`)

- [x] Added bounded JSON-object parsing with declared and actual UTF-8 body-size checks.
- [x] Hardened Mimi `/api/ask` and `/api/chat` payload shape validation before conversion/provider calls.
- [x] Added DPP direct and queued endpoint top-level JSON validation and request-size bounds.
- [x] Added best-effort process-local rate limits to public Mimi and DPP AI POST endpoints when trusted proxy IP headers are present.
- [x] Added stale DPP file-queue claim recovery: 10-minute lease, retry-budget handling, per-task recovery marker, and 60-second worker heartbeat.
- [x] Added unit tests for request validation, rate limiting, stale claim recovery, retry exhaustion, and active heartbeats.
- [ ] Run automated tests, typecheck/lint, and production build. GitHub Actions has not reported a workflow run for this branch yet; Vercel status is pending.
- [ ] Review preview behavior and resolve any CI/build issues before merging.

**Known limitation:** The rate limiter is process-local, not shared across serverless instances. Production needs a distributed edge/shared-store limit. If neither `cf-connecting-ip` nor `x-real-ip` is supplied by the trusted proxy, this helper intentionally fails open; deployment must provide a trusted client-IP header or enforce an edge limit.

**Deployment safety:** All application changes are on the draft PR branch only. Main/default branch, database schema, secrets, and deployment settings have not been modified.
