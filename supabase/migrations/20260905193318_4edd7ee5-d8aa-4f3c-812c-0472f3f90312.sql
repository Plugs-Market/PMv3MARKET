REVOKE ALL ON FUNCTION public.redeem_recharge_coupon(text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.redeem_recharge_coupon(text, uuid) TO service_role;