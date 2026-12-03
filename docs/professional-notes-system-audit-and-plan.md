# Professional Notes System — Existing Feature Audit & Safe Migration Plan

Date: 2026-12-03
Repository: rishiiexpart/pdhai
Working branch: `fix/owner-pin-required`

## Student-facing design target

Create complete, textbook-style chapter notes inspired by the supplied PrepWiser revision-sheet layout, without copying its branding or content. Notes must prioritize teaching and problem-solving:

- Detailed concept explanations in a clear sequence.
- Useful, subject-appropriate diagrams (only when they explain a concept; no decorative illustrations or stock imagery).
- Worked examples with step-by-step reasoning and calculations.
- Exam-relevant tricks/shortcuts, with conditions and limitations.
- Formula boxes with symbol meanings, units, assumptions and when to use them.
- Common mistakes, special cases and exam tips.
- Chapter-end quick revision.

The notes should read like a well-designed study chapter, not a formula-only sheet or a short slide deck. Mobile reading and clean PDF export/printing are required.

## Existing implementation audit (verified on current main, then synced to the working branch)

### 1. Existing downloadable PDF assets
- There are 78 PDFs under `public/downloads/notes/`.
- They cover a range of Physics, Chemistry, Mathematics, Biology, English and Board/Commerce/Arts subjects.
- The PDFs are static assets. Their presence alone does not establish that the student UI exposes them.
- A repository-wide code search for a representative filename and `public/downloads/notes` did not find a student-facing mapping/reference.
- The current `public/padhai.html` home dashboard and chapter view do not render a Notes/PDF entry. The chapter view currently renders topic rows that call `teachTopic(topic)`.

### 2. Existing Mimi topic-lesson feature
- The chapter screen uses `TOPICS[chapter]` and each topic starts `teachTopic(topic)`.
- `loadTopicLesson` calls `POST /api/public/lesson`.
- `src/routes/api/public/lesson.ts` validates the selected syllabus topic, checks the shared topic cache, then calls the existing model router.
- `src/lib/learning/policy.ts` validates syllabus membership and prompts the model for exactly three slides.
- The slide contract is `SLIDE / POINTS / SAY`; `parseCompleteLesson` accepts 2–3 slides.
- `public/padhai.html` renders the slide points on the smartboard and reads the spoken `SAY` text through browser speech synthesis.
- Shared lessons are cached in the existing `topic_lessons` table. Personal re-explanations use browser local storage.
- This is a short topic teaching experience, not a complete chapter-notes engine. It should be preserved and remain separate from full notes.

### 3. Existing Personal AI Teacher
- The dashboard exposes a Personal AI Teacher flow for uploading a PDF or question image and asking for a step-by-step explanation.
- This is a student doubt/document workflow, not the canonical chapter-notes library. Preserve it.

### 4. Catalogue and topic coverage
- The student catalogue and server-side learning catalogue are maintained in the existing project files.
- Existing tests in `src/test/topic-lessons.test.ts` check chapter/topic coverage and the 2–3-slide lesson contract.
- New notes must use the existing catalogue identities rather than introducing duplicate chapter naming.

## Risks if the old system is removed immediately

1. Existing PDF URLs may already be shared/bookmarked outside the visible app; deleting assets would break those links.
2. Mimi's topic lessons, speech, smartboard, personal re-explanation and cache are independent working features; replacing them with notes could regress teaching functionality.
3. Board/stream/exam catalogue variants can share chapter names; a notes lookup keyed only by chapter title can show the wrong syllabus content.
4. AI-generated long notes can be incomplete, repetitive or inaccurate, especially for derivations, numerical examples, diagrams and exam claims.
5. Generating long notes on every visit can consume API quota and create unpredictable latency. A shared, validated cache and editorial review are needed.
6. Large PDFs and heavy diagram assets can slow Android devices and use mobile data/storage.
7. Browser print-to-PDF needs print-specific CSS and device testing; it must not break the reading view.

## Recommended architecture

Build a separate Professional Notes module and integrate it as a new option on the chapter screen. Do not replace the topic list, Mimi, Personal AI Teacher, tests or existing PDF assets in the first release.

### Content model
Use structured, versioned chapter content with syllabus identity:
- exam/board, class, stream, subject, chapter, language, content version
- chapter overview and learning objectives
- ordered concept sections with explanation blocks
- formula/condition blocks
- worked examples with question, approach, steps and final result
- tricks with applicability/limitations
- common mistakes and exam tips
- diagram blocks only where pedagogically necessary (SVG/diagram source or reviewed assets)
- sources/reviewer status and last-reviewed date

Do not store model output as trusted notes until it passes schema validation and content review. PYQ frequency/year claims must be traceable to verified question data; never invent them.

### Student experience
- Chapter screen: keep existing Topics and add a distinct Notes entry.
- Notes reader: responsive, readable, section navigation, formula panels, worked-example panels, diagram rendering, progress/last-read state.
- PDF: print stylesheet and a dedicated print/export action; keep screen reading layout separate from print layout.
- Android: lazy-load sections/diagrams, avoid large bundles, and test on narrow screens.

### Rollout / migration
1. Keep all 78 existing PDF assets and the current Mimi/AI Teacher flows untouched.
2. Implement a notes schema, renderer and one pilot chapter.
3. Compare the pilot with the supplied reference for explanation depth, worked examples, diagrams, tricks and print layout.
4. Add automated schema/content tests and mobile/print QA.
5. Add the new Notes entry alongside existing chapter topics.
6. Map old PDFs only when a correct subject/chapter/syllabus match is verified; otherwise leave them available by their existing URLs.
7. After the new system is proven, decide whether any old UI entry can be retired. Do not delete legacy files without an explicit migration and link audit.

## First pilot recommendation

Use one Physics chapter with enough scope to demonstrate concept explanations, derivations, worked numericals, useful diagrams, tricks and common mistakes. The chapter should be selected from the existing catalogue and its syllabus identity must be verified before authoring content.

## Acceptance criteria

- Existing Mimi topic lesson and speech controls work unchanged.
- Personal AI Teacher upload/doubt flow works unchanged.
- Existing tests and PDF URLs remain intact.
- Notes are full teaching notes, not only formulas or 2–3 slides.
- Only explanatory diagrams are used; no decorative illustrations or stock images.
- Worked examples show reasoning, not only final answers.
- Tricks include constraints and do not teach invalid shortcuts.
- PDF output has readable pagination, no clipped equations/diagrams and no broken section headings.
- Mobile reader is usable on Android without forcing a large download.
- No paid API fallback or billing behavior is introduced by this feature.
