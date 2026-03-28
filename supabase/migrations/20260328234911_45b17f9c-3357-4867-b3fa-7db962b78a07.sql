INSERT INTO storage.buckets (id, name, public)
VALUES ('ticket-attachments', 'ticket-attachments', true)
ON CONFLICT (id) DO NOTHING;

CREATE POLICY "Public read ticket-attachments"
ON storage.objects FOR SELECT
TO anon, authenticated
USING (bucket_id = 'ticket-attachments');