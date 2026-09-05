ALTER TABLE public.site_settings
  ADD COLUMN IF NOT EXISTS rocket_game_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS rocket_game_url text,
  ADD COLUMN IF NOT EXISTS rocket_game_label text DEFAULT 'Rocket',
  ADD COLUMN IF NOT EXISTS rocket_game_description text;