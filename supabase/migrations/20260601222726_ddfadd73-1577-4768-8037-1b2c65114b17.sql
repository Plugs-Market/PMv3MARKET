DROP POLICY IF EXISTS "Public read admin_widget_orders" ON public.admin_widget_orders;

CREATE POLICY "deny_select_admin_widget_orders"
ON public.admin_widget_orders
AS RESTRICTIVE
FOR SELECT
TO anon, authenticated
USING (false);

REVOKE SELECT ON public.admin_widget_orders FROM anon, authenticated;