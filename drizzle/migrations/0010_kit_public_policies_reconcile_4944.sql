DO $$
BEGIN
  IF to_regclass('public.products') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "Public read products" ON public.products';
    EXECUTE 'DROP POLICY IF EXISTS "Public read active products" ON public.products';
    EXECUTE 'CREATE POLICY "Public read active products" ON public.products FOR SELECT TO anon, authenticated USING (COALESCE(is_active, true))';
  END IF;

  IF to_regclass('public.payment_methods') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "Public read payment_methods" ON public.payment_methods';
    EXECUTE 'DROP POLICY IF EXISTS "Public read enabled payment_methods" ON public.payment_methods';
    EXECUTE 'CREATE POLICY "Public read enabled payment_methods" ON public.payment_methods FOR SELECT TO anon, authenticated USING (COALESCE(is_enabled, true))';
  END IF;

  IF to_regclass('public.shipping_methods') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "Public read shipping_methods" ON public.shipping_methods';
    EXECUTE 'DROP POLICY IF EXISTS "Public read active shipping_methods" ON public.shipping_methods';
    EXECUTE 'CREATE POLICY "Public read active shipping_methods" ON public.shipping_methods FOR SELECT TO anon, authenticated USING (COALESCE(is_active, true))';
  END IF;

  IF to_regclass('public.custom_emoji_packs') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "Public read custom_emoji_packs" ON public.custom_emoji_packs';
    EXECUTE 'DROP POLICY IF EXISTS "Public read active custom_emoji_packs" ON public.custom_emoji_packs';
    EXECUTE 'CREATE POLICY "Public read active custom_emoji_packs" ON public.custom_emoji_packs FOR SELECT TO anon, authenticated USING (COALESCE(is_active, true))';
  END IF;

  IF to_regclass('public.meetup_order_forms') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "Forms readable by everyone" ON public.meetup_order_forms';
    EXECUTE 'DROP POLICY IF EXISTS "Public read active meetup_order_forms" ON public.meetup_order_forms';
    EXECUTE 'CREATE POLICY "Public read active meetup_order_forms" ON public.meetup_order_forms FOR SELECT TO anon, authenticated USING (COALESCE(is_active, true))';
  END IF;

  IF to_regclass('public.rocket_rounds') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "Rocket rounds are public" ON public.rocket_rounds';
    EXECUTE 'DROP POLICY IF EXISTS "Public read recent rocket_rounds" ON public.rocket_rounds';
    EXECUTE 'CREATE POLICY "Public read recent rocket_rounds" ON public.rocket_rounds FOR SELECT TO anon, authenticated USING (created_at > now() - interval ''7 days'')';
  END IF;
END;
$$;

NOTIFY pgrst, 'reload schema';