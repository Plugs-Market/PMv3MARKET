
REVOKE ALL ON FUNCTION public.reserve_paypal_ff_transaction_id(text, uuid, uuid, numeric, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.is_paypal_ff_transaction_id_used(text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.enforce_unique_paypal_ff_txid_on_order() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.normalize_paypal_ff_transaction_id(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_paypal_ff_transaction_id(text, uuid, uuid, numeric, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.is_paypal_ff_transaction_id_used(text, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.normalize_paypal_ff_transaction_id(text) TO service_role;
