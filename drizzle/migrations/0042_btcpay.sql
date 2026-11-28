CREATE TABLE IF NOT EXISTS public.btcpay_settings (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  server_url text,
  store_id text,
  api_key_encrypted text,
  webhook_secret_encrypted text,
  webhook_id text,
  enabled boolean NOT NULL DEFAULT false,
  speed_policy text NOT NULL DEFAULT 'MediumSpeed',
  invoice_expiration_minutes integer NOT NULL DEFAULT 30,
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.btcpay_settings TO service_role;
ALTER TABLE public.btcpay_settings ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='btcpay_settings' AND policyname='btcpay_settings_deny_all') THEN
    CREATE POLICY btcpay_settings_deny_all ON public.btcpay_settings AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.btcpay_invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  btcpay_id text NOT NULL UNIQUE,
  kind text NOT NULL CHECK (kind IN ('recharge','order')),
  user_id uuid NOT NULL,
  order_id uuid,
  amount_eur numeric NOT NULL,
  status text NOT NULL DEFAULT 'New',
  additional_status text,
  checkout_link text,
  credited_at timestamptz,
  paid_at timestamptz,
  last_event text,
  raw jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS btcpay_invoices_user_idx ON public.btcpay_invoices (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS btcpay_invoices_status_idx ON public.btcpay_invoices (status, created_at DESC);
CREATE INDEX IF NOT EXISTS btcpay_invoices_order_idx ON public.btcpay_invoices (order_id);
GRANT ALL ON public.btcpay_invoices TO service_role;
ALTER TABLE public.btcpay_invoices ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='btcpay_invoices' AND policyname='btcpay_invoices_deny_all') THEN
    CREATE POLICY btcpay_invoices_deny_all ON public.btcpay_invoices AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.credit_btcpay_invoice(p_invoice_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE r public.btcpay_invoices%ROWTYPE; v_bal numeric; v_rows integer;
BEGIN
  SELECT * INTO r FROM public.btcpay_invoices WHERE id = p_invoice_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('result','not_found'); END IF;
  IF r.credited_at IS NOT NULL THEN RETURN jsonb_build_object('result','already_credited'); END IF;
  IF r.status <> 'Settled' THEN RETURN jsonb_build_object('result','not_settled','status',r.status); END IF;
  IF r.kind = 'recharge' THEN
    UPDATE public.btcpay_invoices SET credited_at = now(), updated_at = now() WHERE id = r.id;
    UPDATE public.app_users SET balance_eur = COALESCE(balance_eur,0) + COALESCE(r.amount_eur,0)
      WHERE id = r.user_id RETURNING balance_eur INTO v_bal;
    RETURN jsonb_build_object('result','wallet_credited','user_id',r.user_id,'amount_eur',r.amount_eur,'new_balance',v_bal);
  END IF;
  UPDATE public.orders SET status = 'payee' WHERE id = r.order_id AND status = 'en_attente';
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  UPDATE public.btcpay_invoices SET credited_at = now(), updated_at = now() WHERE id = r.id;
  RETURN jsonb_build_object('result', CASE WHEN v_rows > 0 THEN 'order_paid' ELSE 'order_not_pending' END,
    'order_id', r.order_id, 'user_id', r.user_id);
END $fn$;
REVOKE EXECUTE ON FUNCTION public.credit_btcpay_invoice(uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.credit_btcpay_invoice(uuid) TO service_role;

INSERT INTO public.payment_methods (code, label, is_enabled, sort_order)
SELECT 'btcpay', 'BTCPay Server', false, 7
WHERE NOT EXISTS (SELECT 1 FROM public.payment_methods WHERE code = 'btcpay');