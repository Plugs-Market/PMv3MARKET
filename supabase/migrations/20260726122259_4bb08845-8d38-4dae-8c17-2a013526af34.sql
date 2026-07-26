ALTER TABLE public.reseller_sales
  ADD COLUMN IF NOT EXISTS callback_url text,
  ADD COLUMN IF NOT EXISTS callback_secret text,
  ADD COLUMN IF NOT EXISTS tracking_pushed_at timestamptz,
  ADD COLUMN IF NOT EXISTS tracking_push_error text;

ALTER TABLE public.reseller_order_forwards
  ADD COLUMN IF NOT EXISTS callback_secret text,
  ADD COLUMN IF NOT EXISTS auto_ticket boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS ticket_tracking_hash text;