CREATE TABLE public.discord_config (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  bot_token_encrypted TEXT,
  application_id TEXT,
  bot_username TEXT,
  bot_name TEXT,
  bot_avatar TEXT,
  is_connected BOOLEAN NOT NULL DEFAULT false,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT ALL ON public.discord_config TO service_role;

ALTER TABLE public.discord_config ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_discord_config" ON public.discord_config
  AS RESTRICTIVE FOR ALL
  TO anon, authenticated
  USING (false) WITH CHECK (false);

INSERT INTO public.discord_config (id) VALUES (1) ON CONFLICT DO NOTHING;