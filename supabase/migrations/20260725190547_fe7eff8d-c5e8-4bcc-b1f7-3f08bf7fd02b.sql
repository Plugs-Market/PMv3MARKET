-- Supplier side: API keys issued to reseller shops
CREATE TABLE public.reseller_api_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  label text NOT NULL,
  key_hash text NOT NULL UNIQUE,
  key_prefix text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  discount_percent numeric NOT NULL DEFAULT 0,
  allowed_category_ids uuid[] NOT NULL DEFAULT '{}',
  allowed_ips text[] NOT NULL DEFAULT '{}',
  request_count integer NOT NULL DEFAULT 0,
  last_used_at timestamptz,
  notes text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.reseller_api_keys TO service_role;
ALTER TABLE public.reseller_api_keys ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny_all_client_access" ON public.reseller_api_keys AS RESTRICTIVE TO anon, authenticated USING (false) WITH CHECK (false);
CREATE TRIGGER reseller_api_keys_set_updated_at BEFORE UPDATE ON public.reseller_api_keys FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Reseller side: upstream supplier shop(s) this shop buys from
CREATE TABLE public.reseller_sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  label text NOT NULL,
  base_url text NOT NULL,
  api_key_encrypted text NOT NULL,
  key_prefix text,
  is_active boolean NOT NULL DEFAULT true,
  default_markup_percent numeric NOT NULL DEFAULT 0,
  last_sync_at timestamptz,
  updated_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.reseller_sources TO service_role;
ALTER TABLE public.reseller_sources ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny_all_client_access" ON public.reseller_sources AS RESTRICTIVE TO anon, authenticated USING (false) WITH CHECK (false);
CREATE TRIGGER reseller_sources_set_updated_at BEFORE UPDATE ON public.reseller_sources FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Link imported products back to their supplier
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS reseller_source_id uuid,
  ADD COLUMN IF NOT EXISTS reseller_remote_id uuid,
  ADD COLUMN IF NOT EXISTS reseller_meta jsonb;

CREATE INDEX IF NOT EXISTS products_reseller_remote_idx ON public.products (reseller_source_id, reseller_remote_id);