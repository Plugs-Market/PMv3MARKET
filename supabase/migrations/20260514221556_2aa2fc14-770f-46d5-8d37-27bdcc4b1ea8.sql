CREATE TABLE public.casino_spins (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL,
  bet INTEGER NOT NULL DEFAULT 0,
  win INTEGER NOT NULL DEFAULT 0,
  net INTEGER NOT NULL DEFAULT 0,
  combo TEXT NOT NULL DEFAULT 'none',
  reels TEXT[] NOT NULL DEFAULT '{}',
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

CREATE INDEX idx_casino_spins_user_created ON public.casino_spins(user_id, created_at DESC);

ALTER TABLE public.casino_spins ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_casino_spins" ON public.casino_spins
  AS RESTRICTIVE FOR ALL TO anon, authenticated
  USING (false) WITH CHECK (false);