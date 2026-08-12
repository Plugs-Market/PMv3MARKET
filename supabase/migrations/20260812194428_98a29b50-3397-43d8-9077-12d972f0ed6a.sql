CREATE TABLE public.key_delivery_dismissals (
  order_item_id uuid PRIMARY KEY,
  order_id uuid NOT NULL,
  reason text,
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

GRANT ALL ON public.key_delivery_dismissals TO service_role;

ALTER TABLE public.key_delivery_dismissals ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny all key_delivery_dismissals"
ON public.key_delivery_dismissals
AS RESTRICTIVE
FOR ALL
USING (false)
WITH CHECK (false);