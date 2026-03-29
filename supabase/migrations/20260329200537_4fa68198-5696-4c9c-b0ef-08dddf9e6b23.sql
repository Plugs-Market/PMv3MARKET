
-- Remove the policy since this project uses custom auth, not Supabase Auth.
-- auth.uid() is always null. Access is handled via edge functions with service role key.
DROP POLICY IF EXISTS "Ticket owner can read attachments" ON storage.objects;
