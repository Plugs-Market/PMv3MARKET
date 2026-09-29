CREATE TABLE IF NOT EXISTS public.telegram_star_donations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id bigint NOT NULL,
  username text,
  stars integer NOT NULL,
  payload text,
  telegram_payment_charge_id text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.telegram_star_donations TO service_role;
ALTER TABLE public.telegram_star_donations ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS telegram_star_donations_created_idx ON public.telegram_star_donations (created_at DESC);
ALTER TABLE public.telegram_config ADD COLUMN IF NOT EXISTS donations_enabled boolean NOT NULL DEFAULT true;
ALTER TABLE public.telegram_config ADD COLUMN IF NOT EXISTS donation_amounts jsonb NOT NULL DEFAULT '[50,100,250,500]'::jsonb;
ALTER TABLE public.telegram_config ADD COLUMN IF NOT EXISTS donation_welcome_text text;
ALTER TABLE public.telegram_config ADD COLUMN IF NOT EXISTS donation_thanks_text text;
ALTER TABLE public.telegram_config ADD COLUMN IF NOT EXISTS donation_min integer NOT NULL DEFAULT 1;
ALTER TABLE public.telegram_config ADD COLUMN IF NOT EXISTS donation_max integer NOT NULL DEFAULT 10000;
ALTER TABLE public.telegram_interactions ADD COLUMN IF NOT EXISTS donation_awaiting_amount_at timestamptz;