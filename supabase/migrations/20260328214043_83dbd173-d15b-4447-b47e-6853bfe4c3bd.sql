
CREATE TABLE public.btcpay_config (
  id integer PRIMARY KEY DEFAULT 1,
  server_url text NOT NULL DEFAULT '',
  store_id text NOT NULL DEFAULT '',
  api_key_encrypted text,
  is_connected boolean NOT NULL DEFAULT false,
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

ALTER TABLE public.btcpay_config ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_btcpay_config" ON public.btcpay_config
  AS RESTRICTIVE FOR ALL TO anon, authenticated
  USING (false) WITH CHECK (false);

INSERT INTO public.btcpay_config (id) VALUES (1);
