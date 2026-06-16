
-- BTC
CREATE OR REPLACE FUNCTION public.confirm_btc_invoice(
  p_invoice_id uuid,
  p_txid text,
  p_confirmations int,
  p_amount_eur numeric
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_inv public.invoices%ROWTYPE;
  v_new_balance numeric;
BEGIN
  SELECT * INTO v_inv FROM public.invoices WHERE id = p_invoice_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('result','not_found');
  END IF;
  IF v_inv.status = 'confirmed' THEN
    RETURN jsonb_build_object('result','already_confirmed','user_id',v_inv.user_id,'pending_order_id',v_inv.pending_order_id,'amount_eur',v_inv.amount_eur);
  END IF;
  IF v_inv.status NOT IN ('pending','detected') THEN
    RETURN jsonb_build_object('result','invalid_state','status',v_inv.status);
  END IF;

  UPDATE public.invoices
    SET status='confirmed', txid=p_txid, confirmations=p_confirmations,
        confirmed_at=now(), amount_eur=p_amount_eur
    WHERE id=p_invoice_id;

  IF v_inv.pending_order_id IS NOT NULL THEN
    UPDATE public.orders SET status='payee'
      WHERE id=v_inv.pending_order_id AND status='en_attente';
    RETURN jsonb_build_object('result','order_paid','user_id',v_inv.user_id,'pending_order_id',v_inv.pending_order_id,'amount_eur',p_amount_eur);
  ELSE
    UPDATE public.app_users SET balance_eur = balance_eur + p_amount_eur
      WHERE id=v_inv.user_id
      RETURNING balance_eur INTO v_new_balance;
    RETURN jsonb_build_object('result','wallet_credited','user_id',v_inv.user_id,'amount_eur',p_amount_eur,'new_balance',v_new_balance);
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.confirm_btc_invoice(uuid,text,int,numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_btc_invoice(uuid,text,int,numeric) TO service_role;

-- ETH
CREATE OR REPLACE FUNCTION public.confirm_eth_invoice(
  p_invoice_id uuid,
  p_txid text,
  p_confirmations int,
  p_amount_eur numeric
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_inv public.eth_invoices%ROWTYPE;
  v_new_balance numeric;
BEGIN
  SELECT * INTO v_inv FROM public.eth_invoices WHERE id = p_invoice_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('result','not_found');
  END IF;
  IF v_inv.status = 'confirmed' THEN
    RETURN jsonb_build_object('result','already_confirmed','user_id',v_inv.user_id,'pending_order_id',v_inv.pending_order_id,'amount_eur',v_inv.amount_eur);
  END IF;
  IF v_inv.status NOT IN ('pending','detected') THEN
    RETURN jsonb_build_object('result','invalid_state','status',v_inv.status);
  END IF;

  UPDATE public.eth_invoices
    SET status='confirmed', txid=p_txid, confirmations=p_confirmations,
        confirmed_at=now(), amount_eur=p_amount_eur
    WHERE id=p_invoice_id;

  IF v_inv.pending_order_id IS NOT NULL THEN
    UPDATE public.orders SET status='payee'
      WHERE id=v_inv.pending_order_id AND status='en_attente';
    RETURN jsonb_build_object('result','order_paid','user_id',v_inv.user_id,'pending_order_id',v_inv.pending_order_id,'amount_eur',p_amount_eur);
  ELSE
    UPDATE public.app_users SET balance_eur = balance_eur + p_amount_eur
      WHERE id=v_inv.user_id
      RETURNING balance_eur INTO v_new_balance;
    RETURN jsonb_build_object('result','wallet_credited','user_id',v_inv.user_id,'amount_eur',p_amount_eur,'new_balance',v_new_balance);
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.confirm_eth_invoice(uuid,text,int,numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_eth_invoice(uuid,text,int,numeric) TO service_role;

-- LTC
CREATE OR REPLACE FUNCTION public.confirm_ltc_invoice(
  p_invoice_id uuid,
  p_txid text,
  p_confirmations int,
  p_amount_eur numeric
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_inv public.ltc_invoices%ROWTYPE;
  v_new_balance numeric;
BEGIN
  SELECT * INTO v_inv FROM public.ltc_invoices WHERE id = p_invoice_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('result','not_found');
  END IF;
  IF v_inv.status = 'confirmed' THEN
    RETURN jsonb_build_object('result','already_confirmed','user_id',v_inv.user_id,'pending_order_id',v_inv.pending_order_id,'amount_eur',v_inv.amount_eur);
  END IF;
  IF v_inv.status NOT IN ('pending','detected') THEN
    RETURN jsonb_build_object('result','invalid_state','status',v_inv.status);
  END IF;

  UPDATE public.ltc_invoices
    SET status='confirmed', txid=p_txid, confirmations=p_confirmations,
        confirmed_at=now(), amount_eur=p_amount_eur
    WHERE id=p_invoice_id;

  IF v_inv.pending_order_id IS NOT NULL THEN
    UPDATE public.orders SET status='payee'
      WHERE id=v_inv.pending_order_id AND status='en_attente';
    RETURN jsonb_build_object('result','order_paid','user_id',v_inv.user_id,'pending_order_id',v_inv.pending_order_id,'amount_eur',p_amount_eur);
  ELSE
    UPDATE public.app_users SET balance_eur = balance_eur + p_amount_eur
      WHERE id=v_inv.user_id
      RETURNING balance_eur INTO v_new_balance;
    RETURN jsonb_build_object('result','wallet_credited','user_id',v_inv.user_id,'amount_eur',p_amount_eur,'new_balance',v_new_balance);
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.confirm_ltc_invoice(uuid,text,int,numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_ltc_invoice(uuid,text,int,numeric) TO service_role;
