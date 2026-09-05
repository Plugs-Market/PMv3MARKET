-- ============ Cagnotte du jeu Rocket ============
CREATE TABLE public.rocket_bankroll (
  id integer PRIMARY KEY DEFAULT 1,
  balance_eur numeric NOT NULL DEFAULT 0,
  total_in_eur numeric NOT NULL DEFAULT 0,
  total_out_eur numeric NOT NULL DEFAULT 0,
  total_admin_in_eur numeric NOT NULL DEFAULT 0,
  total_admin_out_eur numeric NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT rocket_bankroll_single_row CHECK (id = 1)
);
GRANT ALL ON public.rocket_bankroll TO service_role;
ALTER TABLE public.rocket_bankroll ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Rocket bankroll is server only" ON public.rocket_bankroll
  AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

INSERT INTO public.rocket_bankroll (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

CREATE TRIGGER update_rocket_bankroll_updated_at
BEFORE UPDATE ON public.rocket_bankroll
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TABLE public.rocket_bankroll_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  type text NOT NULL CHECK (type IN ('bet', 'payout', 'refund', 'admin_deposit', 'admin_withdraw')),
  amount_eur numeric NOT NULL,
  balance_after_eur numeric NOT NULL,
  round_id uuid REFERENCES public.rocket_rounds(id) ON DELETE SET NULL,
  user_id uuid,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.rocket_bankroll_ledger TO service_role;
ALTER TABLE public.rocket_bankroll_ledger ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Rocket ledger is server only" ON public.rocket_bankroll_ledger
  AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

CREATE INDEX rocket_bankroll_ledger_created_idx ON public.rocket_bankroll_ledger (created_at DESC);
CREATE INDEX rocket_bankroll_ledger_round_idx ON public.rocket_bankroll_ledger (round_id);

ALTER TABLE public.rocket_bets
  ADD COLUMN IF NOT EXISTS capped boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS requested_payout_eur numeric;

-- ============ Mouvement de cagnotte (helper interne) ============
CREATE OR REPLACE FUNCTION public.rocket_bankroll_move(
  p_type text, p_amount numeric, p_round uuid, p_user uuid, p_note text
)
RETURNS numeric
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_balance numeric;
BEGIN
  INSERT INTO public.rocket_bankroll (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
  SELECT balance_eur INTO v_balance FROM public.rocket_bankroll WHERE id = 1 FOR UPDATE;
  v_balance := round(COALESCE(v_balance, 0) + p_amount, 2);

  UPDATE public.rocket_bankroll
     SET balance_eur = v_balance,
         total_in_eur = total_in_eur + CASE WHEN p_type = 'bet' THEN p_amount ELSE 0 END,
         total_out_eur = total_out_eur + CASE WHEN p_type = 'payout' THEN -p_amount ELSE 0 END,
         total_admin_in_eur = total_admin_in_eur + CASE WHEN p_type = 'admin_deposit' THEN p_amount ELSE 0 END,
         total_admin_out_eur = total_admin_out_eur + CASE WHEN p_type = 'admin_withdraw' THEN -p_amount ELSE 0 END,
         updated_at = now()
   WHERE id = 1;

  INSERT INTO public.rocket_bankroll_ledger (type, amount_eur, balance_after_eur, round_id, user_id, note)
  VALUES (p_type, round(p_amount, 2), v_balance, p_round, p_user, p_note);

  RETURN v_balance;
END;
$$;

-- ============ Dépôt / retrait admin ============
CREATE OR REPLACE FUNCTION public.rocket_bankroll_adjust(p_type text, p_amount numeric, p_note text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_amount numeric := round(COALESCE(p_amount, 0), 2);
  v_balance numeric;
BEGIN
  IF p_type NOT IN ('admin_deposit', 'admin_withdraw') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_type');
  END IF;
  IF v_amount <= 0 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_amount');
  END IF;

  INSERT INTO public.rocket_bankroll (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
  SELECT balance_eur INTO v_balance FROM public.rocket_bankroll WHERE id = 1;

  IF p_type = 'admin_withdraw' AND COALESCE(v_balance, 0) < v_amount THEN
    RETURN jsonb_build_object('ok', false, 'error', 'insufficient_bankroll', 'balance', COALESCE(v_balance, 0));
  END IF;

  v_balance := public.rocket_bankroll_move(
    p_type,
    CASE WHEN p_type = 'admin_deposit' THEN v_amount ELSE -v_amount END,
    NULL, NULL, NULLIF(left(COALESCE(p_note, ''), 200), '')
  );

  RETURN jsonb_build_object('ok', true, 'balance', v_balance);
END;
$$;

-- ============ Règlement d'une manche (auto-encaissement) ============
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
  v_wanted numeric;
  v_pot numeric;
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
     ORDER BY created_at
  LOOP
    v_wanted := LEAST(round(r.amount_eur * r.auto_cashout, 2), v_max);
    SELECT COALESCE(balance_eur, 0) INTO v_pot FROM public.rocket_bankroll WHERE id = 1;
    v_payout := GREATEST(0, LEAST(v_wanted, COALESCE(v_pot, 0)));

    UPDATE public.rocket_bets
       SET cashout_multiplier = r.auto_cashout,
           payout_eur = v_payout,
           requested_payout_eur = v_wanted,
           capped = (v_payout < v_wanted),
           cashed_out_at = v_started + make_interval(secs => ln(r.auto_cashout) / v_growth)
     WHERE id = r.id;

    IF v_payout > 0 THEN
      PERFORM public.rocket_bankroll_move('payout', -v_payout, p_round, r.user_id, NULL);
      UPDATE public.app_users
         SET balance_eur = COALESCE(balance_eur, 0) + v_payout
       WHERE id = r.user_id;
    END IF;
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

  PERFORM public.rocket_bankroll_move('bet', v_amount, p_round, p_user, NULL);

  RETURN jsonb_build_object('ok', true, 'balance', v_balance, 'amount', v_amount);
END;
$$;

-- ============ Annuler une mise ============
CREATE OR REPLACE FUNCTION public.rocket_cancel_bet(p_user uuid, p_round uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_round public.rocket_rounds%ROWTYPE;
  v_bet public.rocket_bets%ROWTYPE;
  v_balance numeric;
BEGIN
  SELECT * INTO v_round FROM public.rocket_rounds WHERE id = p_round FOR UPDATE;
  IF v_round.id IS NULL OR v_round.phase <> 'betting' OR now() >= v_round.betting_ends_at THEN
    RETURN jsonb_build_object('ok', false, 'error', 'betting_closed');
  END IF;

  SELECT * INTO v_bet FROM public.rocket_bets
    WHERE round_id = p_round AND user_id = p_user FOR UPDATE;
  IF v_bet.id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'no_bet');
  END IF;

  DELETE FROM public.rocket_bets WHERE id = v_bet.id;

  UPDATE public.app_users SET balance_eur = COALESCE(balance_eur, 0) + v_bet.amount_eur
   WHERE id = p_user
  RETURNING balance_eur INTO v_balance;

  PERFORM public.rocket_bankroll_move('refund', -v_bet.amount_eur, p_round, p_user, NULL);

  RETURN jsonb_build_object('ok', true, 'balance', v_balance, 'refunded', v_bet.amount_eur);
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
  v_wanted numeric; v_pot numeric;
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

  v_wanted := LEAST(round(v_bet.amount_eur * v_mult, 2), v_max);
  SELECT COALESCE(balance_eur, 0) INTO v_pot FROM public.rocket_bankroll WHERE id = 1;
  v_payout := GREATEST(0, LEAST(v_wanted, COALESCE(v_pot, 0)));

  UPDATE public.rocket_bets
     SET cashout_multiplier = v_mult,
         payout_eur = v_payout,
         requested_payout_eur = v_wanted,
         capped = (v_payout < v_wanted),
         cashed_out_at = now()
   WHERE id = v_bet.id;

  IF v_payout > 0 THEN
    PERFORM public.rocket_bankroll_move('payout', -v_payout, p_round, p_user, NULL);
  END IF;

  UPDATE public.app_users SET balance_eur = COALESCE(balance_eur, 0) + v_payout
   WHERE id = p_user
  RETURNING balance_eur INTO v_balance;

  RETURN jsonb_build_object('ok', true, 'multiplier', v_mult, 'payout', v_payout,
    'balance', v_balance, 'capped', (v_payout < v_wanted), 'requested', v_wanted);
END;
$$;

REVOKE ALL ON FUNCTION public.rocket_bankroll_move(text, numeric, uuid, uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rocket_bankroll_adjust(text, numeric, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rocket_cancel_bet(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rocket_bankroll_move(text, numeric, uuid, uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.rocket_bankroll_adjust(text, numeric, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.rocket_cancel_bet(uuid, uuid) TO service_role;