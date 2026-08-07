ALTER TABLE public.discord_member_events_config
  ADD COLUMN IF NOT EXISTS last_member_count integer;