ALTER TABLE public.site_settings
  ADD COLUMN IF NOT EXISTS min_order_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS min_order_amount numeric(10,2) NOT NULL DEFAULT 0;