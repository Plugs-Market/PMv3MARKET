CREATE TABLE public.telegram_media_file_ids (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  bot_token_hash text NOT NULL,
  bucket text NOT NULL,
  path text NOT NULL,
  media_type text NOT NULL CHECK (media_type IN ('photo','video','document')),
  file_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (bot_token_hash, bucket, path, media_type)
);

CREATE INDEX telegram_media_file_ids_lookup_idx ON public.telegram_media_file_ids(bot_token_hash, bucket, path);

GRANT ALL ON public.telegram_media_file_ids TO service_role;

ALTER TABLE public.telegram_media_file_ids ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny all telegram_media_file_ids" ON public.telegram_media_file_ids
  AS RESTRICTIVE FOR ALL USING (false) WITH CHECK (false);

CREATE TRIGGER trg_telegram_media_file_ids_updated
  BEFORE UPDATE ON public.telegram_media_file_ids
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();