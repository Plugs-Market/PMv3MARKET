
-- Drop old permissive policies
DROP POLICY IF EXISTS "Anyone can read group messages" ON public.group_messages;
DROP POLICY IF EXISTS "Service role can delete messages" ON public.group_messages;
DROP POLICY IF EXISTS "Service role can insert messages" ON public.group_messages;

-- Authenticated users can read messages (required for Realtime subscriptions)
CREATE POLICY "Authenticated users can read group messages"
ON public.group_messages
FOR SELECT
TO authenticated
USING (true);

-- Block anon from reading
CREATE POLICY "deny_anon_select_group_messages"
ON public.group_messages
FOR SELECT
TO anon
USING (false);

-- Block public INSERT (only service_role via edge functions)
CREATE POLICY "deny_insert_group_messages"
ON public.group_messages
FOR INSERT
TO authenticated, anon
WITH CHECK (false);

-- Block public DELETE (only service_role via edge functions)
CREATE POLICY "deny_delete_group_messages"
ON public.group_messages
FOR DELETE
TO authenticated, anon
USING (false);

-- Block public UPDATE
CREATE POLICY "deny_update_group_messages"
ON public.group_messages
FOR UPDATE
TO authenticated, anon
USING (false)
WITH CHECK (false);
