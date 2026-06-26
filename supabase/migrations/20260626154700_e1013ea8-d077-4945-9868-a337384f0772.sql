
ALTER TABLE public.points_rewards_config
  ADD COLUMN IF NOT EXISTS tiers jsonb NOT NULL DEFAULT '[]'::jsonb;

CREATE OR REPLACE FUNCTION public.award_points_on_order_completion()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_rule public.points_rewards_config%ROWTYPE;
  v_points integer;
  v_tier jsonb;
  v_best integer := NULL;
BEGIN
  IF NEW.user_id IS NULL THEN RETURN NEW; END IF;
  IF NEW.status NOT IN ('payee','livree') THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND OLD.status IN ('payee','livree') THEN RETURN NEW; END IF;
  IF COALESCE(NEW.total, 0) <= 0 THEN RETURN NEW; END IF;
  IF NEW.payment_method = 'gift' THEN RETURN NEW; END IF;

  SELECT * INTO v_rule FROM public.points_rewards_config
    WHERE rule_key = 'order_completed' AND enabled = true;
  IF NOT FOUND THEN RETURN NEW; END IF;

  -- Find highest tier where order total >= min_total
  IF v_rule.tiers IS NOT NULL AND jsonb_array_length(v_rule.tiers) > 0 THEN
    FOR v_tier IN SELECT * FROM jsonb_array_elements(v_rule.tiers)
    LOOP
      IF NEW.total >= COALESCE((v_tier->>'min_total')::numeric, 0) THEN
        v_best := GREATEST(COALESCE(v_best, 0), COALESCE((v_tier->>'points')::integer, 0));
      END IF;
    END LOOP;
    v_points := v_best;
  END IF;

  IF v_points IS NULL THEN
    v_points := COALESCE(v_rule.points, 0);
  END IF;

  IF v_points <= 0 THEN RETURN NEW; END IF;

  INSERT INTO public.points_rewards_pending (user_id, rule_key, points, reference)
  VALUES (NEW.user_id, 'order_completed', v_points, 'order:' || NEW.id::text)
  ON CONFLICT (rule_key, reference) WHERE reference IS NOT NULL DO NOTHING;

  RETURN NEW;
END;
$function$;
