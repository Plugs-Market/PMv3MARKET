
ALTER TABLE public.app_users
  ADD COLUMN IF NOT EXISTS points_balance integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS referral_points_claimed integer NOT NULL DEFAULT 0;

ALTER TABLE public.referral_tiers
  ADD COLUMN IF NOT EXISTS points_reward integer NOT NULL DEFAULT 0;
