# Legacy Notes Feature Retirement Audit

Date: 2026-12-03
Branch: `fix/owner-pin-required`

## Decision
Do not delete the existing Mimi topic-teaching flow or Personal AI Teacher upload workflow. They are independent features and are explicitly preserved.

## Findings
- The current chapter screen contains a disabled `Chapter Notes` placeholder labelled `NOTES COMING SOON`. It is not an old generator and has no working generation action to remove.
- Mimi topic teaching is implemented through `teachTopic()` in `public/padhai.html`, calls `POST /api/public/lesson`, and validates a short 2–3-slide teaching lesson. It is a teaching feature, not the full chapter-notes generator.
- Personal AI Teacher separately accepts student PDF notes and question images. This is a student doubt/document workflow, not a chapter-notes generator.
- The repository audit records 78 existing PDF assets under `public/downloads/notes/`. They are retained; deleting them without a URL/reference audit could break old links.
- No separate legacy chapter-notes generation endpoint or working student-facing chapter-notes generator was found in the audited routes and UI.

## Safe change made
Changed only Mimi's loading copy from “Curating NCERT & Kota notes” to “Explaining the selected concept” so the short lesson is not presented as the new full-chapter notes system. Mimi's lesson generation, voice, smartboard, doubt flow, cache, and Personal AI Teacher upload remain intact.

## New system boundary
The new reviewed Chapter Notes module is separate. It will populate the chapter's Notes entry only after owner review and explicit publication. It must not overwrite Mimi topic lessons, Personal AI Teacher, DPP, PYQ, tests, or existing PDFs.

## Retirement rule
There is currently no separate old chapter-notes generator to delete. Keep the placeholder disabled until the new Notes reader is ready; then wire it to approved/published content. Retire old assets only after verifying every reference and migration path.
