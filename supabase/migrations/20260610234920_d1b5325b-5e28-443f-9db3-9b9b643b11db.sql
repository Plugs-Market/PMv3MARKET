
CREATE TABLE public.discord_announcements (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  name TEXT NOT NULL DEFAULT 'Nouvelle annonce',
  guild_id TEXT,
  channel_id TEXT,
  content TEXT DEFAULT '',
  embeds JSONB NOT NULL DEFAULT '[]'::jsonb,
  components JSONB NOT NULL DEFAULT '[]'::jsonb,
  schedule_enabled BOOLEAN NOT NULL DEFAULT false,
  schedule_paused BOOLEAN NOT NULL DEFAULT false,
  schedule_interval_minutes INTEGER NOT NULL DEFAULT 60,
  schedule_next_run_at TIMESTAMPTZ,
  last_sent_at TIMESTAMPTZ,
  last_message_id TEXT,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT ALL ON public.discord_announcements TO service_role;
ALTER TABLE public.discord_announcements ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny_all_discord_announcements" ON public.discord_announcements AS RESTRICTIVE FOR ALL TO public USING (false) WITH CHECK (false);

CREATE INDEX idx_discord_announcements_schedule ON public.discord_announcements(schedule_enabled, schedule_paused, schedule_next_run_at);

CREATE TRIGGER trg_discord_announcements_updated
BEFORE UPDATE ON public.discord_announcements
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TABLE public.discord_announcement_runs (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  announcement_id UUID REFERENCES public.discord_announcements(id) ON DELETE CASCADE,
  guild_id TEXT,
  channel_id TEXT,
  message_id TEXT,
  status TEXT NOT NULL,
  error TEXT,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT ALL ON public.discord_announcement_runs TO service_role;
ALTER TABLE public.discord_announcement_runs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny_all_discord_announcement_runs" ON public.discord_announcement_runs AS RESTRICTIVE FOR ALL TO public USING (false) WITH CHECK (false);

CREATE INDEX idx_discord_announcement_runs_ann ON public.discord_announcement_runs(announcement_id, sent_at DESC);
