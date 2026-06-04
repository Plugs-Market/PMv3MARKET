CREATE TABLE public.media_metadata (
  bucket TEXT NOT NULL,
  path TEXT NOT NULL,
  title TEXT,
  description TEXT,
  tags TEXT[] NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (bucket, path)
);
GRANT ALL ON public.media_metadata TO service_role;
ALTER TABLE public.media_metadata ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny all media_metadata" ON public.media_metadata FOR ALL USING (false) WITH CHECK (false);
CREATE TRIGGER trg_media_metadata_updated BEFORE UPDATE ON public.media_metadata FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();