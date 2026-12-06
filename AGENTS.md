<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

- Home-screen installation uses a shared manifest and same-origin parent install controller; do not add app-shell service workers without explicit offline scope. Why: the student UI is an iframe and preview/lesson responses must never be served from stale app caches.
- Keep student refresh styling in a scoped presentation stylesheet and navigation shortcuts on existing student views/actions, excluding classroom and avatar selectors. Why: visual changes must not alter teaching geometry or feature behavior.

- Mimi chat and topic lessons use the existing model router with server-only secret reads; lessons preserve their OpenRouter slide models first, then try the existing Gemini models key by key and validate complete slides before caching. Why: keeps credentials private, preserves free-only routing, and prevents incomplete master lessons.
- The student app PadhAI is the user's own single-file HTML at `public/padhai.html`, shown full-screen at `/`; it asks Mimi through the plain-text streaming route `src/routes/api/ask.ts`. The standalone Mimi chat lives at `/mimi`. Why: keeps the user's HTML intact so they can keep requesting changes to it.
- Keep the chapter topic catalogue and plain-text lesson parser in the student HTML; test every catalogue chapter and reject incomplete lesson responses, so topic navigation never falls back to generic chapter slides.
- Build 3 smartboard lives in `public/padhai.html` (bd*/st* player): speech plays sentence by sentence and each sentence marks the best word-matching board line; why: works with free browser voices and with voice muted, no paid TTS.
- Topic lesson cache key is versioned (`topic-vN` in `src/lib/learning/policy.ts`); bump it whenever the lesson prompt format changes so old cached lessons regenerate.
- SmartLearn (default smartboard mode) uses the supplied animated classroom design in `public/mimi-classroom.html`, embedded by the marked adapter in `public/padhai.html`. Topic lessons are generated as 3 board-ready slides with a validated `VISUAL` cue; the iframe receives only title, up to 3 board lines, the allow-listed visual type, and sentence-level point/write actions. The iframe accepts same-origin parent messages only, and a failed iframe returns the student to the existing Visual board. Bump the lesson cache key whenever the slide prompt/schema changes. Why: preserves the exact uploaded classroom look while keeping generated content dynamic and safe.
