
CREATE TABLE public.discord_member_events_config (
  guild_id TEXT PRIMARY KEY,
  guild_name TEXT,
  enabled BOOLEAN NOT NULL DEFAULT false,
  primed BOOLEAN NOT NULL DEFAULT false,
  join_enabled BOOLEAN NOT NULL DEFAULT true,
  join_channel_id TEXT,
  join_content TEXT DEFAULT '',
  join_embeds JSONB NOT NULL DEFAULT '[]'::jsonb,
  join_components JSONB NOT NULL DEFAULT '[]'::jsonb,
  leave_enabled BOOLEAN NOT NULL DEFAULT true,
  leave_channel_id TEXT,
  leave_content TEXT DEFAULT '',
  leave_embeds JSONB NOT NULL DEFAULT '[]'::jsonb,
  leave_components JSONB NOT NULL DEFAULT '[]'::jsonb,
  last_polled_at TIMESTAMPTZ,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT ALL ON public.discord_member_events_config TO service_role;
ALTER TABLE public.discord_member_events_config ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny all members events config" ON public.discord_member_events_config AS RESTRICTIVE FOR ALL TO public USING (false) WITH CHECK (false);
CREATE TRIGGER trg_dmec_updated BEFORE UPDATE ON public.discord_member_events_config
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TABLE public.discord_member_snapshot (
  guild_id TEXT NOT NULL,
  member_id TEXT NOT NULL,
  seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (guild_id, member_id)
);
CREATE INDEX idx_dms_guild ON public.discord_member_snapshot(guild_id);
GRANT ALL ON public.discord_member_snapshot TO service_role;
ALTER TABLE public.discord_member_snapshot ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny all member snapshot" ON public.discord_member_snapshot AS RESTRICTIVE FOR ALL TO public USING (false) WITH CHECK (false);

CREATE TABLE public.discord_member_event_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  guild_id TEXT NOT NULL,
  member_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  channel_id TEXT,
  message_id TEXT,
  status TEXT NOT NULL,
  error TEXT,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_dmer_guild ON public.discord_member_event_runs(guild_id, sent_at DESC);
GRANT ALL ON public.discord_member_event_runs TO service_role;
ALTER TABLE public.discord_member_event_runs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny all member event runs" ON public.discord_member_event_runs AS RESTRICTIVE FOR ALL TO public USING (false) WITH CHECK (false);
