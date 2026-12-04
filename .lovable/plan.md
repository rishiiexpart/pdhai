# SmartLearn classroom mode for the topic smartboard

## What the student gets
- The board toggle (#stMode) switches between two modes: **SmartLearn** (new animated classroom, the default for everyone) and **Visual** (today's board with the line highlight, kept as the backup). "Simple" mode is removed.
- The "Agla →" button becomes "Next →".
- If the classroom can't start (no canvas, script fails to load), the board quietly shows Visual. No errors.

## (a) Files and functions that change

| File | Change |
|---|---|
| `public/mimi-classroom.js` (new) | Your classroom code, wrapped to expose one global: `window.MimiClassroom` |
| `public/padhai.html` | Small edits listed below; nothing else |
| `src/test/ui-english.test.ts` | Add `public/mimi-classroom.js` to `UI_FILES` (new file only; no existing expectation changes) |
| `src/test/smartlearn.test.ts` (new) | Checks default mode, new key, fallback to Visual in jsdom, old key untouched |
| `AGENTS.md` | One rule: SmartLearn lives in `mimi-classroom.js`, padhai.html only holds the hooks |

Functions touched in padhai.html: the `ST` initialiser (the `visual` field only), `bdRender`, `stMark`, the end-of-lesson branch in `stStep`, `stStop`, `stControls` (one string), `stShow` (one line), and the `#stMode` toggle block (~line 1683). The `#stMode` button label in the markup changes.

Not touched: SLIDE/POINTS/SAY format, `parseSlides`, `personalLessonKey`, `loadTopicLesson`, all lesson/progress localStorage saves, `bumpStreak`, `teachTopic` body, `/api/public/lesson`, `policy.ts`, `study-agent.ts`, avatars, `mimiThinkingHtml`, speech/voice code inside `stStep`, Doubt/mic/Re-explain handlers.

## (b) Minimal-diff approach to padhai.html

1. **State**: replace `visual: lsGet('padhai-board-mode', …)` with `mode: lsGet('padhai-board-mode-v2', 'smartlearn') === 'visual' ? 'visual' : 'smartlearn'`. `ST.visual` stays as a getter-like derived value (`ST.mode !== 'smartlearn' || !classroomReady`) so `bdRender`'s existing `visual` class keeps working. The old key is never read or written.
2. **One adapter block** (~40 lines, placed directly after `stShow`, inside a clearly marked `// ---- SmartLearn adapter ----` / `// ---- end SmartLearn adapter ----` region):
   - `slLoad()`: only when SmartLearn is chosen AND a lesson is shown, test `document.createElement('canvas').getContext?.('2d')`; if falsy → Visual. Otherwise inject `<script src="/mimi-classroom.js" defer>` once; `onerror` or a missing `window.MimiClassroom` → Visual. Returns a promise, cached.
   - `slActive()`: true only when mode is SmartLearn and the classroom mounted successfully.
   - Every call into the classroom is wrapped in `try/catch`; any throw switches to Visual for the session (key not changed).
3. **Hooks (one line each)**:
   - `bdRender(points)`: after building lines, `if (slActive()) MimiClassroom.render(sl title, lines)`. The DOM `.bd-line` elements are still built (hidden behind the canvas via a class) so `stMark`'s `bdMatch` input is unchanged.
   - `stMark()`: after picking `k`, `if (slActive()) MimiClassroom.point(k, ST.sents[ST.si])`.
   - `stStep` end branch: `MimiClassroom.idle()`.
   - `stStop()`: `MimiClassroom.pause()`; play resumes through the existing `stPlayFrom` → `stMark` path, so speed, voice, replay, prev/next, Doubt, mic and Re-explain all keep driving it without new code.
4. **Mount**: the canvas is created by the classroom script inside `#stBody`'s parent (a sibling wrapper), so `#stBody` keeps its contents for Visual and for `stMark`.
5. **Toggle**: the `#stMode` block switches `ST.mode`, saves `'padhai-board-mode-v2'`, updates the label ("SmartLearn" / "Visual"), and calls `stShow()`-free re-render: `bdRender(current points)` + `stMark()` so speech position isn't reset.
6. **Label**: `'Agla →'` → `'Next →'`.

Contract your classroom file must expose (I'll adapt your code to it):
```text
window.MimiClassroom = {
  mount(hostEl) -> boolean,   // false if canvas unusable
  render(title, lines[]),     // new slide: walk + write lines
  point(lineIndex, sentence), // point at line while speaking
  pause(), idle(), destroy()
}
```
No fetches, no AI calls, no Devanagari text, no external fonts/libraries required.

## (c) What could break

- **topic-lessons.test.ts / study-agent.test.ts** take the first `<script>` block by regex and split the body at the first `<script>`. So: never add a bare `<script>` tag to padhai.html; the classroom is injected from JS at runtime only. These tests run the whole main script in jsdom at load — the adapter must not touch canvas or inject anything at load time (only when a lesson is shown), which also avoids jsdom's "getContext not implemented" noise.
- **ui-english.test.ts**: "Next →" is fine; the new file is added to the scan so any Hindi/Hinglish UI copy in your classroom code will fail it — I'll fix strings when integrating.
- **Visual backup**: highlight styling (`.bd-line.on`) stays because `.bd-line` elements are always built.
- **Performance on cheap phones**: canvas loop must stop on `pause/idle/destroy` and when the stage is hidden; I'll check that `requestAnimationFrame` isn't left running after leaving a topic.
- **Doubt answers** (`stSpeak`) clear `ST.sents`; classroom should just idle there.

## (d) Guarding against merge conflicts

- All new behaviour lives in `public/mimi-classroom.js`; padhai.html gets one marked adapter region plus ~6 one-line hooks.
- I'll `git log -- public/padhai.html` right before editing and work on the latest version; hooks are placed on lines least likely to be edited by others.
- A test (`smartlearn.test.ts`) locks the hooks in place, so if someone else's change drops them the suite fails rather than SmartLearn silently disappearing.
- AGENTS.md rule tells other contributors (ChatGPT, Claude, AppJet) to keep classroom logic in the separate file.

## Verification after build
- `bunx vitest run` all green.
- Browser check: open a cached topic → SmartLearn canvas shows, Mimi points while speaking; toggle to Visual → today's board; pause/next/prev/replay work; forcing the script to 404 falls back to Visual with no console errors.

## Next step
Send the classroom code; I'll integrate it against this plan once approved.
