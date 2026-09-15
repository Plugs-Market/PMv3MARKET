ALTER TABLE public.backup_settings
  ADD COLUMN IF NOT EXISTS media_buckets text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS last_media_run_at timestamptz;

ALTER TABLE public.backup_history
  ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'db';

CREATE TABLE IF NOT EXISTS public.backup_media_index (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bucket text NOT NULL,
  path text NOT NULL,
  size bigint NOT NULL DEFAULT 0,
  drive_file_id text,
  uploaded_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (bucket, path)
);

GRANT ALL ON public.backup_media_index TO service_role;
ALTER TABLE public.backup_media_index ENABLE ROW LEVEL SECURITY;
CREATE POLICY "backup_media_index_no_client_access"
  ON public.backup_media_index AS RESTRICTIVE FOR ALL
  TO anon, authenticated USING (false) WITH CHECK (false);

CREATE INDEX IF NOT EXISTS backup_media_index_bucket_idx ON public.backup_media_index (bucket);