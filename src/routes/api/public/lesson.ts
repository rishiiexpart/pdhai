import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute('/api/public/lesson')({
  server: { handlers: { POST: async ({ request }) => {
    const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
    let body: { context?: unknown; personal?: boolean };
    try { body = await request.json(); } catch { return json({ error: 'Invalid topic.' }, 400); }
    const { validateTopic, topicKey, lessonPrompt, parseCompleteLesson } = await import('@/lib/learning/policy');
    let context;
    try { context = validateTopic(body.context); } catch { return json({ error: 'Select a valid syllabus topic.' }, 400); }
    const { digest, readCache, claimCache, finishCache, releaseCache } = await import('@/lib/learning/cache.server');
    const key = await digest(topicKey(context));
    let token: string | null = null;
    try {
      if (!body.personal) {
        const cached = await readCache<{ text: string }>('topic', key);
        if (cached) return json({ text: cached.text, source: 'master' });
        token = await claimCache('topic', key);
        if (!token) {
          const ready = await readCache<{ text: string }>('topic', key);
          return ready ? json({ text: ready.text, source: 'master' }) : json({ pending: true }, 202);
        }
      }
      const { routeModelCall, MODEL_ORDER } = await import('@/lib/ai/model-router');
      const { BUSY_LESSON_MESSAGE } = await import('@/lib/ai/student-messages');
      const { buildSystemPrompt, getModelForTask } = await import('@/lib/ai/study-agent');
      const call = await routeModelCall(request, [{ role: 'user', content: lessonPrompt(context, body.personal === true) }], buildSystemPrompt({ mode: 'chat', hinglish: context.lang === 'hinglish', chapter: context.chapter }), {
        task: 'mimi_chat',
        models: [...getModelForTask('slides'), ...MODEL_ORDER.mimi_chat.filter(model => model.startsWith('gemini:'))],
        providerOrder: ['openrouter', 'gemini'],
        maxOutputTokens: 4000,
        validate: text => { try { parseCompleteLesson(text); return true; } catch { return false; } },
      });
      if (call instanceof Response) { if (token) await releaseCache('topic', key, token); return json({ error: BUSY_LESSON_MESSAGE }, 503); }
      const text = await call.text;
      parseCompleteLesson(text);
      if (token) await finishCache('topic', key, token, { text });
      return json({ text, source: body.personal ? 'personal' : 'master' });
    } catch (error) {
      if (token) await releaseCache('topic', key, token).catch(() => {});
      console.error('Lesson generation failed', error instanceof Error ? error.message : 'unknown');
      const { BUSY_LESSON_MESSAGE } = await import('@/lib/ai/student-messages');
      return json({ error: BUSY_LESSON_MESSAGE }, 503);
    }
  } } },
});