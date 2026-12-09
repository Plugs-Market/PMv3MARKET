-- Suppression des imports de produits par API tierces (Bitrefill, Kinguin,
-- CBD'Eau) : tables de livraison, clés chiffrées des fournisseurs et colonnes
-- de liaison des produits, déclinaisons et lignes de commande.

DROP TABLE IF EXISTS public.bitrefill_invoices CASCADE;
DROP TABLE IF EXISTS public.kinguin_orders CASCADE;
DROP TABLE IF EXISTS public.api_credentials CASCADE;

DROP INDEX IF EXISTS public.idx_products_bitrefill_product_id;
DROP INDEX IF EXISTS public.idx_products_kinguin_product_id;
DROP INDEX IF EXISTS public.idx_products_cbdeau_ref;
DROP INDEX IF EXISTS public.idx_product_variants_kinguin_product_id;
DROP INDEX IF EXISTS public.idx_product_variants_cbdeau_ref;

ALTER TABLE public.products
  DROP COLUMN IF EXISTS bitrefill_product_id,
  DROP COLUMN IF EXISTS bitrefill_package_id,
  DROP COLUMN IF EXISTS bitrefill_currency,
  DROP COLUMN IF EXISTS bitrefill_country,
  DROP COLUMN IF EXISTS bitrefill_meta,
  DROP COLUMN IF EXISTS kinguin_product_id,
  DROP COLUMN IF EXISTS kinguin_meta,
  DROP COLUMN IF EXISTS cbdeau_product_id,
  DROP COLUMN IF EXISTS cbdeau_reference,
  DROP COLUMN IF EXISTS cbdeau_meta;

ALTER TABLE public.product_variants
  DROP COLUMN IF EXISTS kinguin_product_id,
  DROP COLUMN IF EXISTS kinguin_margin_percent,
  DROP COLUMN IF EXISTS kinguin_meta,
  DROP COLUMN IF EXISTS cbdeau_product_id,
  DROP COLUMN IF EXISTS cbdeau_reference,
  DROP COLUMN IF EXISTS cbdeau_margin_percent,
  DROP COLUMN IF EXISTS cbdeau_meta;

ALTER TABLE public.order_items
  DROP COLUMN IF EXISTS bitrefill_invoice_id,
  DROP COLUMN IF EXISTS bitrefill_order_id,
  DROP COLUMN IF EXISTS bitrefill_status,
  DROP COLUMN IF EXISTS bitrefill_delivery,
  DROP COLUMN IF EXISTS kinguin_order_id,
  DROP COLUMN IF EXISTS kinguin_status,
  DROP COLUMN IF EXISTS kinguin_delivery;

NOTIFY pgrst, 'reload schema';
