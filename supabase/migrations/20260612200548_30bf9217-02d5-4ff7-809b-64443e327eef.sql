
ALTER TABLE public.discord_automod_word_filters
  ADD COLUMN IF NOT EXISTS timeout_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS kick_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS ban_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS ban_seconds integer NOT NULL DEFAULT 0;

-- Backfill timeout_enabled from legacy timeout_seconds
UPDATE public.discord_automod_word_filters
  SET timeout_enabled = true
  WHERE timeout_seconds > 0 AND timeout_enabled = false;

CREATE TABLE IF NOT EXISTS public.discord_pending_unbans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  guild_id text NOT NULL,
  user_id text NOT NULL,
  unban_at timestamptz NOT NULL,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT ALL ON public.discord_pending_unbans TO service_role;
ALTER TABLE public.discord_pending_unbans ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny_all_pending_unbans" ON public.discord_pending_unbans
  AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

CREATE INDEX IF NOT EXISTS idx_pending_unbans_due ON public.discord_pending_unbans(unban_at);
CREATE UNIQUE INDEX IF NOT EXISTS uq_pending_unbans_guild_user ON public.discord_pending_unbans(guild_id, user_id);
