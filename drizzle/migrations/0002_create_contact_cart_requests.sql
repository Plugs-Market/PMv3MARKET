CREATE TABLE public.contact_cart_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid,
  username text,
  is_guest boolean NOT NULL DEFAULT true,
  source text NOT NULL DEFAULT 'web',
  telegram_id bigint,
  telegram_username text,
  telegram_first_name text,
  telegram_last_name text,
  contact_label text,
  contact_platform text,
  contact_url text,
  total numeric NOT NULL DEFAULT 0,
  items_count integer NOT NULL DEFAULT 0,
  form_data jsonb NOT NULL DEFAULT '[]'::jsonb,
  message text,
  status text NOT NULL DEFAULT 'en_attente',
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.contact_cart_request_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES public.contact_cart_requests(id) ON DELETE CASCADE,
  product_id uuid,
  product_name text,
  variant_id uuid,
  variant_label text,
  product_type text,
  category_name text,
  quantity integer NOT NULL DEFAULT 1,
  price numeric NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_contact_cart_requests_created_at ON public.contact_cart_requests (created_at DESC);
CREATE INDEX idx_contact_cart_requests_status ON public.contact_cart_requests (status);
CREATE INDEX idx_contact_cart_request_items_request ON public.contact_cart_request_items (request_id);

GRANT ALL ON public.contact_cart_requests TO service_role;
GRANT ALL ON public.contact_cart_request_items TO service_role;

ALTER TABLE public.contact_cart_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contact_cart_request_items ENABLE ROW LEVEL SECURITY;

CREATE POLICY "contact_cart_requests_deny_all" ON public.contact_cart_requests
  AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY "contact_cart_request_items_deny_all" ON public.contact_cart_request_items
  AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);