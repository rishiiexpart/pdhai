/**
 * Student-facing failure text.
 *
 * A student must never see an HTTP status, a quota error, a provider name or a JSON
 * payload. Every fallback below is plain English, warm, and short enough to be spoken by
 * Mimi's read-aloud voice. Internal detail belongs in the failover log, not in the answer.
 */

export const BUSY_DOUBT_MESSAGE = "Mimi is a bit busy right now. Please try again in a moment! ✨";

export const BUSY_LESSON_MESSAGE =
  "Mimi is a bit busy preparing lessons right now. Please try again in a few moments! ✨";

/** Mirrors the slide/lesson intent in `study-agent.ts` so lessons get their own wording. */
const LESSON_INTENT = /\b(slides?|lesson|presentation|teach (me |this )?(the )?topic)\b/i;

export function isLessonRequest(text: string): boolean {
  return LESSON_INTENT.test(text);
}

export function busyMessageFor(text: string): string {
  return isLessonRequest(text) ? BUSY_LESSON_MESSAGE : BUSY_DOUBT_MESSAGE;
}

/**
 * Plain-text fallback for the streaming endpoints. Status 200 so the student app renders
 * it as Mimi's reply instead of an error state.
 */
export function busyTextResponse(message: string = BUSY_DOUBT_MESSAGE, status = 200): Response {
  return new Response(message, {
    status,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
    },
  });
}

/** JSON fallback for the UI-message endpoint, which the client parses as JSON. */
export function busyJsonResponse(message: string = BUSY_DOUBT_MESSAGE, status = 503): Response {
  return Response.json(
    { error: message },
    { status, headers: { "Cache-Control": "no-cache, no-transform" } },
  );
}
