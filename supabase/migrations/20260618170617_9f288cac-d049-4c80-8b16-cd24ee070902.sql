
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
DROP POLICY IF EXISTS "deny all" ON public.discord_product_autopost_config;
DROP POLICY IF EXISTS "deny_all_discord_product_autopost_config" ON public.discord_product_autopost_config;
CREATE POLICY "deny_all_discord_product_autopost_config"
  ON public.discord_product_autopost_config
  AS RESTRICTIVE FOR ALL TO public
  USING (false) WITH CHECK (false);
INSERT INTO public.discord_product_autopost_config (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.discord_product_autopost_posts (
  product_id uuid PRIMARY KEY,
  message_id text,
  channel_id text,
  posted_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.discord_product_autopost_posts TO service_role;
ALTER TABLE public.discord_product_autopost_posts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "deny all" ON public.discord_product_autopost_posts;
DROP POLICY IF EXISTS "deny_all_discord_product_autopost_posts" ON public.discord_product_autopost_posts;
CREATE POLICY "deny_all_discord_product_autopost_posts"
  ON public.discord_product_autopost_posts
  AS RESTRICTIVE FOR ALL TO public
  USING (false) WITH CHECK (false);

CREATE TABLE IF NOT EXISTS public.discord_ticket_panels (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  name TEXT NOT NULL DEFAULT 'Nouveau panneau',
  guild_id TEXT NOT NULL,
  channel_id TEXT,
  category_id TEXT,
  log_channel_id TEXT,
  title TEXT NOT NULL DEFAULT 'Support',
  description TEXT NOT NULL DEFAULT 'Cliquez sur un bouton pour ouvrir un ticket.',
  color INTEGER NOT NULL DEFAULT 5793266,
  message_id TEXT,
  last_published_at TIMESTAMPTZ,
  last_error TEXT,
  enabled BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT ALL ON public.discord_ticket_panels TO service_role;
ALTER TABLE public.discord_ticket_panels ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "deny_all_discord_ticket_panels" ON public.discord_ticket_panels;
CREATE POLICY "deny_all_discord_ticket_panels"
  ON public.discord_ticket_panels
  AS RESTRICTIVE FOR ALL TO public
  USING (false) WITH CHECK (false);

CREATE TABLE IF NOT EXISTS public.discord_ticket_buttons (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  panel_id UUID NOT NULL REFERENCES public.discord_ticket_panels(id) ON DELETE CASCADE,
  position INTEGER NOT NULL DEFAULT 0,
  label TEXT NOT NULL DEFAULT 'Ouvrir un ticket',
  emoji TEXT,
  style INTEGER NOT NULL DEFAULT 1,
  allowed_role_ids TEXT[] NOT NULL DEFAULT '{}',
  channel_prefix TEXT NOT NULL DEFAULT 'ticket-',
  welcome_message TEXT NOT NULL DEFAULT 'Bonjour {user}, merci d''avoir ouvert un ticket.',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.discord_ticket_buttons
  ADD COLUMN IF NOT EXISTS required_role_ids TEXT[] NOT NULL DEFAULT '{}';
CREATE INDEX IF NOT EXISTS idx_ticket_buttons_panel
  ON public.discord_ticket_buttons(panel_id);
GRANT ALL ON public.discord_ticket_buttons TO service_role;
ALTER TABLE public.discord_ticket_buttons ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "deny_all_discord_ticket_buttons" ON public.discord_ticket_buttons;
CREATE POLICY "deny_all_discord_ticket_buttons"
  ON public.discord_ticket_buttons
  AS RESTRICTIVE FOR ALL TO public
  USING (false) WITH CHECK (false);
