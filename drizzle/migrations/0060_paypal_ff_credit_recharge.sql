-- Kit 4.150.0 (audit de sécurité F9) : crédit du solde d'une recharge PayPal payée par IPN en une
-- seule transaction (commande verrouillée, marqueur « credited » et solde dans la même étape).
-- Avant : vérification du marqueur, lecture du solde puis écriture séparées → plusieurs appels
-- simultanés pouvaient créditer la même recharge plusieurs fois.
-- Renvoie le nouveau solde, ou NULL si rien n'a été crédité (déjà fait ou commande non éligible).
CREATE OR REPLACE FUNCTION public.paypal_ff_credit_recharge(p_order_id uuid, p_user_id uuid)
RETURNS numeric
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order record;
  v_balance numeric;
BEGIN
  SELECT id, user_id, total, status, paypal_ff_verified_via
    INTO v_order
    FROM public.orders
   WHERE id = p_order_id
   FOR UPDATE;
  IF NOT FOUND OR v_order.user_id IS DISTINCT FROM p_user_id
     OR v_order.status <> 'payee' OR v_order.paypal_ff_verified_via IS DISTINCT FROM 'ipn' THEN
    RETURN NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM public.paypal_ff_payment_attempts WHERE order_id = p_order_id AND status = 'credited') THEN
    RETURN NULL;
  END IF;
  INSERT INTO public.paypal_ff_payment_attempts
    (order_id, user_id, transaction_id, normalized_transaction_id, amount_eur, status, reason)
  VALUES
    (p_order_id, p_user_id, 'IPN_CREDIT',
     'IPNCREDIT' || upper(substr(replace(p_order_id::text, '-', ''), 1, 8)),
     v_order.total, 'credited', 'wallet_credit_after_ipn');
  UPDATE public.app_users
     SET balance_eur = COALESCE(balance_eur, 0) + v_order.total
   WHERE id = p_user_id
  RETURNING balance_eur INTO v_balance;
  RETURN v_balance;
END;
$$;

REVOKE ALL ON FUNCTION public.paypal_ff_credit_recharge(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.paypal_ff_credit_recharge(uuid, uuid) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.paypal_ff_credit_recharge(uuid, uuid) TO service_role;
