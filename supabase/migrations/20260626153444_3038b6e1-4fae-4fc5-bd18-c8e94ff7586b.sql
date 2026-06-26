
-- 1) Add idempotency reference column to pending rewards
ALTER TABLE public.points_rewards_pending
  ADD COLUMN IF NOT EXISTS reference text;

-- Unique partial index: prevent duplicate reward per (rule_key, reference)
CREATE UNIQUE INDEX IF NOT EXISTS points_rewards_pending_rule_ref_uniq
  ON public.points_rewards_pending (rule_key, reference)
  WHERE reference IS NOT NULL;

-- 2) Seed default rule for order completion (300 pts)
INSERT INTO public.points_rewards_config (rule_key, label, points, enabled)
VALUES ('order_completed', 'Commande validée (payée ou livrée)', 300, true)
ON CONFLICT (rule_key) DO NOTHING;

-- 3) Trigger function: award points when order reaches payee/livree
CREATE OR REPLACE FUNCTION public.award_points_on_order_completion()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rule public.points_rewards_config%ROWTYPE;
BEGIN
  IF NEW.user_id IS NULL THEN RETURN NEW; END IF;
  IF NEW.status NOT IN ('payee','livree') THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND OLD.status IN ('payee','livree') THEN RETURN NEW; END IF;
  IF COALESCE(NEW.total, 0) <= 0 THEN RETURN NEW; END IF;
  IF NEW.payment_method = 'gift' THEN RETURN NEW; END IF;

  SELECT * INTO v_rule FROM public.points_rewards_config
    WHERE rule_key = 'order_completed' AND enabled = true;
  IF NOT FOUND OR COALESCE(v_rule.points, 0) <= 0 THEN RETURN NEW; END IF;

  INSERT INTO public.points_rewards_pending (user_id, rule_key, points, reference)
  VALUES (NEW.user_id, 'order_completed', v_rule.points, 'order:' || NEW.id::text)
  ON CONFLICT (rule_key, reference) WHERE reference IS NOT NULL DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_award_points_on_order_insert ON public.orders;
CREATE TRIGGER trg_award_points_on_order_insert
  AFTER INSERT ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.award_points_on_order_completion();

DROP TRIGGER IF EXISTS trg_award_points_on_order_update ON public.orders;
CREATE TRIGGER trg_award_points_on_order_update
  AFTER UPDATE OF status ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.award_points_on_order_completion();
