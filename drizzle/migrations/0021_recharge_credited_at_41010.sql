ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS credited_at timestamptz;
ALTER TABLE public.ltc_invoices ADD COLUMN IF NOT EXISTS credited_at timestamptz;
ALTER TABLE public.eth_invoices ADD COLUMN IF NOT EXISTS credited_at timestamptz;
ALTER TABLE public.ton_invoices ADD COLUMN IF NOT EXISTS credited_at timestamptz;

-- Crédit atomique et unique d'une facture de recharge (kind wallet = sans commande liée).
CREATE OR REPLACE FUNCTION public.credit_recharge_invoice(_table text, p_invoice_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_user uuid; v_order uuid; v_amount numeric; v_credited timestamptz; v_bal numeric;
BEGIN
  IF _table NOT IN ('invoices','ltc_invoices','eth_invoices','ton_invoices') THEN
    RETURN jsonb_build_object('result','invalid_table');
  END IF;
  EXECUTE format('SELECT user_id, pending_order_id, amount_eur, credited_at FROM public.%I WHERE id=$1 FOR UPDATE', _table)
    INTO v_user, v_order, v_amount, v_credited USING p_invoice_id;
  IF v_user IS NULL THEN RETURN jsonb_build_object('result','not_found'); END IF;
  IF v_order IS NOT NULL THEN RETURN jsonb_build_object('result','not_recharge'); END IF;
  IF v_credited IS NOT NULL THEN RETURN jsonb_build_object('result','already_credited'); END IF;
  EXECUTE format('UPDATE public.%I SET credited_at=now(), status=''confirmed'', confirmed_at=COALESCE(confirmed_at, now()) WHERE id=$1', _table) USING p_invoice_id;
  UPDATE public.app_users SET balance_eur = COALESCE(balance_eur,0) + COALESCE(v_amount,0)
    WHERE id = v_user RETURNING balance_eur INTO v_bal;
  RETURN jsonb_build_object('result','wallet_credited','user_id',v_user,'amount_eur',v_amount,'new_balance',v_bal);
END; $$;
REVOKE ALL ON FUNCTION public.credit_recharge_invoice(text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.credit_recharge_invoice(text, uuid) TO service_role;

-- Confirmation : le crédit passe désormais par credit_recharge_invoice (une seule fois).
CREATE OR REPLACE FUNCTION public.confirm_crypto_invoice(_table text, p_invoice_id uuid, p_txid text, p_confirmations integer, p_amount_eur numeric)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_status text; v_user_id uuid; v_order_id uuid; v_amount numeric;
BEGIN
  IF _table NOT IN ('invoices','ltc_invoices','eth_invoices','ton_invoices') THEN
    RETURN jsonb_build_object('result','invalid_table');
  END IF;
  EXECUTE format('SELECT status, user_id, pending_order_id, amount_eur FROM public.%I WHERE id = $1 FOR UPDATE', _table)
    INTO v_status, v_user_id, v_order_id, v_amount USING p_invoice_id;
  IF v_status IS NULL THEN RETURN jsonb_build_object('result','not_found'); END IF;
  IF v_status = 'confirmed' THEN
    RETURN jsonb_build_object('result','already_confirmed','user_id',v_user_id,'pending_order_id',v_order_id,'amount_eur',v_amount);
  END IF;
  EXECUTE format('UPDATE public.%I SET status=''confirmed'', txid=$2, confirmations=$3, confirmed_at=now(), amount_eur=$4 WHERE id=$1', _table)
    USING p_invoice_id, p_txid, p_confirmations, p_amount_eur;
  IF v_order_id IS NOT NULL THEN
    UPDATE public.orders SET status='payee' WHERE id = v_order_id AND status IN ('en_attente','annulee');
    RETURN jsonb_build_object('result','order_paid','user_id',v_user_id,'pending_order_id',v_order_id,'amount_eur',p_amount_eur);
  END IF;
  RETURN public.credit_recharge_invoice(_table, p_invoice_id);
END; $$;