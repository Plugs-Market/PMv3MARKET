-- Remplace les règles de lecture « tout le monde voit tout » par de vrais filtres,
-- sans toucher aux données ni aux accès serveur (service_role contourne RLS).

DROP POLICY IF EXISTS "Public read products" ON public.products;
CREATE POLICY "Public read active products"
  ON public.products FOR SELECT TO anon, authenticated
  USING (COALESCE(is_active, true));

DROP POLICY IF EXISTS "Public read payment_methods" ON public.payment_methods;
CREATE POLICY "Public read enabled payment_methods"
  ON public.payment_methods FOR SELECT TO anon, authenticated
  USING (COALESCE(is_enabled, true));

DROP POLICY IF EXISTS "Public read shipping_methods" ON public.shipping_methods;
CREATE POLICY "Public read active shipping_methods"
  ON public.shipping_methods FOR SELECT TO anon, authenticated
  USING (COALESCE(is_active, true));

DROP POLICY IF EXISTS "Public read custom_emoji_packs" ON public.custom_emoji_packs;
CREATE POLICY "Public read active custom_emoji_packs"
  ON public.custom_emoji_packs FOR SELECT TO anon, authenticated
  USING (COALESCE(is_active, true));

DROP POLICY IF EXISTS "Forms readable by everyone" ON public.meetup_order_forms;
CREATE POLICY "Public read active meetup_order_forms"
  ON public.meetup_order_forms FOR SELECT TO anon, authenticated
  USING (COALESCE(is_active, true));

DROP POLICY IF EXISTS "Rocket rounds are public" ON public.rocket_rounds;
CREATE POLICY "Public read recent rocket_rounds"
  ON public.rocket_rounds FOR SELECT TO anon, authenticated
  USING (created_at > now() - interval '7 days');

NOTIFY pgrst, 'reload schema';
