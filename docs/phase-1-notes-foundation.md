# Phase 1 — Reviewed Chapter Notes Foundation

## Scope delivered
- Adds private batch and chapter-notes storage with explicit review/publish states.
- Students can read only rows with `status = 'published'`, non-null content, reviewer timestamp and publication timestamp.
- All writes are service-role-only; no anonymous/authenticated write policies are created.
- Adds strict Zod content/request contracts for future generator and review endpoints.
- Adds an owner-PIN-authenticated, signed 8-hour admin session cookie for the future notes admin UI.

## Required deployment secrets
Keep these server-side only:
- `OWNER_PIN`: existing owner PIN.
- `OWNER_SESSION_SECRET`: a new, high-entropy random secret used to sign notes-admin sessions.
- Existing `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` remain server-only.

Do not put any of these in Android app code, public Lovable settings, client-side JavaScript, or a public GitHub repository.

## Migration
Apply `drizzle/migrations/0001_create_reviewed_chapter_notes.sql` to the connected Supabase PostgreSQL database using the project's normal migration process. Committing a migration does not apply it to the live database. Confirm the tables, grants, RLS and policy in Supabase before building generation endpoints.

## Session behavior
- POST `/api/owner/notes-session` with JSON `{ "pin": "..." }` from the same origin to issue an HttpOnly, SameSite=Strict cookie.
- GET the same endpoint to verify the session.
- DELETE the same endpoint to clear it.
- Cookie lifetime is 8 hours and its path is restricted to `/api/owner/notes`.
- HTTPS responses set Secure.
- Requests without an exact same-origin Origin header are rejected for login/logout.
- Session verification fails closed when `OWNER_SESSION_SECRET` is missing.
- Existing diagnostics PIN endpoint remains unchanged.

## Not yet implemented
Generation queue, model calls, admin review UI, approval/publish endpoints, PDF rendering, chapter-page wiring and automated retry controls belong to later phases. No student-facing notes are published by this phase.

## Test coverage added
- Valid/invalid structured chapter content.
- Unknown-field rejection (including attempted API-key fields).
- Content size/count bounds.
- Session signing, expiry, tamper rejection and secret rotation behavior.
- Cookie flags and exact-origin enforcement.

Run `npm test -- src/lib/notes/schema.test.ts src/lib/owner/notes-session.server.test.ts` and `npm run build` in the project environment before deployment.


## Shared database integration added (code only)
- GET `/api/public/chapter-notes` reads only published rows from `public.chapter_notes`; it returns no draft/review content.
- The chapter Notes reader checks the shared published version first, then falls back to IndexedDB, then the bundled Rotational Motion pilot.
- POST `/api/owner/notes/save-draft` requires the existing signed owner session and exact same-origin request. It validates metadata/content with the strict Zod schemas and inserts a new `needs_review` version; it never overwrites a published version.
- POST `/api/owner/notes/publish` requires the owner session and exact same-origin request. It only publishes a row already in `needs_review`, and sets both review and publication timestamps.
- These endpoints use the existing server-only Supabase admin client. The service-role key is never sent to browser code.

## Deployment gate — not completed by GitHub commits
The SQL migration still must be applied to the connected Supabase project. Verify that `chapter_notes` and `notes_batches` exist and the RLS/policy/grants match the migration before considering the shared flow live. Also confirm the deployment has `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `OWNER_PIN`, and `OWNER_SESSION_SECRET` server-side. Do not merge/deploy until build and endpoint tests pass.
