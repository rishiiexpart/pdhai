CREATE TABLE public.topic_lessons (
 cache_key text PRIMARY KEY,
 payload jsonb,
 lease_token uuid,
 lease_until timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK (payload IS NULL OR jsonb_typeof(payload) = 'object')
);
GRANT SELECT ON public.topic_lessons TO anon, authenticated;
GRANT ALL ON public.topic_lessons TO service_role;
ALTER TABLE public.topic_lessons ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Read completed topic lessons" ON public.topic_lessons FOR SELECT TO anon, authenticated USING (payload IS NOT NULL);
CREATE TABLE public.question_solutions (
 cache_key text PRIMARY KEY,
 payload jsonb,
 lease_token uuid,
 lease_until timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK (payload IS NULL OR jsonb_typeof(payload) = 'object')
);
GRANT SELECT ON public.question_solutions TO anon, authenticated;
GRANT ALL ON public.question_solutions TO service_role;
ALTER TABLE public.question_solutions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Read completed question solutions" ON public.question_solutions FOR SELECT TO anon, authenticated USING (payload IS NOT NULL);
CREATE OR REPLACE FUNCTION public.claim_learning_cache(p_kind text, p_key text, p_token uuid)
RETURNS boolean LANGUAGE plpgsql SET search_path = public AS $$
DECLARE acquired boolean;
BEGIN
 IF p_kind = 'topic' THEN
  INSERT INTO public.topic_lessons(cache_key, lease_token, lease_until) VALUES(p_key, p_token, now() + interval '5 minutes')
  ON CONFLICT(cache_key) DO UPDATE SET lease_token = EXCLUDED.lease_token, lease_until = EXCLUDED.lease_until
  WHERE topic_lessons.payload IS NULL AND (topic_lessons.lease_until IS NULL OR topic_lessons.lease_until < now())
  RETURNING true INTO acquired;
 ELSIF p_kind = 'question' THEN
  INSERT INTO public.question_solutions(cache_key, lease_token, lease_until) VALUES(p_key, p_token, now() + interval '5 minutes')
  ON CONFLICT(cache_key) DO UPDATE SET lease_token = EXCLUDED.lease_token, lease_until = EXCLUDED.lease_until
  WHERE question_solutions.payload IS NULL AND (question_solutions.lease_until IS NULL OR question_solutions.lease_until < now())
  RETURNING true INTO acquired;
 ELSE RAISE EXCEPTION 'Invalid cache kind';
 END IF;
 RETURN coalesce(acquired, false);
END $$;
REVOKE ALL ON FUNCTION public.claim_learning_cache(text,text,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_learning_cache(text,text,uuid) TO service_role;