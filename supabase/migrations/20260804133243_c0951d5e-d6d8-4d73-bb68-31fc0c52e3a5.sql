ALTER TABLE public.categories
  ADD COLUMN IF NOT EXISTS exclusive_cart boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS reseller_hidden boolean NOT NULL DEFAULT false;