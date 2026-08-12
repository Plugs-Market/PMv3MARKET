CREATE TABLE public.key_variant_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  variant_label text NOT NULL DEFAULT '',
  key_variant_id uuid NOT NULL REFERENCES public.key_pack_variants(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX key_variant_links_unique ON public.key_variant_links(product_id, variant_label);
GRANT ALL ON public.key_variant_links TO service_role;
ALTER TABLE public.key_variant_links ENABLE ROW LEVEL SECURITY;
CREATE POLICY "key_variant_links_deny_all" ON public.key_variant_links AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

CREATE OR REPLACE FUNCTION public.deliver_stored_keys(p_order_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  r record;
  v_total integer := 0;
  v_user uuid;
BEGIN
  SELECT user_id INTO v_user FROM public.orders WHERE id = p_order_id;

  FOR r IN
    SELECT oi.id AS item_id, oi.quantity, l.key_variant_id
      FROM public.order_items oi
      JOIN public.key_variant_links l
        ON l.product_id = oi.product_id
       AND l.variant_label = COALESCE(oi.variant_label, '')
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
$$;

REVOKE ALL ON FUNCTION public.deliver_stored_keys(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.deliver_stored_keys(uuid) TO service_role;