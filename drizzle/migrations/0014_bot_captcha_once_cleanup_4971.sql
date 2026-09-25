ALTER TABLE public.telegram_interactions ADD COLUMN IF NOT EXISTS captcha_verified_at timestamptz;
ALTER TABLE public.telegram_interactions ADD COLUMN IF NOT EXISTS bot_cleanup_message_ids bigint[] DEFAULT '{}'::bigint[];
NOTIFY pgrst, 'reload schema';