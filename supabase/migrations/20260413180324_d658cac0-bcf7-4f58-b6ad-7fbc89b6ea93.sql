
ALTER TABLE public.group_messages
ADD COLUMN reply_to_id uuid DEFAULT NULL,
ADD COLUMN reply_to_username text DEFAULT NULL,
ADD COLUMN reply_to_content text DEFAULT NULL;
