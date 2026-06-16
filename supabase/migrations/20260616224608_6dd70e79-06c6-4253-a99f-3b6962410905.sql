ALTER TABLE public.discord_link_intents
  ADD COLUMN IF NOT EXISTS session_token_hash text,
  ADD COLUMN IF NOT EXISTS pending_discord_id text,
  ADD COLUMN IF NOT EXISTS pending_payload jsonb,
  ADD COLUMN IF NOT EXISTS pending_at timestamptz;