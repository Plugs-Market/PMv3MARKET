-- ============ Réglages du jeu ============
ALTER TABLE public.site_settings
  ADD COLUMN IF NOT EXISTS rocket_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS rocket_house_edge_percent numeric(5,2) NOT NULL DEFAULT 3,
  ADD COLUMN IF NOT EXISTS rocket_min_bet_eur numeric(12,2) NOT NULL DEFAULT 0.10,
  ADD COLUMN IF NOT EXISTS rocket_max_bet_eur numeric(12,2) NOT NULL DEFAULT 1000,
  ADD COLUMN IF NOT EXISTS rocket_max_payout_eur numeric(12,2) NOT NULL DEFAULT 5000,
  ADD COLUMN IF NOT EXISTS rocket_betting_seconds integer NOT NULL DEFAULT 8;

-- ============ Manches ============
CREATE SEQUENCE IF NOT EXISTS public.rocket_round_nonce_seq;

CREATE TABLE IF NOT EXISTS public.rocket_rounds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nonce bigint NOT NULL DEFAULT nextval('public.rocket_round_nonce_seq'),
  seed_hash text NOT NULL,
  phase text NOT NULL DEFAULT 'betting',
  betting_ends_at timestamptz NOT NULL,
  started_at timestamptz,
  crashed_at timestamptz,
  crash_multiplier numeric(12,2),
  server_seed_revealed text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS rocket_rounds_nonce_idx ON public.rocket_rounds (nonce DESC);

GRANT SELECT ON public.rocket_rounds TO anon, authenticated;
GRANT ALL ON public.rocket_rounds TO service_role;
ALTER TABLE public.rocket_rounds ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Rocket rounds are public" ON public.rocket_rounds FOR SELECT USING (true);

-- Secrets de manche : jamais exposés à l'API Data
CREATE TABLE IF NOT EXISTS public.rocket_round_secrets (
  round_id uuid PRIMARY KEY REFERENCES public.rocket_rounds(id) ON DELETE CASCADE,
  server_seed text NOT NULL,
  crash_multiplier numeric(12,2) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.rocket_round_secrets TO service_role;
ALTER TABLE public.rocket_round_secrets ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Rocket secrets deny all" ON public.rocket_round_secrets AS RESTRICTIVE FOR ALL USING (false) WITH CHECK (false);

-- ============ Mises ============
CREATE TABLE IF NOT EXISTS public.rocket_bets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  round_id uuid NOT NULL REFERENCES public.rocket_rounds(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.app_users(id) ON DELETE CASCADE,
  username text,
  amount_eur numeric(12,2) NOT NULL,
  auto_cashout numeric(12,2),
  cashout_multiplier numeric(12,2),
  payout_eur numeric(12,2),
  cashed_out_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (round_id, user_id)
);
CREATE INDEX IF NOT EXISTS rocket_bets_round_idx ON public.rocket_bets (round_id);
CREATE INDEX IF NOT EXISTS rocket_bets_user_idx ON public.rocket_bets (user_id, created_at DESC);

GRANT SELECT ON public.rocket_bets TO anon, authenticated;
GRANT ALL ON public.rocket_bets TO service_role;
ALTER TABLE public.rocket_bets ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Rocket bets are public" ON public.rocket_bets FOR SELECT USING (true);

-- ============ Règlement d'une manche ============
CREATE OR REPLACE FUNCTION public.rocket_settle_round(p_round uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_growth constant numeric := 0.075;
  v_crash numeric;
  v_seed text;
  v_started timestamptz;
  v_max numeric;
  r record;
  v_payout numeric;
BEGIN
  SELECT started_at INTO v_started FROM public.rocket_rounds WHERE id = p_round FOR UPDATE;
  IF v_started IS NULL THEN RETURN; END IF;

  SELECT crash_multiplier, server_seed INTO v_crash, v_seed
    FROM public.rocket_round_secrets WHERE round_id = p_round;
  IF v_crash IS NULL THEN RETURN; END IF;

  SELECT COALESCE(rocket_max_payout_eur, 5000) INTO v_max FROM public.site_settings WHERE id = 1;
  v_max := COALESCE(v_max, 5000);

  FOR r IN
    SELECT * FROM public.rocket_bets
     WHERE round_id = p_round
       AND cashout_multiplier IS NULL
       AND auto_cashout IS NOT NULL
       AND auto_cashout > 1
       AND auto_cashout < v_crash
  LOOP
    v_payout := LEAST(round(r.amount_eur * r.auto_cashout, 2), v_max);
    UPDATE public.rocket_bets
       SET cashout_multiplier = r.auto_cashout,
           payout_eur = v_payout,
           cashed_out_at = v_started + make_interval(secs => ln(r.auto_cashout) / v_growth)
     WHERE id = r.id;
    UPDATE public.app_users
       SET balance_eur = COALESCE(balance_eur, 0) + v_payout
     WHERE id = r.user_id;
  END LOOP;

  UPDATE public.rocket_bets
     SET payout_eur = 0
   WHERE round_id = p_round AND cashout_multiplier IS NULL;

  UPDATE public.rocket_rounds
     SET phase = 'crashed',
         crashed_at = v_started + make_interval(secs => ln(v_crash) / v_growth),
         crash_multiplier = v_crash,
         server_seed_revealed = v_seed,
         updated_at = now()
   WHERE id = p_round;
END;
$$;

-- ============ Avancement des manches ============
CREATE OR REPLACE FUNCTION public.rocket_tick(p_seed text, p_hash text, p_crash numeric)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_growth constant numeric := 0.075;
  v_now timestamptz := now();
  v_betting integer;
  v_round public.rocket_rounds%ROWTYPE;
  v_crash numeric;
BEGIN
  SELECT COALESCE(rocket_betting_seconds, 8) INTO v_betting FROM public.site_settings WHERE id = 1;
  v_betting := GREATEST(3, LEAST(60, COALESCE(v_betting, 8)));

  SELECT * INTO v_round FROM public.rocket_rounds ORDER BY nonce DESC LIMIT 1 FOR UPDATE;

  IF v_round.id IS NOT NULL AND v_round.phase = 'betting' AND v_now >= v_round.betting_ends_at THEN
    UPDATE public.rocket_rounds
       SET phase = 'flying', started_at = betting_ends_at, updated_at = now()
     WHERE id = v_round.id
    RETURNING * INTO v_round;
  END IF;

  IF v_round.id IS NOT NULL AND v_round.phase = 'flying' THEN
    SELECT crash_multiplier INTO v_crash FROM public.rocket_round_secrets WHERE round_id = v_round.id;
    IF v_crash IS NOT NULL
       AND v_now >= v_round.started_at + make_interval(secs => ln(v_crash) / v_growth) THEN
      PERFORM public.rocket_settle_round(v_round.id);
      SELECT * INTO v_round FROM public.rocket_rounds WHERE id = v_round.id;
    END IF;
  END IF;

  IF v_round.id IS NULL
     OR (v_round.phase = 'crashed' AND v_now >= COALESCE(v_round.crashed_at, v_now) + interval '5 seconds') THEN
    INSERT INTO public.rocket_rounds (seed_hash, phase, betting_ends_at)
    VALUES (p_hash, 'betting', v_now + make_interval(secs => v_betting))
    RETURNING * INTO v_round;
    INSERT INTO public.rocket_round_secrets (round_id, server_seed, crash_multiplier)
    VALUES (v_round.id, p_seed, GREATEST(1.00, LEAST(1000, p_crash)));
  END IF;

  RETURN jsonb_build_object(
    'id', v_round.id,
    'nonce', v_round.nonce,
    'seed_hash', v_round.seed_hash,
    'phase', v_round.phase,
    'betting_ends_at', v_round.betting_ends_at,
    'started_at', v_round.started_at,
    'crashed_at', v_round.crashed_at,
    'crash_multiplier', v_round.crash_multiplier,
    'server_seed_revealed', v_round.server_seed_revealed,
    'server_time', v_now
  );
END;
$$;

-- ============ Poser une mise ============
CREATE OR REPLACE FUNCTION public.rocket_place_bet(
  p_user uuid, p_round uuid, p_amount numeric, p_auto numeric, p_username text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_round public.rocket_rounds%ROWTYPE;
  v_min numeric; v_max numeric; v_enabled boolean;
  v_balance numeric;
  v_amount numeric;
BEGIN
  SELECT COALESCE(rocket_enabled, false), COALESCE(rocket_min_bet_eur, 0.10), COALESCE(rocket_max_bet_eur, 1000)
    INTO v_enabled, v_min, v_max FROM public.site_settings WHERE id = 1;
  IF NOT COALESCE(v_enabled, false) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'game_disabled');
  END IF;

  v_amount := round(COALESCE(p_amount, 0), 2);
  IF v_amount < COALESCE(v_min, 0.10) OR v_amount > COALESCE(v_max, 1000) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_amount', 'min', v_min, 'max', v_max);
  END IF;

  SELECT * INTO v_round FROM public.rocket_rounds WHERE id = p_round FOR UPDATE;
  IF v_round.id IS NULL OR v_round.phase <> 'betting' OR now() >= v_round.betting_ends_at THEN
    RETURN jsonb_build_object('ok', false, 'error', 'betting_closed');
  END IF;

  SELECT COALESCE(balance_eur, 0) INTO v_balance FROM public.app_users WHERE id = p_user FOR UPDATE;
  IF v_balance IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'user_not_found');
  END IF;
  IF v_balance < v_amount THEN
    RETURN jsonb_build_object('ok', false, 'error', 'insufficient_balance', 'balance', v_balance);
  END IF;

  BEGIN
    INSERT INTO public.rocket_bets (round_id, user_id, username, amount_eur, auto_cashout)
    VALUES (p_round, p_user, p_username, v_amount,
            CASE WHEN p_auto IS NULL OR p_auto <= 1 THEN NULL ELSE round(p_auto, 2) END);
  EXCEPTION WHEN unique_violation THEN
    RETURN jsonb_build_object('ok', false, 'error', 'already_bet');
  END;

  UPDATE public.app_users SET balance_eur = COALESCE(balance_eur, 0) - v_amount
   WHERE id = p_user
  RETURNING balance_eur INTO v_balance;

  RETURN jsonb_build_object('ok', true, 'balance', v_balance, 'amount', v_amount);
END;
$$;

-- ============ Encaisser ============
CREATE OR REPLACE FUNCTION public.rocket_cashout(p_user uuid, p_round uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_growth constant numeric := 0.075;
  v_round public.rocket_rounds%ROWTYPE;
  v_bet public.rocket_bets%ROWTYPE;
  v_crash numeric; v_max numeric;
  v_elapsed numeric; v_mult numeric; v_payout numeric; v_balance numeric;
BEGIN
  SELECT * INTO v_round FROM public.rocket_rounds WHERE id = p_round;
  IF v_round.id IS NULL OR v_round.phase <> 'flying' OR v_round.started_at IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_flying');
  END IF;

  SELECT * INTO v_bet FROM public.rocket_bets
    WHERE round_id = p_round AND user_id = p_user FOR UPDATE;
  IF v_bet.id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'no_bet');
  END IF;
  IF v_bet.cashout_multiplier IS NOT NULL THEN
    RETURN jsonb_build_object('ok', true, 'already', true,
      'multiplier', v_bet.cashout_multiplier, 'payout', v_bet.payout_eur);
  END IF;

  SELECT crash_multiplier INTO v_crash FROM public.rocket_round_secrets WHERE round_id = p_round;
  SELECT COALESCE(rocket_max_payout_eur, 5000) INTO v_max FROM public.site_settings WHERE id = 1;
  v_max := COALESCE(v_max, 5000);

  v_elapsed := GREATEST(0, EXTRACT(EPOCH FROM (now() - v_round.started_at)));
  v_mult := floor(exp(v_growth * v_elapsed) * 100) / 100;

  IF v_crash IS NULL OR v_mult >= v_crash THEN
    RETURN jsonb_build_object('ok', false, 'error', 'too_late');
  END IF;

  v_payout := LEAST(round(v_bet.amount_eur * v_mult, 2), v_max);

  UPDATE public.rocket_bets
     SET cashout_multiplier = v_mult, payout_eur = v_payout, cashed_out_at = now()
   WHERE id = v_bet.id;

  UPDATE public.app_users SET balance_eur = COALESCE(balance_eur, 0) + v_payout
   WHERE id = p_user
  RETURNING balance_eur INTO v_balance;

  RETURN jsonb_build_object('ok', true, 'multiplier', v_mult, 'payout', v_payout, 'balance', v_balance);
END;
$$;

-- Ces fonctions manipulent des soldes : serveur uniquement.
REVOKE ALL ON FUNCTION public.rocket_settle_round(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rocket_tick(text, text, numeric) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rocket_place_bet(uuid, uuid, numeric, numeric, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rocket_cashout(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rocket_settle_round(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.rocket_tick(text, text, numeric) TO service_role;
GRANT EXECUTE ON FUNCTION public.rocket_place_bet(uuid, uuid, numeric, numeric, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.rocket_cashout(uuid, uuid) TO service_role;

-- Direct (temps réel)
ALTER TABLE public.rocket_rounds REPLICA IDENTITY FULL;
ALTER TABLE public.rocket_bets REPLICA IDENTITY FULL;
DO $$
BEGIN
  BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.rocket_rounds;
  EXCEPTION WHEN duplicate_object THEN NULL; END;
  BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.rocket_bets;
  EXCEPTION WHEN duplicate_object THEN NULL; END;
END $$;