CREATE POLICY "No client access to paypal_ff_used_transaction_ids"
ON public.paypal_ff_used_transaction_ids
FOR ALL
TO anon, authenticated
USING (false)
WITH CHECK (false);

CREATE POLICY "No client access to paypal_ff_payment_attempts"
ON public.paypal_ff_payment_attempts
FOR ALL
TO anon, authenticated
USING (false)
WITH CHECK (false);

REVOKE ALL ON FUNCTION public.award_referral_cashback_on_order() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.award_referral_cashback_on_order() TO service_role;