
-- Add RLS policy for ticket-attachments: only ticket owner can read
CREATE POLICY "Ticket owner can read attachments"
ON storage.objects FOR SELECT
TO authenticated
USING (
  bucket_id = 'ticket-attachments'
  AND (storage.foldername(name))[1] IN (
    SELECT t.id::text FROM public.support_tickets t
    WHERE t.user_id = auth.uid()
  )
);
