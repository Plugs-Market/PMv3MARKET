ALTER TABLE public.recharge_coupons
  ADD COLUMN IF NOT EXISTS assigned_to uuid,
  ADD COLUMN IF NOT EXISTS assigned_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_recharge_coupons_assigned_to ON public.recharge_coupons(assigned_to);

CREATE INDEX IF NOT EXISTS idx_recharge_coupons_welcome_free
  ON public.recharge_coupons(created_at)
  WHERE coupon_type = 'welcome_member' AND assigned_to IS NULL AND redeemed_by IS NULL AND is_active;

CREATE UNIQUE INDEX IF NOT EXISTS uq_recharge_coupons_welcome_assignee
  ON public.recharge_coupons(assigned_to)
  WHERE coupon_type = 'welcome_member' AND assigned_to IS NOT NULL;

CREATE OR REPLACE FUNCTION public.claim_welcome_coupon(_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_row public.recharge_coupons%ROWTYPE;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.app_users WHERE id = _user_id) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'user_not_found');
  END IF;

  SELECT * INTO v_row FROM public.recharge_coupons
   WHERE coupon_type = 'welcome_member' AND assigned_to = _user_id
   LIMIT 1;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'ok', true,
      'code', v_row.code,
      'amount_eur', v_row.amount_eur,
      'already_assigned', true,
      'redeemed', (v_row.redeemed_at IS NOT NULL)
    );
  END IF;

  SELECT * INTO v_row FROM public.recharge_coupons
   WHERE coupon_type = 'welcome_member'
     AND assigned_to IS NULL
     AND redeemed_by IS NULL
     AND is_active
     AND (expires_at IS NULL OR expires_at > now())
   ORDER BY created_at
   FOR UPDATE SKIP LOCKED
   LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'out_of_stock');
  END IF;

  UPDATE public.recharge_coupons
     SET assigned_to = _user_id, assigned_at = now()
   WHERE id = v_row.id;

  RETURN jsonb_build_object(
    'ok', true,
    'code', v_row.code,
    'amount_eur', v_row.amount_eur,
    'already_assigned', false,
    'redeemed', false
  );
END;
$$;

REVOKE ALL ON FUNCTION public.claim_welcome_coupon(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_welcome_coupon(uuid) TO service_role;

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
  IF v_row.assigned_to IS NOT NULL AND v_row.assigned_to <> _user_id THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_yours');
  END IF;
  IF v_row.assigned_to IS NULL AND v_row.coupon_type = 'welcome_member' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_yours');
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