ALTER TABLE public.site_settings
ADD COLUMN IF NOT EXISTS chat_reopen_at timestamptz NULL;