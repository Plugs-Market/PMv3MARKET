ALTER TABLE public.order_items
  ADD COLUMN IF NOT EXISTS reseller_source_id uuid,
  ADD COLUMN IF NOT EXISTS reseller_source_label text,
  ADD COLUMN IF NOT EXISTS reseller_unit_cost_eur numeric,
  ADD COLUMN IF NOT EXISTS reseller_markup_percent numeric,
  ADD COLUMN IF NOT EXISTS reseller_supplier_name text;

CREATE INDEX IF NOT EXISTS idx_order_items_reseller_source_label
  ON public.order_items (reseller_source_label);

UPDATE public.order_items oi
SET reseller_source_id = COALESCE(oi.reseller_source_id, p.reseller_source_id),
    reseller_source_label = COALESCE(
      oi.reseller_source_label,
      s.label,
      p.reseller_meta->>'supplier_label'
    ),
    reseller_unit_cost_eur = COALESCE(
      oi.reseller_unit_cost_eur,
      NULLIF(p.reseller_meta->>'reseller_price','')::numeric
    ),
    reseller_markup_percent = COALESCE(
      oi.reseller_markup_percent,
      NULLIF(p.reseller_meta->>'markup_percent','')::numeric,
      s.default_markup_percent
    ),
    reseller_supplier_name = COALESCE(
      oi.reseller_supplier_name,
      p.reseller_meta->>'supplier_name'
    )
FROM public.products p
LEFT JOIN public.reseller_sources s ON s.id = p.reseller_source_id
WHERE p.id = oi.product_id
  AND (
    p.reseller_source_id IS NOT NULL
    OR p.reseller_meta ? 'supplier_label'
    OR p.reseller_meta ? 'reseller_price'
  );