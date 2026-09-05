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

UPDATE public.site_settings SET rocket_betting_seconds = 5 WHERE id = 1 AND COALESCE(rocket_betting_seconds, 8) = 8;