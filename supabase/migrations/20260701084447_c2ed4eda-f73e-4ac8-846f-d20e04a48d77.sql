CREATE OR REPLACE FUNCTION public.reserve_paypal_ff_transaction_id(
  _transaction_id text,
  _order_id uuid DEFAULT NULL::uuid,
  _user_id uuid DEFAULT NULL::uuid,
  _amount_eur numeric DEFAULT NULL::numeric,
  _source text DEFAULT 'unknown'::text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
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
  WHERE normalized_transaction_id = v_norm
  FOR UPDATE;

  -- Idempotence stricte : une notification PayPal peut être rejouée.
  -- On accepte seulement si l'ID est déjà attaché à la même commande.
  IF _order_id IS NOT NULL AND v_existing_order_id IS NOT DISTINCT FROM _order_id THEN
    UPDATE public.paypal_ff_used_transaction_ids
       SET first_user_id = COALESCE(first_user_id, _user_id),
           amount_eur = COALESCE(amount_eur, _amount_eur),
           source = COALESCE(NULLIF(source, 'unknown'), coalesce(_source, 'unknown'))
     WHERE normalized_transaction_id = v_norm;
    RETURN true;
  END IF;

  -- Récupération sûre : ancienne réservation incomplète sans commande attachée.
  IF _order_id IS NOT NULL AND v_existing_order_id IS NULL THEN
    UPDATE public.paypal_ff_used_transaction_ids
       SET first_order_id = _order_id,
           first_user_id = COALESCE(first_user_id, _user_id),
           amount_eur = COALESCE(amount_eur, _amount_eur),
           source = coalesce(_source, source, 'unknown')
     WHERE normalized_transaction_id = v_norm
       AND first_order_id IS NULL;
    RETURN FOUND;
  END IF;

  RETURN false;
END;
$function$;

CREATE OR REPLACE FUNCTION public.enforce_unique_paypal_ff_txid_on_order()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_norm text;
  v_reserved boolean;
BEGIN
  IF NEW.paypal_ff_transaction_id IS NULL OR btrim(NEW.paypal_ff_transaction_id) = '' THEN
    RETURN NEW;
  END IF;

  v_norm := public.normalize_paypal_ff_transaction_id(NEW.paypal_ff_transaction_id);
  IF length(v_norm) < 8 THEN
    RAISE EXCEPTION 'PAYPAL_FF_TRANSACTION_INVALID_FORMAT' USING ERRCODE = '22023';
  END IF;
  NEW.paypal_ff_transaction_id := v_norm;

  IF TG_OP = 'INSERT' OR NEW.paypal_ff_transaction_id IS DISTINCT FROM OLD.paypal_ff_transaction_id THEN
    v_reserved := public.reserve_paypal_ff_transaction_id(
      v_norm,
      NEW.id,
      NEW.user_id,
      NEW.total,
      COALESCE('orders_trigger/' || NULLIF(NEW.paypal_ff_verified_via, ''), 'orders_trigger')
    );
    IF NOT v_reserved THEN
      RAISE EXCEPTION 'PAYPAL_FF_TRANSACTION_ALREADY_USED' USING ERRCODE = '23505';
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;