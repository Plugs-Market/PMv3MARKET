
-- Table for encrypted group chat messages
CREATE TABLE public.group_messages (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL,
  encrypted_username TEXT NOT NULL,
  encrypted_content TEXT NOT NULL,
  message_type TEXT NOT NULL DEFAULT 'text',
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

ALTER TABLE public.group_messages ENABLE ROW LEVEL SECURITY;

-- Allow anon/authenticated to read messages (needed for realtime)
CREATE POLICY "Anyone can read group messages"
  ON public.group_messages FOR SELECT
  USING (true);

-- Only service_role inserts (via edge function)
CREATE POLICY "Service role can insert messages"
  ON public.group_messages FOR INSERT
  WITH CHECK (false);

CREATE POLICY "Service role can delete messages"
  ON public.group_messages FOR DELETE
  USING (false);

CREATE INDEX idx_group_messages_created ON public.group_messages (created_at DESC);

-- Enable realtime
ALTER PUBLICATION supabase_realtime ADD TABLE public.group_messages;

-- Table for chat bans
CREATE TABLE public.chat_bans (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL,
  username TEXT NOT NULL,
  reason TEXT DEFAULT '',
  banned_by UUID NOT NULL,
  banned_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  expires_at TIMESTAMP WITH TIME ZONE,
  is_active BOOLEAN NOT NULL DEFAULT true
);

ALTER TABLE public.chat_bans ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Only service role manages bans"
  ON public.chat_bans FOR ALL
  USING (false);

CREATE INDEX idx_chat_bans_user ON public.chat_bans (user_id, is_active);

-- Add chat_enabled column to site_settings
ALTER TABLE public.site_settings ADD COLUMN IF NOT EXISTS chat_enabled BOOLEAN NOT NULL DEFAULT true;

-- Storage bucket for chat images
INSERT INTO storage.buckets (id, name, public) VALUES ('chat-images', 'chat-images', true)
ON CONFLICT (id) DO NOTHING;

CREATE POLICY "Chat images are publicly accessible"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'chat-images');

CREATE POLICY "Service role uploads chat images"
  ON storage.objects FOR INSERT
  WITH CHECK (bucket_id = 'chat-images');
