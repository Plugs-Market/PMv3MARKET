
-- Remove sensitive tables from Realtime publication
ALTER PUBLICATION supabase_realtime DROP TABLE public.app_users;
ALTER PUBLICATION supabase_realtime DROP TABLE public.invoices;

-- Make ticket-attachments bucket private
UPDATE storage.buckets SET public = false WHERE id = 'ticket-attachments';

-- Drop the permissive public read policy on ticket-attachments
DROP POLICY IF EXISTS "Public read ticket-attachments" ON storage.objects;
