-- Convertit les règles "deny" permissives en règles RESTRICTIVES réellement bloquantes
-- pour les rôles client (anon, authenticated). Aucun accès existant n'est élargi.

-- ticket-attachments
DROP POLICY IF EXISTS "deny_select_ticket_attachments" ON storage.objects;
DROP POLICY IF EXISTS "deny_insert_ticket_attachments" ON storage.objects;
DROP POLICY IF EXISTS "deny_update_ticket_attachments" ON storage.objects;
DROP POLICY IF EXISTS "deny_delete_ticket_attachments" ON storage.objects;

CREATE POLICY "deny_select_ticket_attachments" ON storage.objects
  AS RESTRICTIVE FOR SELECT TO anon, authenticated
  USING (bucket_id <> 'ticket-attachments');

CREATE POLICY "deny_insert_ticket_attachments" ON storage.objects
  AS RESTRICTIVE FOR INSERT TO anon, authenticated
  WITH CHECK (bucket_id <> 'ticket-attachments');

CREATE POLICY "deny_update_ticket_attachments" ON storage.objects
  AS RESTRICTIVE FOR UPDATE TO anon, authenticated
  USING (bucket_id <> 'ticket-attachments')
  WITH CHECK (bucket_id <> 'ticket-attachments');

CREATE POLICY "deny_delete_ticket_attachments" ON storage.objects
  AS RESTRICTIVE FOR DELETE TO anon, authenticated
  USING (bucket_id <> 'ticket-attachments');

-- chat-images
DROP POLICY IF EXISTS "deny_client_chat_images_insert" ON storage.objects;
DROP POLICY IF EXISTS "deny_client_chat_images_update" ON storage.objects;
DROP POLICY IF EXISTS "deny_client_chat_images_delete" ON storage.objects;

CREATE POLICY "deny_client_chat_images_insert" ON storage.objects
  AS RESTRICTIVE FOR INSERT TO anon, authenticated
  WITH CHECK (bucket_id <> 'chat-images');

CREATE POLICY "deny_client_chat_images_update" ON storage.objects
  AS RESTRICTIVE FOR UPDATE TO anon, authenticated
  USING (bucket_id <> 'chat-images')
  WITH CHECK (bucket_id <> 'chat-images');

CREATE POLICY "deny_client_chat_images_delete" ON storage.objects
  AS RESTRICTIVE FOR DELETE TO anon, authenticated
  USING (bucket_id <> 'chat-images');

-- images produits : aucun envoi ni suppression directe par les clients
DROP POLICY IF EXISTS "No direct upload product images" ON storage.objects;
DROP POLICY IF EXISTS "No direct delete product images" ON storage.objects;

CREATE POLICY "No direct upload product images" ON storage.objects
  AS RESTRICTIVE FOR INSERT TO anon, authenticated
  WITH CHECK (false);

CREATE POLICY "No direct delete product images" ON storage.objects
  AS RESTRICTIVE FOR DELETE TO anon, authenticated
  USING (false);
