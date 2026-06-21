CREATE TABLE public.referral_tiers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  label text NOT NULL,
  min_referrals integer NOT NULL DEFAULT 0,
  icon text NOT NULL DEFAULT 'Trophy',
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.referral_tiers TO anon, authenticated;
GRANT ALL ON public.referral_tiers TO service_role;

ALTER TABLE public.referral_tiers ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can view referral tiers"
ON public.referral_tiers FOR SELECT
USING (true);

CREATE TRIGGER trg_referral_tiers_updated_at
BEFORE UPDATE ON public.referral_tiers
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE INDEX idx_referral_tiers_sort ON public.referral_tiers (sort_order);