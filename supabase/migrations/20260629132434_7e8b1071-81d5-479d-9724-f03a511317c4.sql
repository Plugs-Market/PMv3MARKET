
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS referral_cashback_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS referral_cashback_percent numeric(5,2) NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS public.referral_cashback_credits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL UNIQUE,
  referrer_user_id uuid NOT NULL,
  buyer_user_id uuid NOT NULL,
  amount_eur numeric(12,2) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.referral_cashback_credits TO authenticated;
GRANT ALL ON public.referral_cashback_credits TO service_role;

ALTER TABLE public.referral_cashback_credits ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Referrer can view own cashback credits"
  ON public.referral_cashback_credits FOR SELECT
  TO authenticated
  USING (referrer_user_id = auth.uid());

CREATE OR REPLACE FUNCTION public.award_referral_cashback_on_order()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_buyer public.app_users%ROWTYPE;
  v_referrer_user_id uuid;
  v_referrer_chat_id bigint;
  v_total numeric := 0;
BEGIN
  IF NEW.user_id IS NULL THEN RETURN NEW; END IF;
  IF NEW.status NOT IN ('payee','livree') THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND OLD.status IN ('payee','livree') THEN RETURN NEW; END IF;
  IF COALESCE(NEW.total, 0) <= 0 THEN RETURN NEW; END IF;
  IF NEW.payment_method = 'gift' THEN RETURN NEW; END IF;

  -- Idempotency
  IF EXISTS (SELECT 1 FROM public.referral_cashback_credits WHERE order_id = NEW.id) THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_buyer FROM public.app_users WHERE id = NEW.user_id;
  IF NOT FOUND OR v_buyer.telegram_id IS NULL THEN RETURN NEW; END IF;

  -- Find referrer via telegram_interactions
  SELECT referred_by_user_id, referred_by_chat_id
    INTO v_referrer_user_id, v_referrer_chat_id
    FROM public.telegram_interactions
   WHERE chat_id = v_buyer.telegram_id
   LIMIT 1;

  IF v_referrer_user_id IS NULL AND v_referrer_chat_id IS NOT NULL THEN
    SELECT id INTO v_referrer_user_id FROM public.app_users
      WHERE telegram_id = v_referrer_chat_id LIMIT 1;
  END IF;

  -- Only credit if referrer is a registered website user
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
     AND (
       p.product_type ILIKE '%ENVOIE POSTAL%'
       OR p.product_type ILIKE '%SERVICES%'
     );

  IF v_total <= 0 THEN RETURN NEW; END IF;

  v_total := round(v_total, 2);

  INSERT INTO public.referral_cashback_credits
    (order_id, referrer_user_id, buyer_user_id, amount_eur)
  VALUES (NEW.id, v_referrer_user_id, NEW.user_id, v_total)
  ON CONFLICT (order_id) DO NOTHING;

  UPDATE public.app_users
     SET balance_eur = COALESCE(balance_eur, 0) + v_total
   WHERE id = v_referrer_user_id;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_award_referral_cashback ON public.orders;
CREATE TRIGGER trg_award_referral_cashback
  AFTER INSERT OR UPDATE OF status ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.award_referral_cashback_on_order();
