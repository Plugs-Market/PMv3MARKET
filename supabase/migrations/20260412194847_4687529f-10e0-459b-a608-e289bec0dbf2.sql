-- Add video_urls array column to products
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS video_urls text[] NOT NULL DEFAULT '{}';

-- Add is_active column to social_links
ALTER TABLE public.social_links ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;