DROP POLICY IF EXISTS "Deny all direct access to referral cashback credits" ON public.referral_cashback_credits;

CREATE POLICY "Deny all direct access to referral cashback credits"
ON public.referral_cashback_credits
FOR ALL
TO anon, authenticated
USING (false)
WITH CHECK (false);