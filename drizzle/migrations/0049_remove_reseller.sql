-- Suppression complète de l'API Reseller (partage de catalogue entre boutiques) :
-- clés revendeur, boutiques fournisseurs, ventes, transmissions et archives,
-- ainsi que les colonnes revendeur des produits, catégories et lignes de commande.

DROP TABLE IF EXISTS public.reseller_order_forwards CASCADE;
DROP TABLE IF EXISTS public.reseller_sales CASCADE;
DROP TABLE IF EXISTS public.reseller_archives CASCADE;
DROP TABLE IF EXISTS public.reseller_api_keys CASCADE;
DROP TABLE IF EXISTS public.reseller_sources CASCADE;

DROP INDEX IF EXISTS public.products_reseller_remote_idx;
DROP INDEX IF EXISTS public.idx_order_items_reseller_source_label;

ALTER TABLE public.products
  DROP COLUMN IF EXISTS reseller_source_id,
  DROP COLUMN IF EXISTS reseller_remote_id,
  DROP COLUMN IF EXISTS reseller_meta;

ALTER TABLE public.categories
  DROP COLUMN IF EXISTS reseller_hidden;

ALTER TABLE public.order_items
  DROP COLUMN IF EXISTS reseller_source_id,
  DROP COLUMN IF EXISTS reseller_source_label,
  DROP COLUMN IF EXISTS reseller_unit_cost_eur,
  DROP COLUMN IF EXISTS reseller_markup_percent,
  DROP COLUMN IF EXISTS reseller_supplier_name;

NOTIFY pgrst, 'reload schema';
