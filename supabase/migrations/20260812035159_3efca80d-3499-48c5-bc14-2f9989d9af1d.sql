-- === Keys Storage =========================================================
CREATE TABLE public.key_packs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  description text,
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.key_packs TO service_role;
ALTER TABLE public.key_packs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "key_packs_deny_all" ON public.key_packs AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

CREATE TABLE public.key_pack_variants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pack_id uuid NOT NULL REFERENCES public.key_packs(id) ON DELETE CASCADE,
  label text NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  low_stock_threshold integer NOT NULL DEFAULT 5,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.key_pack_variants TO service_role;
ALTER TABLE public.key_pack_variants ENABLE ROW LEVEL SECURITY;
CREATE POLICY "key_pack_variants_deny_all" ON public.key_pack_variants AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

CREATE TABLE public.stored_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pack_id uuid NOT NULL REFERENCES public.key_packs(id) ON DELETE CASCADE,
  variant_id uuid NOT NULL REFERENCES public.key_pack_variants(id) ON DELETE CASCADE,
  value_encrypted text NOT NULL,
  value_hash text NOT NULL,
  note text,
  is_used boolean NOT NULL DEFAULT false,
  used_at timestamptz,
  order_id uuid,
  order_item_id uuid,
  user_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX stored_keys_variant_hash_key ON public.stored_keys(variant_id, value_hash);
CREATE INDEX stored_keys_variant_available_idx ON public.stored_keys(variant_id, is_used);
CREATE INDEX stored_keys_order_idx ON public.stored_keys(order_id);
GRANT ALL ON public.stored_keys TO service_role;
ALTER TABLE public.stored_keys ENABLE ROW LEVEL SECURITY;
CREATE POLICY "stored_keys_deny_all" ON public.stored_keys AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

CREATE TABLE public.stored_key_reveals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key_id uuid NOT NULL REFERENCES public.stored_keys(id) ON DELETE CASCADE,
  admin_id uuid,
  revealed_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.stored_key_reveals TO service_role;
ALTER TABLE public.stored_key_reveals ENABLE ROW LEVEL SECURITY;
CREATE POLICY "stored_key_reveals_deny_all" ON public.stored_key_reveals AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

CREATE TRIGGER key_packs_set_updated_at BEFORE UPDATE ON public.key_packs
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER key_pack_variants_set_updated_at BEFORE UPDATE ON public.key_pack_variants
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Liaison boutique
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS key_pack_id uuid REFERENCES public.key_packs(id) ON DELETE SET NULL;
ALTER TABLE public.product_variants ADD COLUMN IF NOT EXISTS key_variant_id uuid REFERENCES public.key_pack_variants(id) ON DELETE SET NULL;

-- Attribution atomique des clés
CREATE OR REPLACE FUNCTION public.claim_stored_keys(
  p_variant_id uuid,
  p_qty integer,
  p_order_id uuid,
  p_order_item_id uuid,
  p_user_id uuid
) RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_count integer := 0;
BEGIN
  IF p_qty IS NULL OR p_qty <= 0 THEN RETURN 0; END IF;

  WITH picked AS (
    SELECT id FROM public.stored_keys
     WHERE variant_id = p_variant_id AND is_used = false
     ORDER BY created_at
     FOR UPDATE SKIP LOCKED
     LIMIT p_qty
  )
  UPDATE public.stored_keys k
     SET is_used = true,
         used_at = now(),
         order_id = p_order_id,
         order_item_id = p_order_item_id,
         user_id = p_user_id
    FROM picked
   WHERE k.id = picked.id;

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

-- Livraison de toutes les lignes d'une commande (idempotent)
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
    SELECT oi.id AS item_id, oi.quantity, pv.key_variant_id
      FROM public.order_items oi
      JOIN public.products p ON p.id = oi.product_id
      JOIN public.product_variants pv
        ON pv.product_id = p.id
       AND pv.label IS NOT DISTINCT FROM oi.variant_label
     WHERE oi.order_id = p_order_id
       AND p.key_pack_id IS NOT NULL
       AND pv.key_variant_id IS NOT NULL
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

CREATE OR REPLACE FUNCTION public.deliver_stored_keys_on_paid()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF NEW.status IN ('payee','livree')
     AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM NEW.status)
  THEN
    PERFORM public.deliver_stored_keys(NEW.id);
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_deliver_stored_keys
AFTER INSERT OR UPDATE ON public.orders
FOR EACH ROW EXECUTE FUNCTION public.deliver_stored_keys_on_paid();