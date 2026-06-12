
-- Panels
CREATE TABLE public.discord_ticket_panels (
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
CREATE POLICY "deny_all_discord_ticket_panels" ON public.discord_ticket_panels AS RESTRICTIVE FOR ALL TO public USING (false) WITH CHECK (false);
CREATE TRIGGER trg_discord_ticket_panels_updated BEFORE UPDATE ON public.discord_ticket_panels FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Buttons
CREATE TABLE public.discord_ticket_buttons (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  panel_id UUID NOT NULL REFERENCES public.discord_ticket_panels(id) ON DELETE CASCADE,
  position INTEGER NOT NULL DEFAULT 0,
  label TEXT NOT NULL DEFAULT 'Ouvrir un ticket',
  emoji TEXT,
  style INTEGER NOT NULL DEFAULT 1, -- 1 primary, 2 secondary, 3 success, 4 danger
  allowed_role_ids TEXT[] NOT NULL DEFAULT '{}',
  channel_prefix TEXT NOT NULL DEFAULT 'ticket-',
  welcome_message TEXT NOT NULL DEFAULT 'Bonjour {user}, merci d''avoir ouvert un ticket. Un membre du staff vous répondra rapidement.',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT ALL ON public.discord_ticket_buttons TO service_role;
ALTER TABLE public.discord_ticket_buttons ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny_all_discord_ticket_buttons" ON public.discord_ticket_buttons AS RESTRICTIVE FOR ALL TO public USING (false) WITH CHECK (false);
CREATE INDEX idx_ticket_buttons_panel ON public.discord_ticket_buttons(panel_id);
CREATE TRIGGER trg_discord_ticket_buttons_updated BEFORE UPDATE ON public.discord_ticket_buttons FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Tickets
CREATE TABLE public.discord_tickets (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  panel_id UUID REFERENCES public.discord_ticket_panels(id) ON DELETE SET NULL,
  button_id UUID REFERENCES public.discord_ticket_buttons(id) ON DELETE SET NULL,
  panel_name TEXT,
  button_label TEXT,
  guild_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  channel_name TEXT,
  creator_discord_id TEXT NOT NULL,
  creator_username TEXT,
  creator_avatar_url TEXT,
  status TEXT NOT NULL DEFAULT 'open',
  opened_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  closed_at TIMESTAMPTZ,
  closed_by_discord_id TEXT,
  closed_by_username TEXT,
  pinned_message_id TEXT,
  last_synced_message_id TEXT,
  last_synced_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT ALL ON public.discord_tickets TO service_role;
ALTER TABLE public.discord_tickets ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny_all_discord_tickets" ON public.discord_tickets AS RESTRICTIVE FOR ALL TO public USING (false) WITH CHECK (false);
CREATE INDEX idx_tickets_panel ON public.discord_tickets(panel_id);
CREATE INDEX idx_tickets_status ON public.discord_tickets(status);
CREATE INDEX idx_tickets_channel ON public.discord_tickets(channel_id);
CREATE TRIGGER trg_discord_tickets_updated BEFORE UPDATE ON public.discord_tickets FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Messages (transcript)
CREATE TABLE public.discord_ticket_messages (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  ticket_id UUID NOT NULL REFERENCES public.discord_tickets(id) ON DELETE CASCADE,
  discord_message_id TEXT NOT NULL,
  author_discord_id TEXT,
  author_username TEXT,
  author_avatar_url TEXT,
  author_is_bot BOOLEAN NOT NULL DEFAULT false,
  content TEXT,
  attachments JSONB NOT NULL DEFAULT '[]',
  embeds JSONB NOT NULL DEFAULT '[]',
  message_created_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT ALL ON public.discord_ticket_messages TO service_role;
ALTER TABLE public.discord_ticket_messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny_all_discord_ticket_messages" ON public.discord_ticket_messages AS RESTRICTIVE FOR ALL TO public USING (false) WITH CHECK (false);
CREATE UNIQUE INDEX idx_ticket_messages_unique ON public.discord_ticket_messages(ticket_id, discord_message_id);
CREATE INDEX idx_ticket_messages_ticket ON public.discord_ticket_messages(ticket_id, message_created_at);
