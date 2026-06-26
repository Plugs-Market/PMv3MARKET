
CREATE OR REPLACE FUNCTION public.revoke_points_on_order_cancel()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ref text := 'order:' || NEW.id::text;
  v_row public.points_rewards_pending%ROWTYPE;
  v_current numeric;
BEGIN
  IF NEW.status <> 'annulee' THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'annulee' THEN RETURN NEW; END IF;

  FOR v_row IN
    SELECT * FROM public.points_rewards_pending
    WHERE rule_key = 'order_completed' AND reference = v_ref
  LOOP
    IF v_row.claimed_at IS NOT NULL THEN
      -- Already credited: debit back (clamped to >= 0)
      LOOP
        SELECT points_balance INTO v_current FROM public.app_users WHERE id = v_row.user_id;
        EXIT WHEN NOT FOUND;
        UPDATE public.app_users
          SET points_balance = GREATEST(0, COALESCE(v_current,0) - v_row.points)
          WHERE id = v_row.user_id AND points_balance = v_current;
        EXIT WHEN FOUND;
      END LOOP;
    END IF;
    DELETE FROM public.points_rewards_pending WHERE id = v_row.id;
  END LOOP;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_revoke_points_on_order_cancel ON public.orders;
CREATE TRIGGER trg_revoke_points_on_order_cancel
AFTER UPDATE OF status ON public.orders
FOR EACH ROW EXECUTE FUNCTION public.revoke_points_on_order_cancel();
