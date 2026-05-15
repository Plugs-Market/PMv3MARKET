CREATE TABLE IF NOT EXISTS public.casino_pool (
  id integer PRIMARY KEY DEFAULT 1,
  total_revenue_tokens bigint NOT NULL DEFAULT 0,
  total_distributed_tokens bigint NOT NULL DEFAULT 0,
  payout_ratio numeric NOT NULL DEFAULT 0.5,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT casino_pool_singleton CHECK (id = 1)
);

INSERT INTO public.casino_pool (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.casino_pool ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_casino_pool" ON public.casino_pool
  AS RESTRICTIVE FOR ALL TO anon, authenticated
  USING (false) WITH CHECK (false);