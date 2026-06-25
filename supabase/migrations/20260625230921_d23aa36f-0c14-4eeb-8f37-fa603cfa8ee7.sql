
-- Track gift cart claims and claim lifecycle
ALTER TABLE public.cart_items
  ADD COLUMN IF NOT EXISTS gift_redemption_id uuid REFERENCES public.gift_redemptions(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_cart_items_gift_redemption ON public.cart_items(gift_redemption_id) WHERE gift_redemption_id IS NOT NULL;

ALTER TABLE public.gift_redemptions
  ADD COLUMN IF NOT EXISTS claimed_at timestamptz;
