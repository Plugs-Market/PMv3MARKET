-- 1) Generic confirm function
CREATE OR REPLACE FUNCTION public.confirm_crypto_invoice(
  _table text,
  p_invoice_id uuid,
  p_txid text,
  p_confirmations integer,
  p_amount_eur numeric
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_status text;
  v_user_id uuid;
  v_order_id uuid;
  v_amount numeric;
  v_new_balance numeric;
BEGIN
  IF _table NOT IN ('invoices','ltc_invoices','eth_invoices') THEN
    RETURN jsonb_build_object('result','invalid_table');
  END IF;

  EXECUTE format(
    'SELECT status, user_id, pending_order_id, amount_eur FROM public.%I WHERE id = $1 FOR UPDATE', _table
  ) INTO v_status, v_user_id, v_order_id, v_amount USING p_invoice_id;

  IF v_status IS NULL THEN
    RETURN jsonb_build_object('result','not_found');
  END IF;

  IF v_status = 'confirmed' THEN
    RETURN jsonb_build_object('result','already_confirmed','user_id',v_user_id,'pending_order_id',v_order_id,'amount_eur',v_amount);
  END IF;

  EXECUTE format(
    'UPDATE public.%I SET status=''confirmed'', txid=$2, confirmations=$3, confirmed_at=now(), amount_eur=$4 WHERE id=$1', _table
  ) USING p_invoice_id, p_txid, p_confirmations, p_amount_eur;

  IF v_order_id IS NOT NULL THEN
    UPDATE public.orders SET status='payee'
      WHERE id = v_order_id AND status IN ('en_attente','annulee');
    RETURN jsonb_build_object('result','order_paid','user_id',v_user_id,'pending_order_id',v_order_id,'amount_eur',p_amount_eur);
  ELSE
    UPDATE public.app_users SET balance_eur = COALESCE(balance_eur,0) + p_amount_eur
      WHERE id = v_user_id
      RETURNING balance_eur INTO v_new_balance;
    RETURN jsonb_build_object('result','wallet_credited','user_id',v_user_id,'amount_eur',p_amount_eur,'new_balance',v_new_balance);
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.confirm_crypto_invoice(text, uuid, text, integer, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_crypto_invoice(text, uuid, text, integer, numeric) TO service_role;

-- 2) Per-currency wrappers
CREATE OR REPLACE FUNCTION public.confirm_btc_invoice(p_invoice_id uuid, p_txid text, p_confirmations integer, p_amount_eur numeric)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT public.confirm_crypto_invoice('invoices', p_invoice_id, p_txid, p_confirmations, p_amount_eur)
$$;

CREATE OR REPLACE FUNCTION public.confirm_ltc_invoice(p_invoice_id uuid, p_txid text, p_confirmations integer, p_amount_eur numeric)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT public.confirm_crypto_invoice('ltc_invoices', p_invoice_id, p_txid, p_confirmations, p_amount_eur)
$$;

CREATE OR REPLACE FUNCTION public.confirm_eth_invoice(p_invoice_id uuid, p_txid text, p_confirmations integer, p_amount_eur numeric)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT public.confirm_crypto_invoice('eth_invoices', p_invoice_id, p_txid, p_confirmations, p_amount_eur)
$$;

REVOKE ALL ON FUNCTION public.confirm_btc_invoice(uuid, text, integer, numeric) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.confirm_ltc_invoice(uuid, text, integer, numeric) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.confirm_eth_invoice(uuid, text, integer, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_btc_invoice(uuid, text, integer, numeric) TO service_role;
GRANT EXECUTE ON FUNCTION public.confirm_ltc_invoice(uuid, text, integer, numeric) TO service_role;
GRANT EXECUTE ON FUNCTION public.confirm_eth_invoice(uuid, text, integer, numeric) TO service_role;

-- 3) 3h payment window
ALTER TABLE public.invoices ALTER COLUMN expires_at SET DEFAULT (now() + interval '3 hours');
ALTER TABLE public.ltc_invoices ALTER COLUMN expires_at SET DEFAULT (now() + interval '3 hours');
ALTER TABLE public.eth_invoices ALTER COLUMN expires_at SET DEFAULT (now() + interval '3 hours');

-- 4) Safer stale expiry
CREATE OR REPLACE FUNCTION public.expire_stale_pending_invoices()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_cutoff timestamptz := now() - interval '6 hours';
  v_order_ids uuid[];
BEGIN
  WITH upd AS (
    UPDATE public.invoices SET status='cancelled'
     WHERE status = 'pending' AND txid IS NULL AND created_at < v_cutoff
    RETURNING pending_order_id
  )
  SELECT array_agg(pending_order_id) FILTER (WHERE pending_order_id IS NOT NULL) INTO v_order_ids FROM upd;
  IF v_order_ids IS NOT NULL THEN
    UPDATE public.orders SET status='annulee' WHERE id = ANY(v_order_ids) AND status = 'en_attente';
  END IF;

  WITH upd AS (
    UPDATE public.ltc_invoices SET status='cancelled'
     WHERE status = 'pending' AND txid IS NULL AND created_at < v_cutoff
    RETURNING pending_order_id
  )
  SELECT array_agg(pending_order_id) FILTER (WHERE pending_order_id IS NOT NULL) INTO v_order_ids FROM upd;
  IF v_order_ids IS NOT NULL THEN
    UPDATE public.orders SET status='annulee' WHERE id = ANY(v_order_ids) AND status = 'en_attente';
  END IF;

  WITH upd AS (
    UPDATE public.eth_invoices SET status='cancelled'
     WHERE status = 'pending' AND txid IS NULL AND created_at < v_cutoff
    RETURNING pending_order_id
  )
  SELECT array_agg(pending_order_id) FILTER (WHERE pending_order_id IS NOT NULL) INTO v_order_ids FROM upd;
  IF v_order_ids IS NOT NULL THEN
    UPDATE public.orders SET status='annulee' WHERE id = ANY(v_order_ids) AND status = 'en_attente';
  END IF;
END;
$function$;