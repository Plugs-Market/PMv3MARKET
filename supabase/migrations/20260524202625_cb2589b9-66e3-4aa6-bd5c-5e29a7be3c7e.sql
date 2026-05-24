-- Remove broad SELECT (listing) policy on public chat-stickers bucket.
-- Files remain accessible via public URLs because the bucket is public;
-- only the ability to *list* files is removed for anon/authenticated clients.
-- Admin edge functions use service_role and bypass RLS, so admin listing still works.
DROP POLICY IF EXISTS "Public read chat-stickers" ON storage.objects;