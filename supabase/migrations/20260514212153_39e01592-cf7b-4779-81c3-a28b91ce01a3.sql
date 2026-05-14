ALTER TABLE public.casino_state
  ADD COLUMN IF NOT EXISTS extra_plays_today integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_purchase_date date;