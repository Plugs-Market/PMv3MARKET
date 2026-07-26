ALTER TABLE public.reseller_sales
  ADD COLUMN IF NOT EXISTS tracking_number text,
  ADD COLUMN IF NOT EXISTS tracking_message text,
  ADD COLUMN IF NOT EXISTS tracking_sent_at timestamptz;

ALTER TABLE public.reseller_order_forwards
  ADD COLUMN IF NOT EXISTS tracking_number text,
  ADD COLUMN IF NOT EXISTS tracking_message text,
  ADD COLUMN IF NOT EXISTS tracking_received_at timestamptz,
  ADD COLUMN IF NOT EXISTS ticket_sent_at timestamptz;