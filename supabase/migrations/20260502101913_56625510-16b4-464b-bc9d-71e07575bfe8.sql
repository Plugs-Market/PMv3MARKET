ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS pending_order_id uuid;
ALTER TABLE public.ltc_invoices ADD COLUMN IF NOT EXISTS pending_order_id uuid;
ALTER TABLE public.eth_invoices ADD COLUMN IF NOT EXISTS pending_order_id uuid;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS payment_method text NOT NULL DEFAULT 'balance';

CREATE INDEX IF NOT EXISTS idx_invoices_pending_order ON public.invoices(pending_order_id) WHERE pending_order_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_ltc_invoices_pending_order ON public.ltc_invoices(pending_order_id) WHERE pending_order_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_eth_invoices_pending_order ON public.eth_invoices(pending_order_id) WHERE pending_order_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_orders_payment_method ON public.orders(payment_method);