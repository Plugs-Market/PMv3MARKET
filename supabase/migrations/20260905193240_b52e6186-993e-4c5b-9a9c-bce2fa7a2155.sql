CREATE TABLE public.recharge_coupons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  amount_eur numeric NOT NULL CHECK (amount_eur > 0),
  batch_id uuid,
  is_active boolean NOT NULL DEFAULT true,
  expires_at timestamptz,
  created_by uuid,
  redeemed_by uuid,
  redeemed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT ALL ON public.recharge_coupons TO service_role;

ALTER TABLE public.recharge_coupons ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_recharge_coupons" ON public.recharge_coupons
  AS RESTRICTIVE TO anon, authenticated
  USING (false) WITH CHECK (false);

CREATE INDEX idx_recharge_coupons_batch ON public.recharge_coupons(batch_id);
CREATE INDEX idx_recharge_coupons_redeemed_by ON public.recharge_coupons(redeemed_by);

CREATE TRIGGER trg_recharge_coupons_updated_at
  BEFORE UPDATE ON public.recharge_coupons
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE OR REPLACE FUNCTION public.redeem_recharge_coupon(_code text, _user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_norm text;
  v_row public.recharge_coupons%ROWTYPE;
  v_balance numeric;
BEGIN
  v_norm := upper(btrim(coalesce(_code, '')));
  IF v_norm = '' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_code');
  END IF;

  SELECT * INTO v_row FROM public.recharge_coupons
   WHERE code = v_norm FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_found');
  END IF;
  IF v_row.redeemed_at IS NOT NULL OR v_row.redeemed_by IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'already_used');
  END IF;
  IF NOT v_row.is_active THEN
    RETURN jsonb_build_object('ok', false, 'error', 'disabled');
  END IF;
  IF v_row.expires_at IS NOT NULL AND v_row.expires_at < now() THEN
    RETURN jsonb_build_object('ok', false, 'error', 'expired');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.app_users WHERE id = _user_id) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'user_not_found');
  END IF;

  UPDATE public.recharge_coupons
     SET redeemed_by = _user_id, redeemed_at = now()
   WHERE id = v_row.id;

  UPDATE public.app_users
     SET balance_eur = round(COALESCE(balance_eur, 0) + v_row.amount_eur, 2)
   WHERE id = _user_id
  RETURNING balance_eur INTO v_balance;

  RETURN jsonb_build_object('ok', true, 'amount_eur', v_row.amount_eur, 'balance', v_balance);
END;
$$;