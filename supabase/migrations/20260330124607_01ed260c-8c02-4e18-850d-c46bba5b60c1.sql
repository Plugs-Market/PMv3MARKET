ALTER TABLE public.orders
ADD COLUMN shipping_name text,
ADD COLUMN shipping_address text,
ADD COLUMN shipping_city text,
ADD COLUMN shipping_postal_code text,
ADD COLUMN shipping_country text DEFAULT 'France';