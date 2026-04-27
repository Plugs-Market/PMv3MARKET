-- Explicitly deny anonymous INSERT on chat-images bucket.
-- Authenticated user uploads still go through the group-chat edge function
-- (which uses the service role key and bypasses RLS), so chat functionality is unaffected.

DROP POLICY IF EXISTS "Service role uploads chat images" ON storage.objects;
DROP POLICY IF EXISTS "deny_anon_chat_images_insert" ON storage.objects;
DROP POLICY IF EXISTS "deny_authenticated_chat_images_insert" ON storage.objects;

-- Block ALL direct INSERTs from client-side users (anon + authenticated) on chat-images.
-- Only service_role (used by our edge function) can write to this bucket.
CREATE POLICY "deny_client_chat_images_insert"
ON storage.objects
FOR INSERT
TO anon, authenticated
WITH CHECK (bucket_id <> 'chat-images');

-- Same protection for UPDATE / DELETE so clients cannot tamper with uploaded chat media.
DROP POLICY IF EXISTS "deny_client_chat_images_update" ON storage.objects;
CREATE POLICY "deny_client_chat_images_update"
ON storage.objects
FOR UPDATE
TO anon, authenticated
USING (bucket_id <> 'chat-images')
WITH CHECK (bucket_id <> 'chat-images');

DROP POLICY IF EXISTS "deny_client_chat_images_delete" ON storage.objects;
CREATE POLICY "deny_client_chat_images_delete"
ON storage.objects
FOR DELETE
TO anon, authenticated
USING (bucket_id <> 'chat-images');