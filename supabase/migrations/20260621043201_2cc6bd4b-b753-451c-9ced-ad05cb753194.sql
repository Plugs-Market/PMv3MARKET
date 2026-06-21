
-- Add per-Telegram-profile referral system
ALTER TABLE public.telegram_interactions
  ADD COLUMN IF NOT EXISTS referral_code text,
  ADD COLUMN IF NOT EXISTS referred_by_chat_id bigint,
  ADD COLUMN IF NOT EXISTS tg_referred_at timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS telegram_interactions_referral_code_key
  ON public.telegram_interactions (referral_code)
  WHERE referral_code IS NOT NULL;

CREATE INDEX IF NOT EXISTS telegram_interactions_referred_by_chat_id_idx
  ON public.telegram_interactions (referred_by_chat_id);

CREATE OR REPLACE FUNCTION public.set_telegram_referral_code_default()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.referral_code IS NULL OR NEW.referral_code = '' THEN
    NEW.referral_code := 'tg' || substr(
      md5(COALESCE(NEW.chat_id::text, gen_random_uuid()::text) || random()::text || clock_timestamp()::text),
      1, 8
    );
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_set_telegram_referral_code ON public.telegram_interactions;
CREATE TRIGGER trg_set_telegram_referral_code
BEFORE INSERT ON public.telegram_interactions
FOR EACH ROW
EXECUTE FUNCTION public.set_telegram_referral_code_default();

-- Backfill existing rows
UPDATE public.telegram_interactions
SET referral_code = 'tg' || substr(md5(chat_id::text || random()::text || clock_timestamp()::text), 1, 8)
WHERE referral_code IS NULL;
