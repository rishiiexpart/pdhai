# Roadmap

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

- [x] Batch 1 decisions: audit complete official ASSEB, CBSE, JEE and NEET syllabus coverage; preserve existing Notes/Practice features; audit tests and question-bank quality.
- [x] Batch 2 decisions: preserve Mimi's current teaching approach; keep verified PYQs separate from AI-generated PYQ-style questions; strengthen content accuracy validation.
- [ ] Batch 3: audit student navigation and learning journey, progress persistence, accessibility, and feedback/error states before proposing product changes.

### Phase 3 — Batch 3 initial findings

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
