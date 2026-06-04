
CREATE TABLE public.media_albums (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  description text,
  cover_bucket text,
  cover_path text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.media_albums TO service_role;
ALTER TABLE public.media_albums ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny all media_albums" ON public.media_albums AS RESTRICTIVE FOR ALL USING (false) WITH CHECK (false);

CREATE TABLE public.media_album_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  album_id uuid NOT NULL REFERENCES public.media_albums(id) ON DELETE CASCADE,
  bucket text NOT NULL,
  path text NOT NULL,
  added_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(album_id, bucket, path)
);
CREATE INDEX media_album_items_album_idx ON public.media_album_items(album_id);
GRANT ALL ON public.media_album_items TO service_role;
ALTER TABLE public.media_album_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny all media_album_items" ON public.media_album_items AS RESTRICTIVE FOR ALL USING (false) WITH CHECK (false);

CREATE TRIGGER update_media_albums_updated_at
  BEFORE UPDATE ON public.media_albums
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
