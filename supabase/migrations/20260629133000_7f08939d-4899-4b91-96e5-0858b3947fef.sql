
-- 1) Defensive constraint: amount must be non-negative
ALTER TABLE public.referral_cashback_credits
  DROP CONSTRAINT IF EXISTS referral_cashback_credits_amount_nonneg;
ALTER TABLE public.referral_cashback_credits
  ADD CONSTRAINT referral_cashback_credits_amount_nonneg CHECK (amount_eur >= 0);

-- 2) Minimal grants (no anon, no write for authenticated; writes only via SECURITY DEFINER trigger)
GRANT SELECT ON public.referral_cashback_credits TO authenticated;
GRANT ALL ON public.referral_cashback_credits TO service_role;

-- 3) Force RLS so even the table owner role respects policies when queried via PostgREST
ALTER TABLE public.referral_cashback_credits FORCE ROW LEVEL SECURITY;

-- 4) Harden the cashback award function
CREATE OR REPLACE FUNCTION public.award_referral_cashback_on_order()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_buyer public.app_users%ROWTYPE;
  v_referrer_user_id uuid;
  v_referrer_chat_id bigint;
  v_total numeric := 0;
  v_rows integer := 0;
BEGIN
  -- Guard: must be a registered buyer
  IF NEW.user_id IS NULL THEN RETURN NEW; END IF;

  -- Guard: credit ONLY on the first transition to 'payee'.
  --   INSERT: status must be 'payee'.
  --   UPDATE: new status must be 'payee' AND previous status must never have been 'payee' or 'livree'.
  -- This blocks re-credits when an admin manually flips status back and forth.
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'payee' THEN RETURN NEW; END IF;
  ELSE
    IF NEW.status <> 'payee' THEN RETURN NEW; END IF;
    IF OLD.status IN ('payee','livree') THEN RETURN NEW; END IF;
  END IF;

  -- Guard: sanity on amount and payment method
  IF COALESCE(NEW.total, 0) <= 0 THEN RETURN NEW; END IF;
  IF NEW.payment_method = 'gift' THEN RETURN NEW; END IF;

  -- Guard: hard idempotency (unique constraint on order_id) — fast path
  IF EXISTS (SELECT 1 FROM public.referral_cashback_credits WHERE order_id = NEW.id) THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_buyer FROM public.app_users WHERE id = NEW.user_id;
  IF NOT FOUND OR v_buyer.telegram_id IS NULL THEN RETURN NEW; END IF;

  SELECT referred_by_user_id, referred_by_chat_id
    INTO v_referrer_user_id, v_referrer_chat_id
    FROM public.telegram_interactions
   WHERE chat_id = v_buyer.telegram_id
   LIMIT 1;

  IF v_referrer_user_id IS NULL AND v_referrer_chat_id IS NOT NULL THEN
    SELECT id INTO v_referrer_user_id FROM public.app_users
      WHERE telegram_id = v_referrer_chat_id LIMIT 1;
  END IF;

  -- Guard: referrer must be registered, and cannot be the buyer themselves
  IF v_referrer_user_id IS NULL OR v_referrer_user_id = NEW.user_id THEN
    RETURN NEW;
  END IF;

  SELECT COALESCE(SUM(
           oi.price * oi.quantity * (p.referral_cashback_percent / 100.0)
         ), 0)
    INTO v_total
    FROM public.order_items oi
    JOIN public.products p ON p.id = oi.product_id
   WHERE oi.order_id = NEW.id
     AND p.referral_cashback_enabled = true
     AND p.referral_cashback_percent > 0
     AND p.referral_cashback_percent <= 100  -- sanity cap
     AND (
       p.product_type ILIKE '%ENVOIE POSTAL%'
       OR p.product_type ILIKE '%SERVICES%'
     );

  IF v_total <= 0 THEN RETURN NEW; END IF;

  -- Defensive cap: never reward more than the order total
  IF v_total > NEW.total THEN
    v_total := NEW.total;
  END IF;

  v_total := round(v_total, 2);
  IF v_total <= 0 THEN RETURN NEW; END IF;

  -- Atomic idempotent insert: credit the balance ONLY if the row was actually inserted.
  -- The unique(order_id) constraint guarantees a single payout per order, even under
  -- concurrent updates / race conditions.
  INSERT INTO public.referral_cashback_credits
    (order_id, referrer_user_id, buyer_user_id, amount_eur)
  VALUES (NEW.id, v_referrer_user_id, NEW.user_id, v_total)
  ON CONFLICT (order_id) DO NOTHING;

  GET DIAGNOSTICS v_rows = ROW_COUNT;

  IF v_rows > 0 THEN
    UPDATE public.app_users
       SET balance_eur = COALESCE(balance_eur, 0) + v_total
     WHERE id = v_referrer_user_id;
  END IF;

  RETURN NEW;
END;
$$;

-- 5) Recreate trigger as AFTER, scoped to status changes on UPDATE
DROP TRIGGER IF EXISTS trg_award_referral_cashback ON public.orders;
CREATE TRIGGER trg_award_referral_cashback
AFTER INSERT OR UPDATE OF status ON public.orders
FOR EACH ROW
EXECUTE FUNCTION public.award_referral_cashback_on_order();
