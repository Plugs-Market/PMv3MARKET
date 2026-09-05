-- 1) Les mises ne sont plus lisibles publiquement (l'app les lit côté serveur)
DROP POLICY IF EXISTS "Rocket bets are public" ON public.rocket_bets;
DROP POLICY IF EXISTS rocket_bets_deny_all ON public.rocket_bets;
CREATE POLICY rocket_bets_deny_all ON public.rocket_bets
  AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

-- 2) Vérification du bannissement + mise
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
  v_banned boolean; v_ban_until timestamptz;
BEGIN
  SELECT COALESCE(rocket_enabled, false), COALESCE(rocket_min_bet_eur, 0.10), COALESCE(rocket_max_bet_eur, 1000)
    INTO v_enabled, v_min, v_max FROM public.site_settings WHERE id = 1;
  IF NOT COALESCE(v_enabled, false) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'game_disabled');
  END IF;

  SELECT COALESCE(is_banned, false), ban_until INTO v_banned, v_ban_until
    FROM public.app_users WHERE id = p_user;
  IF COALESCE(v_banned, false) AND (v_ban_until IS NULL OR v_ban_until > now()) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'account_banned');
  END IF;

  v_amount := round(COALESCE(p_amount, 0), 2);
  IF v_amount IS NULL OR v_amount < COALESCE(v_min, 0.10) OR v_amount > COALESCE(v_max, 1000) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_amount', 'min', v_min, 'max', v_max);
  END IF;
  v_auto := CASE WHEN p_auto IS NULL OR p_auto <= 1 THEN NULL ELSE LEAST(round(p_auto, 2), 1000) END;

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

  IF EXISTS (SELECT 1 FROM public.rocket_pending_bets WHERE user_id = p_user) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'already_pending');
  END IF;

  IF v_pending THEN
    BEGIN
      INSERT INTO public.rocket_pending_bets (user_id, username, amount_eur, auto_cashout)
      VALUES (p_user, p_username, v_amount, v_auto);
    EXCEPTION WHEN unique_violation THEN
      RETURN jsonb_build_object('ok', false, 'error', 'already_pending');
    END;
  ELSE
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

-- 3) Encaissement : refus pour les comptes bannis
CREATE OR REPLACE FUNCTION public.rocket_cashout(p_user uuid, p_round uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_growth constant numeric := 0.075;
  v_round public.rocket_rounds%ROWTYPE;
  v_bet public.rocket_bets%ROWTYPE;
  v_crash numeric; v_max numeric;
  v_elapsed numeric; v_mult numeric; v_payout numeric; v_balance numeric;
  v_wanted numeric; v_pot numeric;
  v_banned boolean; v_ban_until timestamptz;
BEGIN
  SELECT COALESCE(is_banned, false), ban_until INTO v_banned, v_ban_until
    FROM public.app_users WHERE id = p_user;
  IF COALESCE(v_banned, false) AND (v_ban_until IS NULL OR v_ban_until > now()) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'account_banned');
  END IF;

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
$function$;

-- 4) Le multiplicateur est recalculé/vérifié en base, et les mises en attente sont remboursées si elles ne peuvent pas rejoindre la manche
CREATE OR REPLACE FUNCTION public.rocket_crash_from_hash(p_hash text, p_edge numeric)
 RETURNS numeric
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v_edge numeric := LEAST(50, GREATEST(0, COALESCE(p_edge, 3))) / 100;
  v_r numeric;
  v_crash numeric;
BEGIN
  IF p_hash IS NULL OR length(p_hash) < 13 THEN RETURN 1.00; END IF;
  -- 13 premiers caractères hexadécimaux ramenés dans [0,1)
  v_r := ('x' || lpad(substr(p_hash, 1, 13), 16, '0'))::bit(64)::bigint::numeric / power(2::numeric, 52);
  IF v_r >= 1 THEN RETURN 1000; END IF;
  v_crash := floor(((1 - v_edge) / (1 - v_r)) * 100) / 100;
  RETURN LEAST(1000, GREATEST(1, v_crash));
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
  v_edge numeric;
  v_hash text;
  v_seed_crash numeric;
BEGIN
  SELECT COALESCE(rocket_betting_seconds, 5), COALESCE(rocket_house_edge_percent, 3)
    INTO v_betting, v_edge FROM public.site_settings WHERE id = 1;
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
    -- L'empreinte est recalculée depuis la graine et le multiplicateur dérivé de
    -- l'empreinte : la valeur fournie par l'appelant n'est jamais utilisée telle quelle.
    IF p_seed IS NULL OR length(p_seed) < 32 THEN
      RETURN jsonb_build_object('error', 'invalid_seed');
    END IF;
    v_hash := encode(extensions.digest(p_seed, 'sha256'), 'hex');
    v_seed_crash := public.rocket_crash_from_hash(v_hash, v_edge);

    INSERT INTO public.rocket_rounds (seed_hash, phase, betting_ends_at)
    VALUES (v_hash, 'betting', v_now + make_interval(secs => v_betting))
    RETURNING * INTO v_round;
    INSERT INTO public.rocket_round_secrets (round_id, server_seed, crash_multiplier)
    VALUES (v_round.id, p_seed, v_seed_crash);
    v_opened := true;
  END IF;

  IF v_opened THEN
    FOR v_p IN SELECT * FROM public.rocket_pending_bets FOR UPDATE LOOP
      IF EXISTS (SELECT 1 FROM public.app_users WHERE id = v_p.user_id AND NOT COALESCE(is_banned, false)) THEN
        BEGIN
          INSERT INTO public.rocket_bets (round_id, user_id, username, amount_eur, auto_cashout)
          VALUES (v_round.id, v_p.user_id, v_p.username, v_p.amount_eur, v_p.auto_cashout);
        EXCEPTION WHEN unique_violation THEN
          -- Impossible de rejoindre la manche : la mise déjà débitée est remboursée.
          UPDATE public.app_users SET balance_eur = COALESCE(balance_eur, 0) + v_p.amount_eur
           WHERE id = v_p.user_id;
          PERFORM public.rocket_bankroll_move('refund', -v_p.amount_eur, NULL, v_p.user_id, 'pending_conflict');
        END;
      ELSE
        UPDATE public.app_users SET balance_eur = COALESCE(balance_eur, 0) + v_p.amount_eur
         WHERE id = v_p.user_id;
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