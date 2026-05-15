-- Restrict realtime broadcasts on group_messages to non-sensitive metadata only.
-- Even though the content is AES-encrypted at rest, broadcasting the full row to
-- any subscriber leaks message volume, timing, and (already encrypted) payloads.
-- Clients only need a "something changed" ping; they re-fetch via the
-- authenticated edge function which performs decryption + auth checks.

ALTER PUBLICATION supabase_realtime DROP TABLE public.group_messages;
ALTER PUBLICATION supabase_realtime ADD TABLE public.group_messages (id, created_at, message_type);

-- REPLICA IDENTITY FULL is required so DELETE events still expose the `id`
-- column in `payload.old` (clients filter their local list by it).
ALTER TABLE public.group_messages REPLICA IDENTITY FULL;