-- Create product_variant_groups table
CREATE TABLE public.product_variant_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL,
  name text,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_pvg_product ON public.product_variant_groups(product_id);

ALTER TABLE public.product_variant_groups ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Public read product_variant_groups"
  ON public.product_variant_groups FOR SELECT
  TO anon, authenticated
  USING (true);

CREATE POLICY "deny_write_pvg"
  ON public.product_variant_groups AS RESTRICTIVE FOR INSERT
  TO anon, authenticated
  WITH CHECK (false);

CREATE POLICY "deny_update_pvg"
  ON public.product_variant_groups AS RESTRICTIVE FOR UPDATE
  TO anon, authenticated
  USING (false) WITH CHECK (false);

CREATE POLICY "deny_delete_pvg"
  ON public.product_variant_groups AS RESTRICTIVE FOR DELETE
  TO anon, authenticated
  USING (false);

-- Add group_id to product_variants (nullable for retro-compat)
ALTER TABLE public.product_variants
  ADD COLUMN group_id uuid REFERENCES public.product_variant_groups(id) ON DELETE CASCADE;

CREATE INDEX idx_pv_group ON public.product_variants(group_id);
