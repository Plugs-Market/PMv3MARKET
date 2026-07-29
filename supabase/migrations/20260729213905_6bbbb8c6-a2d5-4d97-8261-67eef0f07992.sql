DROP POLICY IF EXISTS "Referrer can view own cashback credits" ON public.referral_cashback_credits;

ALTER TABLE public.referral_cashback_credits ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.referral_cashback_credits FROM anon, authenticated;
GRANT ALL ON public.referral_cashback_credits TO service_role;

CREATE POLICY "Deny all direct access to referral cashback credits"
ON public.referral_cashback_credits
AS RESTRICTIVE
FOR ALL
TO anon, authenticated
USING (false)
WITH CHECK (false);