-- Notes are private drafts until explicitly approved by the owner.
CREATE TABLE public.notes_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 160),
  exam text NOT NULL CHECK (length(exam) BETWEEN 1 AND 40),
  board text,
  class_level text,
  stream text,
  subject text NOT NULL CHECK (length(subject) BETWEEN 1 AND 100),
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','needs_review','completed','failed','cancelled')),
  total_chapters integer NOT NULL DEFAULT 0 CHECK (total_chapters BETWEEN 0 AND 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.chapter_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id uuid REFERENCES public.notes_batches(id) ON DELETE SET NULL,
  exam text NOT NULL CHECK (length(exam) BETWEEN 1 AND 40),
  board text,
  class_level text,
  stream text,
  subject text NOT NULL CHECK (length(subject) BETWEEN 1 AND 100),
  chapter text NOT NULL CHECK (length(chapter) BETWEEN 1 AND 180),
  language text NOT NULL DEFAULT 'english' CHECK (language IN ('english','hinglish')),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','generating','needs_review','approved','published','rejected','failed')),
  content jsonb,
  content_version integer NOT NULL DEFAULT 1 CHECK (content_version > 0),
  generation_error text,
  reviewed_at timestamptz,
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE NULLS NOT DISTINCT (exam, board, class_level, stream, subject, chapter, language, content_version),
  CHECK (content IS NULL OR jsonb_typeof(content) = 'object'),
  CHECK (status <> 'published' OR (content IS NOT NULL AND reviewed_at IS NOT NULL AND published_at IS NOT NULL))
);
CREATE INDEX chapter_notes_public_lookup ON public.chapter_notes
  (exam, board, class_level, stream, subject, chapter, language)
  WHERE status = 'published';
CREATE INDEX chapter_notes_review_queue ON public.chapter_notes (updated_at DESC)
  WHERE status = 'needs_review';
CREATE INDEX notes_batches_recent ON public.notes_batches (created_at DESC);
CREATE INDEX chapter_notes_batch_id_idx ON public.chapter_notes (batch_id) WHERE batch_id IS NOT NULL;

ALTER TABLE public.notes_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chapter_notes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.notes_batches FROM anon, authenticated;
REVOKE ALL ON public.chapter_notes FROM anon, authenticated;
GRANT ALL ON public.notes_batches TO service_role;
GRANT ALL ON public.chapter_notes TO service_role;

-- Students can read only content that has passed owner approval and publication.
GRANT SELECT ON public.chapter_notes TO anon, authenticated;
CREATE POLICY "Students read published chapter notes"
  ON public.chapter_notes FOR SELECT TO anon, authenticated
  USING (status = 'published' AND content IS NOT NULL AND reviewed_at IS NOT NULL AND published_at IS NOT NULL);

-- No anon/authenticated write policies exist. All writes go through authenticated server routes.
