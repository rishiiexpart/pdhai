import { createClient } from "@supabase/supabase-js";

export type CacheKind = "topic" | "question";
const table = (kind: CacheKind) => kind === "topic" ? "topic_lessons" : "question_solutions";

export async function digest(text: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2, "0")).join("");
}

export async function readCache<T>(kind: CacheKind, key: string): Promise<T | null> {
  const url = process.env['SUPABASE_URL'];
  const apiKey = process.env['SUPABASE_PUBLISHABLE_KEY'];
  if (!url || !apiKey) throw new Error("Shared lessons are temporarily unavailable.");
  const client = createClient(url, apiKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: (input, init) => {
      const headers = new Headers(init?.headers);
      if (apiKey.startsWith('sb_') && headers.get('Authorization') === `Bearer ${apiKey}`) headers.delete('Authorization');
      headers.set('apikey', apiKey);
      return fetch(input, { ...init, headers });
    } },
  });
  const { data, error } = await client.from(table(kind)).select('payload').eq('cache_key', key).maybeSingle();
  if (error) throw new Error("Shared lessons are temporarily unavailable.");
  return (data?.['payload'] as T | null | undefined) ?? null;
}

// Only called after validating a syllabus topic or a signed server-extracted question.
export async function claimCache(kind: CacheKind, key: string): Promise<string | null> {
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const token = crypto.randomUUID();
  const { data, error } = await supabaseAdmin.rpc('claim_learning_cache', { p_kind: kind, p_key: key, p_token: token });
  if (error) throw new Error("Shared lessons are temporarily unavailable.");
  return data ? token : null;
}

// Callers pass ONLY server-generated, structurally checked content; never browser solutions.
export async function finishCache(kind: CacheKind, key: string, token: string, payload: unknown): Promise<void> {
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const { error } = await supabaseAdmin.from(table(kind)).update({ payload: payload as never, lease_token: null, lease_until: null }).eq('cache_key', key).eq('lease_token', token).is('payload', null);
  if (error) throw new Error("The shared result could not be saved. Please try again.");
}

export async function releaseCache(kind: CacheKind, key: string, token: string): Promise<void> {
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  await supabaseAdmin.from(table(kind)).update({ lease_token: null, lease_until: null }).eq('cache_key', key).eq('lease_token', token).is('payload', null);
}