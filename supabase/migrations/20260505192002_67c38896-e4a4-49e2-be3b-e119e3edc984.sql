CREATE TABLE IF NOT EXISTS public.eth_withdrawals (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  admin_user_id uuid NOT NULL,
  admin_username text NOT NULL,
  destination text NOT NULL,
  total_sent_eth text NOT NULL DEFAULT '0',
  tx_count integer NOT NULL DEFAULT 0,
  success_count integer NOT NULL DEFAULT 0,
  results jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

ALTER TABLE public.eth_withdrawals ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_eth_withdrawals" ON public.eth_withdrawals
  AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

CREATE INDEX IF NOT EXISTS idx_eth_withdrawals_created_at ON public.eth_withdrawals(created_at DESC);