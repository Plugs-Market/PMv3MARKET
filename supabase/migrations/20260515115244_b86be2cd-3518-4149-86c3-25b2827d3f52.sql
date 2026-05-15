-- Revoke EXECUTE on SECURITY DEFINER functions from public roles.
-- These are only invoked by Edge Functions (using the service role) or by
-- triggers (which run as the table owner), so anonymous/authenticated users
-- have no business calling them directly.

REVOKE EXECUTE ON FUNCTION public.track_telegram_interaction(bigint, text, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.auto_promote_to_clients() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.sync_grade_from_grades() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.update_updated_at_column() FROM PUBLIC, anon, authenticated;