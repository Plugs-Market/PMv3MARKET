ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS image_group_ids text[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS video_group_ids text[] NOT NULL DEFAULT '{}'::text[];