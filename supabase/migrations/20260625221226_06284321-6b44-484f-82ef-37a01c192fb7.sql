
-- gift_items: catalog of redeemable products
CREATE TABLE public.gift_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  variant_id UUID REFERENCES public.product_variants(id) ON DELETE CASCADE,
  points_cost INTEGER NOT NULL CHECK (points_cost >= 0),
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX gift_items_unique_combo ON public.gift_items (product_id, COALESCE(variant_id, '00000000-0000-0000-0000-000000000000'::uuid));
CREATE INDEX gift_items_points_idx ON public.gift_items (points_cost);

GRANT ALL ON public.gift_items TO service_role;
ALTER TABLE public.gift_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny_all_gift_items" ON public.gift_items AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

CREATE TRIGGER trg_gift_items_updated_at BEFORE UPDATE ON public.gift_items
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- gift_redemptions: history of point exchanges
CREATE TABLE public.gift_redemptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.app_users(id) ON DELETE CASCADE,
  gift_item_id UUID REFERENCES public.gift_items(id) ON DELETE SET NULL,
  product_id UUID,
  variant_id UUID,
  product_name TEXT,
  variant_label TEXT,
  points_spent INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  admin_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX gift_redemptions_user_idx ON public.gift_redemptions (user_id, created_at DESC);
CREATE INDEX gift_redemptions_status_idx ON public.gift_redemptions (status);

GRANT ALL ON public.gift_redemptions TO service_role;
ALTER TABLE public.gift_redemptions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny_all_gift_redemptions" ON public.gift_redemptions AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

CREATE TRIGGER trg_gift_redemptions_updated_at BEFORE UPDATE ON public.gift_redemptions
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
