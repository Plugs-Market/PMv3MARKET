-- ============ Réglages des joueurs d'ambiance ============
ALTER TABLE public.site_settings
  ADD COLUMN IF NOT EXISTS rocket_bots_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS rocket_bots_min integer NOT NULL DEFAULT 5,
  ADD COLUMN IF NOT EXISTS rocket_bots_max integer NOT NULL DEFAULT 15,
  ADD COLUMN IF NOT EXISTS rocket_bots_min_bet_eur numeric(12,2) NOT NULL DEFAULT 0.10,
  ADD COLUMN IF NOT EXISTS rocket_bots_max_bet_eur numeric(12,2) NOT NULL DEFAULT 50.00;

-- ============ Mises simulées des bots ============
CREATE TABLE IF NOT EXISTS public.rocket_bot_bets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  round_id uuid NOT NULL REFERENCES public.rocket_rounds(id) ON DELETE CASCADE,
  username text,
  amount_eur numeric(12,2) NOT NULL,
  auto_cashout numeric(12,2),
  cashout_multiplier numeric(12,2),
  payout_eur numeric(12,2),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS rocket_bot_bets_round_idx ON public.rocket_bot_bets (round_id);

GRANT ALL ON public.rocket_bot_bets TO service_role;
ALTER TABLE public.rocket_bot_bets ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Rocket bot bets deny all" ON public.rocket_bot_bets AS RESTRICTIVE FOR ALL USING (false) WITH CHECK (false);

-- Mise à jour de la ligne site_settings par défaut si elle n'a pas encore les colonnes
UPDATE public.site_settings
   SET rocket_bots_enabled = COALESCE(rocket_bots_enabled, true),
       rocket_bots_min = COALESCE(rocket_bots_min, 5),
       rocket_bots_max = COALESCE(rocket_bots_max, 15),
       rocket_bots_min_bet_eur = COALESCE(rocket_bots_min_bet_eur, 0.10),
       rocket_bots_max_bet_eur = COALESCE(rocket_bots_max_bet_eur, 50.00);