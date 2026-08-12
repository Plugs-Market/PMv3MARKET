REVOKE ALL ON FUNCTION public.claim_stored_keys(uuid, integer, uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.deliver_stored_keys(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.deliver_stored_keys_on_paid() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_stored_keys(uuid, integer, uuid, uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.deliver_stored_keys(uuid) TO service_role;