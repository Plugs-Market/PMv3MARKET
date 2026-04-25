-- Add banner videos array to site_settings
ALTER TABLE public.site_settings
ADD COLUMN IF NOT EXISTS banner_videos text[] NOT NULL DEFAULT '{}';

-- Create public storage bucket for banner videos
INSERT INTO storage.buckets (id, name, public)
VALUES ('site-banner-videos', 'site-banner-videos', true)
ON CONFLICT (id) DO NOTHING;

-- Public read access for banner videos
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects'
      AND policyname = 'Public read site-banner-videos'
  ) THEN
    CREATE POLICY "Public read site-banner-videos"
    ON storage.objects FOR SELECT
    USING (bucket_id = 'site-banner-videos');
  END IF;
END $$;