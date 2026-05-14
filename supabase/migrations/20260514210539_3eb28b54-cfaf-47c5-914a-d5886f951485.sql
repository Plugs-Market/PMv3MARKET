CREATE TABLE public.casino_state (
  user_id uuid PRIMARY KEY,
  credits integer NOT NULL DEFAULT 100,
  plays_today integer NOT NULL DEFAULT 0,
  last_play_date date,
  last_claim_date date,
  total_won integer NOT NULL DEFAULT 0,
  total_lost integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.casino_state ENABLE ROW LEVEL SECURITY;

CREATE POLICY deny_all_casino_state ON public.casino_state
  AS RESTRICTIVE FOR ALL TO anon, authenticated
  USING (false) WITH CHECK (false);
