
CREATE TABLE IF NOT EXISTS public.discord_product_autopost_config (
  id smallint PRIMARY KEY DEFAULT 1,
  enabled boolean NOT NULL DEFAULT false,
  guild_id text,
  channel_id text,
  channel_type integer,
  support_button_id uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT discord_product_autopost_config_single CHECK (id = 1)
);
GRANT ALL ON public.discord_product_autopost_config TO service_role;
ALTER TABLE public.discord_product_autopost_config ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny all" ON public.discord_product_autopost_config AS RESTRICTIVE FOR ALL TO public USING (false) WITH CHECK (false);

INSERT INTO public.discord_product_autopost_config (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.discord_product_autopost_posts (
  product_id uuid PRIMARY KEY,
  message_id text,
  channel_id text,
  posted_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.discord_product_autopost_posts TO service_role;
ALTER TABLE public.discord_product_autopost_posts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny all" ON public.discord_product_autopost_posts AS RESTRICTIVE FOR ALL TO public USING (false) WITH CHECK (false);
