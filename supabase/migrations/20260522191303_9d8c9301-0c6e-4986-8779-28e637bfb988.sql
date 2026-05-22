
-- Sticker packs
CREATE TABLE public.sticker_packs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  cover_url text,
  position integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.sticker_packs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Public read sticker_packs" ON public.sticker_packs FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "deny_write_sticker_packs" ON public.sticker_packs AS RESTRICTIVE FOR INSERT TO anon, authenticated WITH CHECK (false);
CREATE POLICY "deny_update_sticker_packs" ON public.sticker_packs AS RESTRICTIVE FOR UPDATE TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY "deny_delete_sticker_packs" ON public.sticker_packs AS RESTRICTIVE FOR DELETE TO anon, authenticated USING (false);

-- Stickers
CREATE TABLE public.stickers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pack_id uuid NOT NULL REFERENCES public.sticker_packs(id) ON DELETE CASCADE,
  image_url text NOT NULL,
  emoji text,
  position integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_stickers_pack ON public.stickers(pack_id, position);
ALTER TABLE public.stickers ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Public read stickers" ON public.stickers FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "deny_write_stickers" ON public.stickers AS RESTRICTIVE FOR INSERT TO anon, authenticated WITH CHECK (false);
CREATE POLICY "deny_update_stickers" ON public.stickers AS RESTRICTIVE FOR UPDATE TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY "deny_delete_stickers" ON public.stickers AS RESTRICTIVE FOR DELETE TO anon, authenticated USING (false);

-- Custom emoji packs
CREATE TABLE public.custom_emoji_packs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  position integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.custom_emoji_packs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Public read custom_emoji_packs" ON public.custom_emoji_packs FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "deny_write_custom_emoji_packs" ON public.custom_emoji_packs AS RESTRICTIVE FOR INSERT TO anon, authenticated WITH CHECK (false);
CREATE POLICY "deny_update_custom_emoji_packs" ON public.custom_emoji_packs AS RESTRICTIVE FOR UPDATE TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY "deny_delete_custom_emoji_packs" ON public.custom_emoji_packs AS RESTRICTIVE FOR DELETE TO anon, authenticated USING (false);

-- Custom emojis
CREATE TABLE public.custom_emojis (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pack_id uuid NOT NULL REFERENCES public.custom_emoji_packs(id) ON DELETE CASCADE,
  shortcode text NOT NULL,
  image_url text NOT NULL,
  position integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (pack_id, shortcode)
);
CREATE INDEX idx_custom_emojis_pack ON public.custom_emojis(pack_id, position);
ALTER TABLE public.custom_emojis ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Public read custom_emojis" ON public.custom_emojis FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "deny_write_custom_emojis" ON public.custom_emojis AS RESTRICTIVE FOR INSERT TO anon, authenticated WITH CHECK (false);
CREATE POLICY "deny_update_custom_emojis" ON public.custom_emojis AS RESTRICTIVE FOR UPDATE TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY "deny_delete_custom_emojis" ON public.custom_emojis AS RESTRICTIVE FOR DELETE TO anon, authenticated USING (false);

-- updated_at trigger
CREATE TRIGGER trg_sticker_packs_updated BEFORE UPDATE ON public.sticker_packs FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_custom_emoji_packs_updated BEFORE UPDATE ON public.custom_emoji_packs FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Public bucket for stickers/emojis
INSERT INTO storage.buckets (id, name, public) VALUES ('chat-stickers', 'chat-stickers', true)
ON CONFLICT (id) DO UPDATE SET public = true;

CREATE POLICY "Public read chat-stickers" ON storage.objects FOR SELECT TO anon, authenticated USING (bucket_id = 'chat-stickers');
