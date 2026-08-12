ALTER TABLE public.key_variant_links
  ADD COLUMN IF NOT EXISTS keys_per_unit integer NOT NULL DEFAULT 1;

ALTER TABLE public.key_variant_links
  ADD CONSTRAINT key_variant_links_keys_per_unit_check CHECK (keys_per_unit >= 1 AND keys_per_unit <= 1000);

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
    SELECT oi.id AS item_id, oi.quantity, l.key_variant_id, l.keys_per_unit
      FROM public.order_items oi
      JOIN LATERAL (
        SELECT kl.key_variant_id, COALESCE(kl.keys_per_unit, 1) AS keys_per_unit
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
      r.key_variant_id, COALESCE(r.quantity, 1) * COALESCE(r.keys_per_unit, 1), p_order_id, r.item_id, v_user
    );
  END LOOP;

  RETURN v_total;
END;
$function$;