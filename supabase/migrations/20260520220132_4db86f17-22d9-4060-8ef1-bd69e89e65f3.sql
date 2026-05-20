-- Fix realtime publication so deleting group chat messages is allowed again.
-- Column-list publications cannot publish deletes safely here, which blocks DELETE on group_messages.
-- We keep realtime limited to INSERT only; other clients already reload/fetch messages through the secure Edge Function.
ALTER PUBLICATION supabase_realtime DROP TABLE public.group_messages;
ALTER PUBLICATION supabase_realtime SET (publish = 'insert');
ALTER PUBLICATION supabase_realtime ADD TABLE public.group_messages (id, message_type, created_at);