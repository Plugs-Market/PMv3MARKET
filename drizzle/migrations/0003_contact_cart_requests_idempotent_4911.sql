CREATE TABLE IF NOT EXISTS public.contact_cart_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.contact_cart_requests ADD COLUMN IF NOT EXISTS user_id uuid;
ALTER TABLE public.contact_cart_requests ADD COLUMN IF NOT EXISTS username text;
ALTER TABLE public.contact_cart_requests ADD COLUMN IF NOT EXISTS is_guest boolean NOT NULL DEFAULT true;
ALTER TABLE public.contact_cart_requests ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'web';
ALTER TABLE public.contact_cart_requests ADD COLUMN IF NOT EXISTS telegram_id bigint;
ALTER TABLE public.contact_cart_requests ADD COLUMN IF NOT EXISTS telegram_username text;
ALTER TABLE public.contact_cart_requests ADD COLUMN IF NOT EXISTS telegram_first_name text;
ALTER TABLE public.contact_cart_requests ADD COLUMN IF NOT EXISTS telegram_last_name text;
ALTER TABLE public.contact_cart_requests ADD COLUMN IF NOT EXISTS contact_label text;
ALTER TABLE public.contact_cart_requests ADD COLUMN IF NOT EXISTS contact_platform text;
ALTER TABLE public.contact_cart_requests ADD COLUMN IF NOT EXISTS contact_url text;
ALTER TABLE public.contact_cart_requests ADD COLUMN IF NOT EXISTS total numeric NOT NULL DEFAULT 0;
ALTER TABLE public.contact_cart_requests ADD COLUMN IF NOT EXISTS items_count integer NOT NULL DEFAULT 0;
ALTER TABLE public.contact_cart_requests ADD COLUMN IF NOT EXISTS form_data jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.contact_cart_requests ADD COLUMN IF NOT EXISTS message text;
ALTER TABLE public.contact_cart_requests ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'en_attente';
ALTER TABLE public.contact_cart_requests ADD COLUMN IF NOT EXISTS archived_at timestamptz;
ALTER TABLE public.contact_cart_requests ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE TABLE IF NOT EXISTS public.contact_cart_request_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES public.contact_cart_requests(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.contact_cart_request_items ADD COLUMN IF NOT EXISTS product_id uuid;
ALTER TABLE public.contact_cart_request_items ADD COLUMN IF NOT EXISTS product_name text;
ALTER TABLE public.contact_cart_request_items ADD COLUMN IF NOT EXISTS variant_id uuid;
ALTER TABLE public.contact_cart_request_items ADD COLUMN IF NOT EXISTS variant_label text;
ALTER TABLE public.contact_cart_request_items ADD COLUMN IF NOT EXISTS product_type text;
ALTER TABLE public.contact_cart_request_items ADD COLUMN IF NOT EXISTS category_name text;
ALTER TABLE public.contact_cart_request_items ADD COLUMN IF NOT EXISTS quantity integer NOT NULL DEFAULT 1;
ALTER TABLE public.contact_cart_request_items ADD COLUMN IF NOT EXISTS price numeric NOT NULL DEFAULT 0;

GRANT ALL ON public.contact_cart_requests TO service_role;
GRANT ALL ON public.contact_cart_request_items TO service_role;

ALTER TABLE public.contact_cart_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contact_cart_request_items ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS idx_ccr_created_at ON public.contact_cart_requests (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ccr_status ON public.contact_cart_requests (status);
CREATE INDEX IF NOT EXISTS idx_ccr_archived_at ON public.contact_cart_requests (archived_at);
CREATE INDEX IF NOT EXISTS idx_ccri_request_id ON public.contact_cart_request_items (request_id);

NOTIFY pgrst, 'reload schema';