ALTER TABLE public.telegram_captcha_challenges ADD COLUMN IF NOT EXISTS shape text;
ALTER TABLE public.telegram_captcha_challenges ADD COLUMN IF NOT EXISTS decoy_shape text;
ALTER TABLE public.telegram_captcha_challenges ADD COLUMN IF NOT EXISTS piece_size int;
ALTER TABLE public.telegram_captcha_challenges ADD COLUMN IF NOT EXISTS failed boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS telegram_captcha_challenges_chat_created_idx ON public.telegram_captcha_challenges (chat_id, created_at);