-- 1) Enable RLS (defense in depth — edge functions use service_role and bypass RLS).
ALTER TABLE public.points_rewards_pending ENABLE ROW LEVEL SECURITY;

-- Deny-all policy: no direct client access. Edge functions (service_role) bypass RLS.
DROP POLICY IF EXISTS "deny all client access" ON public.points_rewards_pending;
CREATE POLICY "deny all client access"
ON public.points_rewards_pending
AS RESTRICTIVE
FOR ALL
TO anon, authenticated
USING (false)
WITH CHECK (false);

-- 2) Prevent duplicate one-shot rewards per user (e.g. signup must be unique).
-- Use a partial unique index so future repeatable rules (e.g. daily login)
-- can opt out by storing a non-NULL discriminator in created_at bucket if needed.
DROP INDEX IF EXISTS public.points_rewards_pending_user_rule_unique;
CREATE UNIQUE INDEX points_rewards_pending_user_rule_unique
ON public.points_rewards_pending (user_id, rule_key)
WHERE rule_key IN ('signup');