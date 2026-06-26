
REVOKE ALL ON FUNCTION public.expire_stale_pending_invoices() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.expire_stale_pending_invoices() TO service_role, postgres;
