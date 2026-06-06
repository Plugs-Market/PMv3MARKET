
-- Referral system
ALTER TABLE public.app_users
  ADD COLUMN IF NOT EXISTS referral_code text;

-- Generate unique referral codes for existing users
UPDATE public.app_users
SET referral_code = 'ref' || substr(md5(id::text || random()::text), 1, 8)
WHERE referral_code IS NULL;

ALTER TABLE public.app_users
  ALTER COLUMN referral_code SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS app_users_referral_code_key
  ON public.app_users(referral_code);

-- Track referrer on telegram interactions (one Telegram profile = one sponsor max)
ALTER TABLE public.telegram_interactions
  ADD COLUMN IF NOT EXISTS referred_by_user_id uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS referred_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_telegram_interactions_referrer
  ON public.telegram_interactions(referred_by_user_id);

-- Default for new users
CREATE OR REPLACE FUNCTION public.set_referral_code_default()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.referral_code IS NULL OR NEW.referral_code = '' THEN
    NEW.referral_code := 'ref' || substr(md5(COALESCE(NEW.id::text, gen_random_uuid()::text) || random()::text || clock_timestamp()::text), 1, 8);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_app_users_referral_code ON public.app_users;
CREATE TRIGGER trg_app_users_referral_code
  BEFORE INSERT ON public.app_users
  FOR EACH ROW EXECUTE FUNCTION public.set_referral_code_default();
