CREATE OR REPLACE FUNCTION public.reserve_paypal_ff_transaction_id(
  _transaction_id text,
  _order_id uuid DEFAULT NULL,
  _user_id uuid DEFAULT NULL,
  _amount_eur numeric DEFAULT NULL,
  _source text DEFAULT 'unknown'
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_norm text;
  v_existing_order_id uuid;
BEGIN
  v_norm := public.normalize_paypal_ff_transaction_id(_transaction_id);
  IF v_norm = '' OR length(v_norm) < 8 THEN
    RETURN false;
  END IF;

  INSERT INTO public.paypal_ff_used_transaction_ids
    (normalized_transaction_id, original_transaction_id, first_order_id, first_user_id, amount_eur, source)
  VALUES (v_norm, _transaction_id, _order_id, _user_id, _amount_eur, coalesce(_source, 'unknown'))
  ON CONFLICT (normalized_transaction_id) DO NOTHING;

  IF FOUND THEN
    RETURN true;
  END IF;

  SELECT first_order_id
    INTO v_existing_order_id
  FROM public.paypal_ff_used_transaction_ids
  WHERE normalized_transaction_id = v_norm;

  -- Idempotence interne : l'IPN réserve l'ID puis le trigger orders le vérifie à nouveau.
  -- On accepte uniquement si l'ID appartient déjà à la même commande.
  IF _order_id IS NOT NULL AND v_existing_order_id IS NOT DISTINCT FROM _order_id THEN
    RETURN true;
  END IF;

  RETURN false;
END;
$$;

REVOKE ALL ON FUNCTION public.reserve_paypal_ff_transaction_id(text, uuid, uuid, numeric, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_paypal_ff_transaction_id(text, uuid, uuid, numeric, text) TO service_role;