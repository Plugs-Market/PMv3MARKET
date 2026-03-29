CREATE POLICY "deny_select_ticket_attachments"
ON storage.objects FOR SELECT
TO anon, authenticated
USING (bucket_id = 'ticket-attachments' AND false);

CREATE POLICY "deny_insert_ticket_attachments"
ON storage.objects FOR INSERT
TO anon, authenticated
WITH CHECK (bucket_id = 'ticket-attachments' AND false);

CREATE POLICY "deny_update_ticket_attachments"
ON storage.objects FOR UPDATE
TO anon, authenticated
USING (bucket_id = 'ticket-attachments' AND false)
WITH CHECK (bucket_id = 'ticket-attachments' AND false);

CREATE POLICY "deny_delete_ticket_attachments"
ON storage.objects FOR DELETE
TO anon, authenticated
USING (bucket_id = 'ticket-attachments' AND false);