REVOKE EXECUTE ON FUNCTION public.claim_telegram_point_gift(text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_telegram_point_gift(text, uuid) TO service_role;