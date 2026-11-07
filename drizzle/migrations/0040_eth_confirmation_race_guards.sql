CREATE OR REPLACE FUNCTION public.guard_eth_invoice_confirmation()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
  IF OLD.status = 'confirmed' AND NEW.status IS DISTINCT FROM 'confirmed' THEN RAISE EXCEPTION 'confirmed_invoice_cannot_regress'; END IF;
  IF OLD.status = 'confirmed' AND (NEW.txid IS DISTINCT FROM OLD.txid OR NEW.amount_eur IS DISTINCT FROM OLD.amount_eur) THEN RAISE EXCEPTION 'confirmed_invoice_payment_immutable'; END IF;
  IF OLD.credited_at IS NOT NULL AND NEW.credited_at IS DISTINCT FROM OLD.credited_at THEN RAISE EXCEPTION 'invoice_credit_immutable'; END IF;
  IF OLD.txid IS NOT NULL AND NEW.status IN ('expired','cancelled') AND NEW.status IS DISTINCT FROM OLD.status THEN RAISE EXCEPTION 'detected_payment_cannot_cancel'; END IF;
  RETURN NEW;
END; $$;
REVOKE ALL ON FUNCTION public.guard_eth_invoice_confirmation() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.guard_eth_invoice_confirmation() TO service_role;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname='eth_invoice_confirmation_guard' AND tgrelid='public.eth_invoices'::regclass) THEN
    CREATE TRIGGER eth_invoice_confirmation_guard BEFORE UPDATE ON public.eth_invoices FOR EACH ROW EXECUTE FUNCTION public.guard_eth_invoice_confirmation();
  END IF;
END $$;
CREATE OR REPLACE FUNCTION public.confirm_eth_invoice(p_invoice_id uuid, p_txid text, p_confirmations integer, p_amount_eur numeric)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v public.eth_invoices%ROWTYPE; v_order_status text;
BEGIN
  IF p_txid IS NULL OR btrim(p_txid)='' OR p_confirmations IS NULL OR p_confirmations < 1 OR p_amount_eur IS NULL OR p_amount_eur <= 0 THEN RETURN jsonb_build_object('result','invalid_confirmation'); END IF;
  SELECT * INTO v FROM public.eth_invoices WHERE id=p_invoice_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('result','not_found'); END IF;
  IF v.status='confirmed' THEN RETURN jsonb_build_object('result','already_confirmed','user_id',v.user_id,'pending_order_id',v.pending_order_id,'amount_eur',v.amount_eur); END IF;
  IF v.status NOT IN ('pending','detected','expired','cancelled') THEN RETURN jsonb_build_object('result','invalid_status'); END IF;
  IF v.pending_order_id IS NOT NULL THEN
    SELECT status INTO v_order_status FROM public.orders WHERE id=v.pending_order_id FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('result','order_not_found'); END IF;
  END IF;
  UPDATE public.eth_invoices SET status='confirmed', txid=p_txid, confirmations=p_confirmations, confirmed_at=now(), amount_eur=CASE WHEN v.credited_at IS NOT NULL THEN v.amount_eur ELSE p_amount_eur END WHERE id=p_invoice_id;
  IF v.pending_order_id IS NOT NULL THEN
    UPDATE public.orders SET status='payee' WHERE id=v.pending_order_id AND status IN ('en_attente','annulee');
    IF FOUND THEN RETURN jsonb_build_object('result','order_paid','user_id',v.user_id,'pending_order_id',v.pending_order_id,'amount_eur',p_amount_eur); END IF;
    RETURN jsonb_build_object('result','order_already_paid','user_id',v.user_id,'pending_order_id',v.pending_order_id,'amount_eur',v.amount_eur);
  END IF;
  RETURN public.credit_recharge_invoice('eth_invoices', p_invoice_id);
END; $$;
REVOKE ALL ON FUNCTION public.confirm_eth_invoice(uuid,text,integer,numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_eth_invoice(uuid,text,integer,numeric) TO service_role;