CREATE TABLE public.admin_widget_orders (
  key TEXT PRIMARY KEY,
  ordered_ids TEXT[] NOT NULL DEFAULT '{}',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.admin_widget_orders ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Public read admin_widget_orders"
ON public.admin_widget_orders FOR SELECT
TO anon, authenticated
USING (true);

CREATE POLICY "deny_write_admin_widget_orders"
ON public.admin_widget_orders AS RESTRICTIVE FOR INSERT
TO anon, authenticated
WITH CHECK (false);

CREATE POLICY "deny_update_admin_widget_orders"
ON public.admin_widget_orders AS RESTRICTIVE FOR UPDATE
TO anon, authenticated
USING (false) WITH CHECK (false);

CREATE POLICY "deny_delete_admin_widget_orders"
ON public.admin_widget_orders AS RESTRICTIVE FOR DELETE
TO anon, authenticated
USING (false);