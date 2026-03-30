
-- Table to store encrypted shipping form field values per order
CREATE TABLE public.order_shipping_fields (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  field_label text NOT NULL,
  encrypted_value text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.order_shipping_fields ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_order_shipping_fields" ON public.order_shipping_fields
  AS RESTRICTIVE FOR ALL TO anon, authenticated
  USING (false) WITH CHECK (false);

-- Remove the JSON column since we use the new table
ALTER TABLE public.orders DROP COLUMN IF EXISTS shipping_info;
ALTER TABLE public.orders DROP COLUMN IF EXISTS shipping_name;
ALTER TABLE public.orders DROP COLUMN IF EXISTS shipping_address;
ALTER TABLE public.orders DROP COLUMN IF EXISTS shipping_city;
ALTER TABLE public.orders DROP COLUMN IF EXISTS shipping_postal_code;
ALTER TABLE public.orders DROP COLUMN IF EXISTS shipping_country;
