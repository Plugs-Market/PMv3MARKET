-- Remove the permissive SELECT policy that allowed any authenticated client to read all messages.
-- All reads now go through the `group-chat` Edge Function (service_role), which validates the custom session token.
DROP POLICY IF EXISTS "Authenticated users can read group messages" ON public.group_messages;
DROP POLICY IF EXISTS "deny_anon_select_group_messages" ON public.group_messages;

-- Restrictive deny-all SELECT for both anon and authenticated roles.
CREATE POLICY "deny_select_group_messages"
ON public.group_messages
AS RESTRICTIVE
FOR SELECT
TO anon, authenticated
USING (false);
