CREATE OR REPLACE FUNCTION public.normalize_variant_label(_label text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public'
AS $$
  SELECT lower(btrim(coalesce(_label, '')))
$$;

CREATE OR REPLACE FUNCTION public.variant_label_tail(_label text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public'
AS $$
  SELECT lower(btrim(regexp_replace(coalesce(_label, ''), '^.*[—–-]\s*', '')))
$$;

CREATE OR REPLACE FUNCTION public.deliver_stored_keys(p_order_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  r record;
  v_total integer := 0;
  v_user uuid;
BEGIN
  SELECT user_id INTO v_user FROM public.orders WHERE id = p_order_id;

  FOR r IN
    SELECT oi.id AS item_id, oi.quantity, l.key_variant_id
      FROM public.order_items oi
      JOIN LATERAL (
        SELECT kl.key_variant_id
          FROM public.key_variant_links kl
         WHERE kl.product_id = oi.product_id
           AND (
             public.normalize_variant_label(kl.variant_label) = public.normalize_variant_label(COALESCE(oi.variant_label, ''))
             OR public.normalize_variant_label(kl.variant_label) = public.variant_label_tail(COALESCE(oi.variant_label, ''))
             OR public.variant_label_tail(kl.variant_label) = public.variant_label_tail(COALESCE(oi.variant_label, ''))
           )
         ORDER BY (public.normalize_variant_label(kl.variant_label) = public.normalize_variant_label(COALESCE(oi.variant_label, ''))) DESC
         LIMIT 1
      ) l ON true
     WHERE oi.order_id = p_order_id
  LOOP
    IF EXISTS (SELECT 1 FROM public.stored_keys WHERE order_item_id = r.item_id) THEN
      CONTINUE;
    END IF;
    v_total := v_total + public.claim_stored_keys(
      r.key_variant_id, COALESCE(r.quantity, 1), p_order_id, r.item_id, v_user
    );
  END LOOP;

  RETURN v_total;
END;
$function$;

CREATE OR REPLACE FUNCTION public.award_referral_cashback_on_order()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_buyer public.app_users%ROWTYPE;
  v_referrer_user_id uuid;
  v_referrer_chat_id bigint;
  v_total numeric := 0;
  v_rows integer := 0;
BEGIN
  IF NEW.user_id IS NULL THEN RETURN NEW; END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'payee' THEN RETURN NEW; END IF;
  ELSE
    IF NEW.status <> 'payee' THEN RETURN NEW; END IF;
    IF OLD.status IN ('payee','livree') THEN RETURN NEW; END IF;
  END IF;

  IF COALESCE(NEW.total, 0) <= 0 THEN RETURN NEW; END IF;
  IF NEW.payment_method = 'gift' THEN RETURN NEW; END IF;

  IF EXISTS (SELECT 1 FROM public.referral_cashback_credits WHERE order_id = NEW.id) THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_buyer FROM public.app_users WHERE id = NEW.user_id;
  IF NOT FOUND OR v_buyer.telegram_id IS NULL THEN RETURN NEW; END IF;

  SELECT referred_by_user_id, referred_by_chat_id
    INTO v_referrer_user_id, v_referrer_chat_id
    FROM public.telegram_interactions
   WHERE chat_id = v_buyer.telegram_id
   LIMIT 1;

  IF v_referrer_user_id IS NULL AND v_referrer_chat_id IS NOT NULL THEN
    SELECT id INTO v_referrer_user_id FROM public.app_users
      WHERE telegram_id = v_referrer_chat_id LIMIT 1;
  END IF;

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
     AND p.referral_cashback_percent <= 100
     AND (
       p.product_type ILIKE '%ENVOIE POSTAL%'
       OR p.product_type ILIKE '%SERVICES%'
       OR p.product_type ILIKE '%KEYS%'
     );

  IF v_total <= 0 THEN RETURN NEW; END IF;

  IF v_total > NEW.total THEN
    v_total := NEW.total;
  END IF;

  v_total := round(v_total, 2);
  IF v_total <= 0 THEN RETURN NEW; END IF;

  INSERT INTO public.referral_cashback_credits
    (order_id, referrer_user_id, buyer_user_id, amount_eur)
  VALUES (NEW.id, v_referrer_user_id, NEW.user_id, v_total)
  ON CONFLICT (order_id) DO NOTHING;

  GET DIAGNOSTICS v_rows = ROW_COUNT;

  IF v_rows > 0 THEN
    UPDATE public.app_users
       SET balance_eur = COALESCE(balance_eur, 0) + v_total
     WHERE id = v_referrer_user_id;
  END IF;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.queue_reseller_payouts_on_delivery()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  r record;
BEGIN
  IF NEW.status <> 'livree' THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'livree' THEN RETURN NEW; END IF;

  FOR r IN
    SELECT s.id AS source_id,
           s.label AS source_label,
           round(SUM(
             (oi.price * oi.quantity)
             / (1 + (COALESCE((p.reseller_meta->>'markup_percent')::numeric, s.default_markup_percent, 0) / 100.0))
           )::numeric, 2) AS amount_eur,
           jsonb_agg(jsonb_build_object(
             'order_item_id', oi.id,
             'product_id', p.id,
             'product_name', COALESCE(p.reseller_meta->>'supplier_name', oi.product_name),
             'variant_label', oi.variant_label,
             'quantity', oi.quantity,
             'sale_price', oi.price
           )) AS items
      FROM public.order_items oi
      JOIN public.products p ON p.id = oi.product_id
      JOIN public.reseller_sources s ON s.id = p.reseller_source_id
     WHERE oi.order_id = NEW.id
       AND s.is_active = true
       AND s.payout_enabled = true
       AND (
         p.product_type ILIKE '%ENVOIE POSTAL%'
         OR p.product_type ILIKE '%SERVICES%'
         OR p.product_type ILIKE '%KEYS%'
       )
     GROUP BY s.id, s.label
  LOOP
    IF r.amount_eur > 0 THEN
      INSERT INTO public.reseller_payouts (order_id, source_id, source_label, amount_eur, items, status)
      VALUES (NEW.id, r.source_id, r.source_label, r.amount_eur, r.items, 'pending')
      ON CONFLICT (order_id, source_id) DO NOTHING;
    END IF;
  END LOOP;

  RETURN NEW;
END;
$function$;