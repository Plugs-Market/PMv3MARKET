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
  IF v_bet.cashout_multiplier IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'already_cashed');
  END IF;

  DELETE FROM public.rocket_bets WHERE id = v_bet.id;

  UPDATE public.app_users
     SET balance_eur = COALESCE(balance_eur, 0) + COALESCE(v_bet.amount_eur, 0)
   WHERE id = p_user
  RETURNING balance_eur INTO v_balance;

  RETURN jsonb_build_object('ok', true, 'balance', v_balance, 'amount', v_bet.amount_eur);
END;
$$;

REVOKE ALL ON FUNCTION public.rocket_cancel_bet(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rocket_cancel_bet(uuid, uuid) TO service_role;