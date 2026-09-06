CREATE TABLE public.balance_adjustments (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL,
  admin_id UUID,
  kind TEXT NOT NULL CHECK (kind IN ('eur','points')),
  delta NUMERIC NOT NULL DEFAULT 0,
  balance_after NUMERIC NOT NULL DEFAULT 0,
  reason TEXT,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

CREATE INDEX idx_balance_adjustments_user ON public.balance_adjustments (user_id, created_at DESC);

GRANT ALL ON public.balance_adjustments TO service_role;

ALTER TABLE public.balance_adjustments ENABLE ROW LEVEL SECURITY;

CREATE POLICY "balance_adjustments_deny_all" ON public.balance_adjustments AS RESTRICTIVE FOR ALL USING (false) WITH CHECK (false);