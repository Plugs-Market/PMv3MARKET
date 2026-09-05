CREATE TABLE IF NOT EXISTS public.rocket_pending_bets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES public.app_users(id) ON DELETE CASCADE,
  username text,
  amount_eur numeric NOT NULL CHECK (amount_eur > 0),
  auto_cashout numeric,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.rocket_pending_bets TO authenticated;
GRANT ALL ON public.rocket_pending_bets TO service_role;

ALTER TABLE public.rocket_pending_bets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "rocket_pending_bets_deny_all" ON public.rocket_pending_bets;
CREATE POLICY "rocket_pending_bets_deny_all"
  ON public.rocket_pending_bets AS RESTRICTIVE FOR ALL TO authenticated, anon
  USING (false) WITH CHECK (false);

DROP TRIGGER IF EXISTS update_rocket_pending_bets_updated_at ON public.rocket_pending_bets;
CREATE TRIGGER update_rocket_pending_bets_updated_at
  BEFORE UPDATE ON public.rocket_pending_bets
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE OR REPLACE FUNCTION public.rocket_place_bet(p_user uuid, p_round uuid, p_amount numeric, p_auto numeric, p_username text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_round public.rocket_rounds%ROWTYPE;
  v_min numeric; v_max numeric; v_enabled boolean;
  v_balance numeric;
  v_amount numeric;
  v_auto numeric;
  v_pending boolean := false;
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
  v_auto := CASE WHEN p_auto IS NULL OR p_auto <= 1 THEN NULL ELSE round(p_auto, 2) END;

  SELECT * INTO v_round FROM public.rocket_rounds WHERE id = p_round FOR UPDATE;
  IF v_round.id IS NULL OR v_round.phase <> 'betting' OR now() >= v_round.betting_ends_at THEN
    v_pending := true;
  END IF;

  SELECT COALESCE(balance_eur, 0) INTO v_balance FROM public.app_users WHERE id = p_user FOR UPDATE;
  IF v_balance IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'user_not_found');
  END IF;
  IF v_balance < v_amount THEN
    RETURN jsonb_build_object('ok', false, 'error', 'insufficient_balance', 'balance', v_balance);
  END IF;

  IF v_pending THEN
    IF EXISTS (SELECT 1 FROM public.rocket_pending_bets WHERE user_id = p_user) THEN
      RETURN jsonb_build_object('ok', false, 'error', 'already_pending');
    END IF;
    BEGIN
      INSERT INTO public.rocket_pending_bets (user_id, username, amount_eur, auto_cashout)
      VALUES (p_user, p_username, v_amount, v_auto);
    EXCEPTION WHEN unique_violation THEN
      RETURN jsonb_build_object('ok', false, 'error', 'already_pending');
    END;
  ELSE
    IF EXISTS (SELECT 1 FROM public.rocket_pending_bets WHERE user_id = p_user) THEN
      RETURN jsonb_build_object('ok', false, 'error', 'already_pending');
    END IF;
    BEGIN
      INSERT INTO public.rocket_bets (round_id, user_id, username, amount_eur, auto_cashout)
      VALUES (p_round, p_user, p_username, v_amount, v_auto);
    EXCEPTION WHEN unique_violation THEN
      RETURN jsonb_build_object('ok', false, 'error', 'already_bet');
    END;
  END IF;

  UPDATE public.app_users SET balance_eur = COALESCE(balance_eur, 0) - v_amount
   WHERE id = p_user
  RETURNING balance_eur INTO v_balance;

  PERFORM public.rocket_bankroll_move('bet', v_amount, CASE WHEN v_pending THEN NULL ELSE p_round END, p_user, NULL);

  RETURN jsonb_build_object('ok', true, 'balance', v_balance, 'amount', v_amount, 'pending', v_pending);
END;
$function$;

CREATE OR REPLACE FUNCTION public.rocket_cancel_bet(p_user uuid, p_round uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_round public.rocket_rounds%ROWTYPE;
  v_bet public.rocket_bets%ROWTYPE;
  v_pending public.rocket_pending_bets%ROWTYPE;
  v_balance numeric;
BEGIN
  SELECT * INTO v_pending FROM public.rocket_pending_bets WHERE user_id = p_user FOR UPDATE;
  IF v_pending.id IS NOT NULL THEN
    DELETE FROM public.rocket_pending_bets WHERE id = v_pending.id;
    UPDATE public.app_users SET balance_eur = COALESCE(balance_eur, 0) + v_pending.amount_eur
     WHERE id = p_user
    RETURNING balance_eur INTO v_balance;
    PERFORM public.rocket_bankroll_move('refund', -v_pending.amount_eur, NULL, p_user, 'pending');
    RETURN jsonb_build_object('ok', true, 'balance', v_balance, 'refunded', v_pending.amount_eur, 'pending', true);
  END IF;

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
$function$;

CREATE OR REPLACE FUNCTION public.rocket_tick(p_seed text, p_hash text, p_crash numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_growth constant numeric := 0.075;
  v_now timestamptz := now();
  v_betting integer;
  v_round public.rocket_rounds%ROWTYPE;
  v_crash numeric;
  v_p record;
  v_opened boolean := false;
BEGIN
  SELECT COALESCE(rocket_betting_seconds, 5) INTO v_betting FROM public.site_settings WHERE id = 1;
  v_betting := GREATEST(3, LEAST(60, COALESCE(v_betting, 5)));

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
     OR (v_round.phase = 'crashed' AND v_now >= COALESCE(v_round.crashed_at, v_now) + interval '3 seconds') THEN
    INSERT INTO public.rocket_rounds (seed_hash, phase, betting_ends_at)
    VALUES (p_hash, 'betting', v_now + make_interval(secs => v_betting))
    RETURNING * INTO v_round;
    INSERT INTO public.rocket_round_secrets (round_id, server_seed, crash_multiplier)
    VALUES (v_round.id, p_seed, GREATEST(1.00, LEAST(1000, p_crash)));
    v_opened := true;
  END IF;

  IF v_opened THEN
    FOR v_p IN SELECT * FROM public.rocket_pending_bets FOR UPDATE LOOP
      IF EXISTS (SELECT 1 FROM public.app_users WHERE id = v_p.user_id) THEN
        BEGIN
          INSERT INTO public.rocket_bets (round_id, user_id, username, amount_eur, auto_cashout)
          VALUES (v_round.id, v_p.user_id, v_p.username, v_p.amount_eur, v_p.auto_cashout);
        EXCEPTION WHEN unique_violation THEN
          NULL;
        END;
      ELSE
        PERFORM public.rocket_bankroll_move('refund', -v_p.amount_eur, NULL, v_p.user_id, 'pending_expired');
      END IF;
      DELETE FROM public.rocket_pending_bets WHERE id = v_p.id;
    END LOOP;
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
$function$;