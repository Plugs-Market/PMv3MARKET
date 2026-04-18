
-- Table: archive on/off par chat
CREATE TABLE public.telegram_chat_archives (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id bigint NOT NULL UNIQUE,
  is_enabled boolean NOT NULL DEFAULT true,
  enabled_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.telegram_chat_archives ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_telegram_chat_archives" ON public.telegram_chat_archives
  AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

-- Table: messages archivés (contenu chiffré)
CREATE TABLE public.telegram_archived_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id bigint NOT NULL,
  telegram_message_id bigint NOT NULL,
  message_type text NOT NULL DEFAULT 'text', -- text|photo|video|document|audio|voice|sticker
  encrypted_payload text NOT NULL, -- AES-256-GCM JSON: { text?, caption?, sender_name?, file_name?, mime_type? }
  encrypted_media_path text, -- chemin chiffré dans le bucket telegram-archives
  original_date timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(chat_id, telegram_message_id)
);

CREATE INDEX idx_telegram_archived_messages_chat ON public.telegram_archived_messages(chat_id, original_date);

ALTER TABLE public.telegram_archived_messages ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_telegram_archived_messages" ON public.telegram_archived_messages
  AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

-- Bucket privé pour médias chiffrés
INSERT INTO storage.buckets (id, name, public) VALUES ('telegram-archives', 'telegram-archives', false)
  ON CONFLICT (id) DO NOTHING;

-- Pas de policy publique => seul le service_role accède
CREATE POLICY "deny_anon_telegram_archives_select" ON storage.objects
  AS RESTRICTIVE FOR SELECT TO anon, authenticated USING (bucket_id <> 'telegram-archives');
CREATE POLICY "deny_anon_telegram_archives_insert" ON storage.objects
  AS RESTRICTIVE FOR INSERT TO anon, authenticated WITH CHECK (bucket_id <> 'telegram-archives');
CREATE POLICY "deny_anon_telegram_archives_update" ON storage.objects
  AS RESTRICTIVE FOR UPDATE TO anon, authenticated USING (bucket_id <> 'telegram-archives');
CREATE POLICY "deny_anon_telegram_archives_delete" ON storage.objects
  AS RESTRICTIVE FOR DELETE TO anon, authenticated USING (bucket_id <> 'telegram-archives');
