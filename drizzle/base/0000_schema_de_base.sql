-- Schéma de base de PMv3 MARKET : regroupe, dans l'ordre et sans modification, les 349
-- migrations historiques de supabase/migrations (2026).
-- Appliqué avant les migrations drizzle par le script d'installation.

-- ===== 20260323191810_8bc56984-745a-490c-a19a-38a97832ad34.sql =====
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE public.app_users (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  seed_hash TEXT NOT NULL,
  telegram_id BIGINT UNIQUE,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

ALTER TABLE public.app_users ENABLE ROW LEVEL SECURITY;

CREATE POLICY "No direct access to app_users"
ON public.app_users
FOR ALL
TO anon, authenticated
USING (false)
WITH CHECK (false);

CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public;

CREATE TRIGGER update_app_users_updated_at
BEFORE UPDATE ON public.app_users
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ===== 20260323205829_a7402ae1-7822-4d8d-ab9e-eacdc3e5bafa.sql =====
ALTER TABLE public.app_users ADD COLUMN grade text NOT NULL DEFAULT 'membre';

-- ===== 20260323211637_0283b223-28e5-4c4b-ae37-2bb07d0ab6fe.sql =====

CREATE TABLE public.session_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.app_users(id) ON DELETE CASCADE,
  token_hash text NOT NULL,
  expires_at timestamp with time zone NOT NULL DEFAULT (now() + interval '7 days'),
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

ALTER TABLE public.session_tokens ENABLE ROW LEVEL SECURITY;

CREATE POLICY "No direct access to session_tokens" ON public.session_tokens
  FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

CREATE INDEX idx_session_tokens_token_hash ON public.session_tokens(token_hash);
CREATE INDEX idx_session_tokens_user_id ON public.session_tokens(user_id);

CREATE TABLE public.rate_limits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key text NOT NULL,
  attempts integer NOT NULL DEFAULT 1,
  window_start timestamp with time zone NOT NULL DEFAULT now()
);

ALTER TABLE public.rate_limits ENABLE ROW LEVEL SECURITY;

CREATE POLICY "No direct access to rate_limits" ON public.rate_limits
  FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

CREATE INDEX idx_rate_limits_key ON public.rate_limits(key);

-- ===== 20260323215747_66f2dbf0-a71a-42c8-bf17-cf7398242bc8.sql =====

CREATE TABLE public.categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE public.subcategories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category_id uuid NOT NULL REFERENCES public.categories(id) ON DELETE CASCADE,
  name text NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  UNIQUE(category_id, name)
);

CREATE TABLE public.farms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subcategories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.farms ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Public read categories" ON public.categories FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "Public read subcategories" ON public.subcategories FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "Public read farms" ON public.farms FOR SELECT TO anon, authenticated USING (true);

CREATE POLICY "No direct write categories" ON public.categories FOR INSERT TO anon, authenticated WITH CHECK (false);
CREATE POLICY "No direct update categories" ON public.categories FOR UPDATE TO anon, authenticated USING (false);
CREATE POLICY "No direct delete categories" ON public.categories FOR DELETE TO anon, authenticated USING (false);

CREATE POLICY "No direct write subcategories" ON public.subcategories FOR INSERT TO anon, authenticated WITH CHECK (false);
CREATE POLICY "No direct update subcategories" ON public.subcategories FOR UPDATE TO anon, authenticated USING (false);
CREATE POLICY "No direct delete subcategories" ON public.subcategories FOR DELETE TO anon, authenticated USING (false);

CREATE POLICY "No direct write farms" ON public.farms FOR INSERT TO anon, authenticated WITH CHECK (false);
CREATE POLICY "No direct update farms" ON public.farms FOR UPDATE TO anon, authenticated USING (false);
CREATE POLICY "No direct delete farms" ON public.farms FOR DELETE TO anon, authenticated USING (false);

-- Demo content disabled: fresh remixes must start with an empty catalogue/blog/FAQ.
-- -- Seed initial data
-- INSERT INTO public.categories (name, sort_order) VALUES
--   ('Fleurs', 1), ('Résines', 2), ('Extraits', 3), ('Comestibles', 4);

-- INSERT INTO public.subcategories (category_id, name, sort_order)
-- SELECT c.id, s.name, s.sort_order FROM public.categories c
-- CROSS JOIN LATERAL (VALUES
--   ('Indoor', 1), ('Outdoor', 2), ('Greenhouse', 3)
-- ) AS s(name, sort_order) WHERE c.name = 'Fleurs';

-- INSERT INTO public.subcategories (category_id, name, sort_order)
-- SELECT c.id, s.name, s.sort_order FROM public.categories c
-- CROSS JOIN LATERAL (VALUES
--   ('Hash', 1), ('Dry Sift', 2), ('Charas', 3)
-- ) AS s(name, sort_order) WHERE c.name = 'Résines';

-- INSERT INTO public.subcategories (category_id, name, sort_order)
-- SELECT c.id, s.name, s.sort_order FROM public.categories c
-- CROSS JOIN LATERAL (VALUES
--   ('Rosin', 1), ('BHO', 2), ('Distillat', 3)
-- ) AS s(name, sort_order) WHERE c.name = 'Extraits';

-- INSERT INTO public.subcategories (category_id, name, sort_order)
-- SELECT c.id, s.name, s.sort_order FROM public.categories c
-- CROSS JOIN LATERAL (VALUES
--   ('Gummies', 1), ('Chocolats', 2), ('Boissons', 3)
-- ) AS s(name, sort_order) WHERE c.name = 'Comestibles';

-- INSERT INTO public.farms (name, sort_order) VALUES
--   ('Calitefarm', 1), ('GreenHouse Co.', 2), ('Pacific Farms', 3), ('Mountain Top', 4);

-- ===== 20260323224257_3a5c2dd5-d8f4-4f8d-9e5a-62fcf7da5907.sql =====

-- Products table with encrypted fields (name, description stored encrypted)
CREATE TABLE public.products (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  price NUMERIC(10,2) NOT NULL DEFAULT 0,
  image_url TEXT,
  category_id UUID REFERENCES public.categories(id) ON DELETE SET NULL,
  subcategory_id UUID REFERENCES public.subcategories(id) ON DELETE SET NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- RLS: block direct access, only via edge function
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Public read products" ON public.products FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "No direct write products" ON public.products FOR INSERT TO anon, authenticated WITH CHECK (false);
CREATE POLICY "No direct update products" ON public.products FOR UPDATE TO anon, authenticated USING (false);
CREATE POLICY "No direct delete products" ON public.products FOR DELETE TO anon, authenticated USING (false);

-- Storage bucket for product images
INSERT INTO storage.buckets (id, name, public) VALUES ('product-images', 'product-images', true);

-- Allow anyone to read product images
CREATE POLICY "Public read product images" ON storage.objects FOR SELECT TO anon, authenticated USING (bucket_id = 'product-images');

-- Allow service role (edge functions) to manage images - no direct client uploads
CREATE POLICY "No direct upload product images" ON storage.objects FOR INSERT TO anon, authenticated WITH CHECK (false);
CREATE POLICY "No direct delete product images" ON storage.objects FOR DELETE TO anon, authenticated USING (false);

-- ===== 20260323230133_2d86ac9c-48a4-4e8c-937f-4f15ab8f7a60.sql =====

-- Junction table: product <-> category (many-to-many)
CREATE TABLE public.product_categories (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  category_id UUID NOT NULL REFERENCES public.categories(id) ON DELETE CASCADE,
  UNIQUE(product_id, category_id)
);

ALTER TABLE public.product_categories ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Public read product_categories" ON public.product_categories FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "No direct write product_categories" ON public.product_categories FOR INSERT TO anon, authenticated WITH CHECK (false);
CREATE POLICY "No direct update product_categories" ON public.product_categories FOR UPDATE TO anon, authenticated USING (false);
CREATE POLICY "No direct delete product_categories" ON public.product_categories FOR DELETE TO anon, authenticated USING (false);

-- Junction table: product <-> subcategory (many-to-many)
CREATE TABLE public.product_subcategories (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  subcategory_id UUID NOT NULL REFERENCES public.subcategories(id) ON DELETE CASCADE,
  UNIQUE(product_id, subcategory_id)
);

ALTER TABLE public.product_subcategories ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Public read product_subcategories" ON public.product_subcategories FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "No direct write product_subcategories" ON public.product_subcategories FOR INSERT TO anon, authenticated WITH CHECK (false);
CREATE POLICY "No direct update product_subcategories" ON public.product_subcategories FOR UPDATE TO anon, authenticated USING (false);
CREATE POLICY "No direct delete product_subcategories" ON public.product_subcategories FOR DELETE TO anon, authenticated USING (false);

-- Migrate existing single FK data to junction tables
INSERT INTO public.product_categories (product_id, category_id)
SELECT id, category_id FROM public.products WHERE category_id IS NOT NULL
ON CONFLICT DO NOTHING;

INSERT INTO public.product_subcategories (product_id, subcategory_id)
SELECT id, subcategory_id FROM public.products WHERE subcategory_id IS NOT NULL
ON CONFLICT DO NOTHING;

-- ===== 20260323232512_2ec05ac8-aec0-40d2-8c2d-b073904dc746.sql =====
-- Réinitialisation ponctuelle du mot de passe d'un compte de la boutique d'origine.
-- Contenu retiré (empreinte de mot de passe) : sans effet sur une nouvelle installation.
SELECT 1;

-- ===== 20260324233541_c43597af-f4cc-4406-9af8-a2d330fffb08.sql =====

CREATE TABLE public.telegram_config (
  id int PRIMARY KEY CHECK (id = 1),
  bot_token_encrypted text,
  bot_username text,
  bot_name text,
  is_connected boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.telegram_config (id) VALUES (1);

ALTER TABLE public.telegram_config ENABLE ROW LEVEL SECURITY;

CREATE POLICY "No direct access to telegram_config"
ON public.telegram_config
FOR ALL
TO anon, authenticated
USING (false)
WITH CHECK (false);

-- ===== 20260328094143_015705c4-beb0-4d7b-b95c-2e6881e9e4bb.sql =====

CREATE TABLE public.telegram_welcome (
  id integer PRIMARY KEY CHECK (id = 1),
  image_url text,
  message_text text NOT NULL DEFAULT 'Bienvenue ! 👋',
  buttons jsonb NOT NULL DEFAULT '[]'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.telegram_welcome (id) VALUES (1);

ALTER TABLE public.telegram_welcome ENABLE ROW LEVEL SECURITY;

CREATE POLICY "No direct access to telegram_welcome"
  ON public.telegram_welcome
  FOR ALL
  TO anon, authenticated
  USING (false)
  WITH CHECK (false);

-- ===== 20260328100640_7413bc6d-c198-4e9f-8b1b-3fa5c35d3266.sql =====
INSERT INTO storage.buckets (id, name, public) VALUES ('telegram-images', 'telegram-images', true) ON CONFLICT (id) DO NOTHING;

CREATE POLICY "Public read telegram-images" ON storage.objects FOR SELECT TO anon, authenticated USING (bucket_id = 'telegram-images');

CREATE POLICY "Service role manage telegram-images" ON storage.objects FOR ALL TO service_role USING (bucket_id = 'telegram-images') WITH CHECK (bucket_id = 'telegram-images');

-- ===== 20260328111915_b5638643-fe38-45a2-9401-fd3c709849ae.sql =====

ALTER TABLE public.telegram_welcome 
ADD COLUMN captcha_enabled boolean NOT NULL DEFAULT false,
ADD COLUMN captcha_message text NOT NULL DEFAULT 'Veuillez entrer le code affiché dans l''image : {captcha}';

CREATE TABLE public.telegram_captcha (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id bigint NOT NULL,
  code text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '5 minutes')
);

CREATE INDEX idx_telegram_captcha_chat_id ON public.telegram_captcha (chat_id);

ALTER TABLE public.telegram_captcha ENABLE ROW LEVEL SECURITY;

CREATE POLICY "No direct access to telegram_captcha" ON public.telegram_captcha
FOR ALL TO anon, authenticated
USING (false) WITH CHECK (false);

-- ===== 20260328113257_cb23a965-b936-4490-bd18-2bfe8313ab62.sql =====
CREATE TABLE public.telegram_interactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id bigint NOT NULL,
  username text,
  first_name text,
  last_name text,
  language_code text,
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  message_count integer NOT NULL DEFAULT 1,
  UNIQUE(chat_id)
);

ALTER TABLE public.telegram_interactions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "No direct access to telegram_interactions" ON public.telegram_interactions
  FOR ALL TO anon, authenticated
  USING (false) WITH CHECK (false);

-- ===== 20260328113332_42aeb442-963b-4e48-9c01-a6e86c615dea.sql =====
CREATE OR REPLACE FUNCTION public.track_telegram_interaction(
  p_chat_id bigint,
  p_username text DEFAULT NULL,
  p_first_name text DEFAULT NULL,
  p_last_name text DEFAULT NULL,
  p_language_code text DEFAULT NULL
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO telegram_interactions (chat_id, username, first_name, last_name, language_code)
  VALUES (p_chat_id, p_username, p_first_name, p_last_name, p_language_code)
  ON CONFLICT (chat_id) DO UPDATE SET
    username = COALESCE(EXCLUDED.username, telegram_interactions.username),
    first_name = COALESCE(EXCLUDED.first_name, telegram_interactions.first_name),
    last_name = COALESCE(EXCLUDED.last_name, telegram_interactions.last_name),
    language_code = COALESCE(EXCLUDED.language_code, telegram_interactions.language_code),
    last_seen_at = now(),
    message_count = telegram_interactions.message_count + 1;
END;
$$;

-- ===== 20260328114059_3705464a-477a-4589-ae02-2980dcc819aa.sql =====
ALTER TABLE public.telegram_interactions
  ADD COLUMN is_banned boolean NOT NULL DEFAULT false,
  ADD COLUMN ban_reason text,
  ADD COLUMN ban_until timestamptz,
  ADD COLUMN banned_at timestamptz;

-- ===== 20260328114632_abe82210-4077-488b-9ff5-17fa1a5bdc58.sql =====
-- Drop all permissive-false policies and replace with nothing (RLS enabled + no policies = deny-all)
DROP POLICY IF EXISTS "No direct access to app_users" ON public.app_users;
DROP POLICY IF EXISTS "No direct access to session_tokens" ON public.session_tokens;
DROP POLICY IF EXISTS "No direct access to rate_limits" ON public.rate_limits;
DROP POLICY IF EXISTS "No direct access to telegram_config" ON public.telegram_config;
DROP POLICY IF EXISTS "No direct access to telegram_captcha" ON public.telegram_captcha;
DROP POLICY IF EXISTS "No direct access to telegram_interactions" ON public.telegram_interactions;
DROP POLICY IF EXISTS "No direct access to telegram_welcome" ON public.telegram_welcome;
DROP POLICY IF EXISTS "No direct access to rate_limits" ON public.rate_limits;

-- ===== 20260328114839_a71e6a48-dac2-40a0-86b9-9a1652ed5a05.sql =====
-- Add RESTRICTIVE deny-all policies on all sensitive tables
-- RESTRICTIVE policies use AND logic, so they can never be bypassed by permissive policies

CREATE POLICY "deny_all_app_users" ON public.app_users AS RESTRICTIVE
  FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

CREATE POLICY "deny_all_session_tokens" ON public.session_tokens AS RESTRICTIVE
  FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

CREATE POLICY "deny_all_rate_limits" ON public.rate_limits AS RESTRICTIVE
  FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

CREATE POLICY "deny_all_telegram_config" ON public.telegram_config AS RESTRICTIVE
  FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

CREATE POLICY "deny_all_telegram_captcha" ON public.telegram_captcha AS RESTRICTIVE
  FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

CREATE POLICY "deny_all_telegram_interactions" ON public.telegram_interactions AS RESTRICTIVE
  FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

CREATE POLICY "deny_all_telegram_welcome" ON public.telegram_welcome AS RESTRICTIVE
  FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

-- ===== 20260328115319_7c69f22e-cb27-4ea2-b99d-5331a2f510fa.sql =====
-- Drop existing permissive write-denial policies on public content tables
-- and replace with RESTRICTIVE versions

-- categories
DROP POLICY IF EXISTS "No direct write categories" ON public.categories;
DROP POLICY IF EXISTS "No direct update categories" ON public.categories;
DROP POLICY IF EXISTS "No direct delete categories" ON public.categories;
CREATE POLICY "deny_write_categories" ON public.categories AS RESTRICTIVE FOR INSERT TO anon, authenticated WITH CHECK (false);
CREATE POLICY "deny_update_categories" ON public.categories AS RESTRICTIVE FOR UPDATE TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY "deny_delete_categories" ON public.categories AS RESTRICTIVE FOR DELETE TO anon, authenticated USING (false);

-- subcategories
DROP POLICY IF EXISTS "No direct write subcategories" ON public.subcategories;
DROP POLICY IF EXISTS "No direct update subcategories" ON public.subcategories;
DROP POLICY IF EXISTS "No direct delete subcategories" ON public.subcategories;
CREATE POLICY "deny_write_subcategories" ON public.subcategories AS RESTRICTIVE FOR INSERT TO anon, authenticated WITH CHECK (false);
CREATE POLICY "deny_update_subcategories" ON public.subcategories AS RESTRICTIVE FOR UPDATE TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY "deny_delete_subcategories" ON public.subcategories AS RESTRICTIVE FOR DELETE TO anon, authenticated USING (false);

-- farms
DROP POLICY IF EXISTS "No direct write farms" ON public.farms;
DROP POLICY IF EXISTS "No direct update farms" ON public.farms;
DROP POLICY IF EXISTS "No direct delete farms" ON public.farms;
CREATE POLICY "deny_write_farms" ON public.farms AS RESTRICTIVE FOR INSERT TO anon, authenticated WITH CHECK (false);
CREATE POLICY "deny_update_farms" ON public.farms AS RESTRICTIVE FOR UPDATE TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY "deny_delete_farms" ON public.farms AS RESTRICTIVE FOR DELETE TO anon, authenticated USING (false);

-- products
DROP POLICY IF EXISTS "No direct write products" ON public.products;
DROP POLICY IF EXISTS "No direct update products" ON public.products;
DROP POLICY IF EXISTS "No direct delete products" ON public.products;
CREATE POLICY "deny_write_products" ON public.products AS RESTRICTIVE FOR INSERT TO anon, authenticated WITH CHECK (false);
CREATE POLICY "deny_update_products" ON public.products AS RESTRICTIVE FOR UPDATE TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY "deny_delete_products" ON public.products AS RESTRICTIVE FOR DELETE TO anon, authenticated USING (false);

-- product_categories
DROP POLICY IF EXISTS "No direct write product_categories" ON public.product_categories;
DROP POLICY IF EXISTS "No direct update product_categories" ON public.product_categories;
DROP POLICY IF EXISTS "No direct delete product_categories" ON public.product_categories;
CREATE POLICY "deny_write_product_categories" ON public.product_categories AS RESTRICTIVE FOR INSERT TO anon, authenticated WITH CHECK (false);
CREATE POLICY "deny_update_product_categories" ON public.product_categories AS RESTRICTIVE FOR UPDATE TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY "deny_delete_product_categories" ON public.product_categories AS RESTRICTIVE FOR DELETE TO anon, authenticated USING (false);

-- product_subcategories
DROP POLICY IF EXISTS "No direct write product_subcategories" ON public.product_subcategories;
DROP POLICY IF EXISTS "No direct update product_subcategories" ON public.product_subcategories;
DROP POLICY IF EXISTS "No direct delete product_subcategories" ON public.product_subcategories;
CREATE POLICY "deny_write_product_subcategories" ON public.product_subcategories AS RESTRICTIVE FOR INSERT TO anon, authenticated WITH CHECK (false);
CREATE POLICY "deny_update_product_subcategories" ON public.product_subcategories AS RESTRICTIVE FOR UPDATE TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY "deny_delete_product_subcategories" ON public.product_subcategories AS RESTRICTIVE FOR DELETE TO anon, authenticated USING (false);

-- ===== 20260328120524_fa575a39-2c30-4e7c-a571-5b5dfb817cff.sql =====

CREATE TABLE public.product_variants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  label text NOT NULL,
  price numeric NOT NULL DEFAULT 0,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

ALTER TABLE public.product_variants ENABLE ROW LEVEL SECURITY;

-- Public read
CREATE POLICY "Public read product_variants" ON public.product_variants
  AS PERMISSIVE FOR SELECT TO anon, authenticated USING (true);

-- Deny writes from client
CREATE POLICY "deny_write_product_variants" ON public.product_variants
  AS RESTRICTIVE FOR INSERT TO anon, authenticated WITH CHECK (false);

CREATE POLICY "deny_update_product_variants" ON public.product_variants
  AS RESTRICTIVE FOR UPDATE TO anon, authenticated USING (false) WITH CHECK (false);

CREATE POLICY "deny_delete_product_variants" ON public.product_variants
  AS RESTRICTIVE FOR DELETE TO anon, authenticated USING (false);

-- ===== 20260328123100_faffa610-c7d7-4d37-b3a6-c732dda8a6c3.sql =====
ALTER TABLE public.products ADD COLUMN video_url text DEFAULT NULL;

-- ===== 20260328130721_0030fd23-590e-4f43-80b2-f5a9ec1b1467.sql =====

CREATE TABLE public.product_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL,
  user_id uuid NOT NULL,
  rating integer NOT NULL CHECK (rating >= 1 AND rating <= 5),
  comment text NOT NULL DEFAULT '',
  is_anonymous boolean NOT NULL DEFAULT false,
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

ALTER TABLE public.product_reviews ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Public read product_reviews" ON public.product_reviews
  FOR SELECT TO anon, authenticated USING (true);

CREATE POLICY "deny_write_product_reviews" ON public.product_reviews
  FOR INSERT TO anon, authenticated WITH CHECK (false);

CREATE POLICY "deny_update_product_reviews" ON public.product_reviews
  FOR UPDATE TO anon, authenticated USING (false) WITH CHECK (false);

CREATE POLICY "deny_delete_product_reviews" ON public.product_reviews
  FOR DELETE TO anon, authenticated USING (false);

CREATE INDEX idx_product_reviews_product_id ON public.product_reviews (product_id);
CREATE INDEX idx_product_reviews_user_id ON public.product_reviews (user_id);

-- ===== 20260328133402_c56d2dda-e360-4dfb-a12c-9885d1148426.sql =====
CREATE TABLE public.faq_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  question text NOT NULL,
  answer text NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.faq_items ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Public read faq_items" ON public.faq_items
  FOR SELECT TO anon, authenticated USING (true);

CREATE POLICY "deny_write_faq_items" ON public.faq_items
  FOR INSERT TO anon, authenticated WITH CHECK (false);
CREATE POLICY "deny_update_faq_items" ON public.faq_items
  FOR UPDATE TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY "deny_delete_faq_items" ON public.faq_items
  FOR DELETE TO anon, authenticated USING (false);

-- Demo content disabled: fresh remixes must start with an empty catalogue/blog/FAQ.
-- INSERT INTO public.faq_items (question, answer, sort_order) VALUES
--   ('Comment passer commande ?', 'Contactez-nous directement via la section Contact pour passer votre commande. Notre équipe vous répondra dans les plus brefs délais.', 0),
--   ('Quels sont les délais de livraison ?', 'Les délais varient selon votre localisation. En général, comptez entre 2 et 5 jours ouvrés.', 1),
--   ('Quels modes de paiement acceptez-vous ?', 'Nous acceptons plusieurs modes de paiement. Contactez-nous pour plus de détails.', 2),
--   ('Proposez-vous des échantillons ?', 'Oui, sous certaines conditions. N''hésitez pas à nous contacter pour en savoir plus.', 3);

-- ===== 20260328140456_ded936a2-2d8a-4835-a39a-71bb0b2dbe6d.sql =====

CREATE TABLE public.site_settings (
  id integer NOT NULL DEFAULT 1 PRIMARY KEY,
  site_title text NOT NULL DEFAULT 'PLUGS MARKET',
  site_slogan text NOT NULL DEFAULT 'DEMO TESTING APP',
  banner_url text DEFAULT NULL,
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT single_row CHECK (id = 1)
);

ALTER TABLE public.site_settings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Public read site_settings" ON public.site_settings FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "deny_write_site_settings" ON public.site_settings FOR INSERT TO anon, authenticated WITH CHECK (false) ;
CREATE POLICY "deny_update_site_settings" ON public.site_settings FOR UPDATE TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY "deny_delete_site_settings" ON public.site_settings FOR DELETE TO anon, authenticated USING (false);

INSERT INTO public.site_settings (id) VALUES (1);

-- ===== 20260328144355_08d084fc-bb3a-4efe-bc6c-7e4956525856.sql =====

-- Fix faq_items: drop permissive deny policies and recreate as restrictive
DROP POLICY IF EXISTS "deny_delete_faq_items" ON faq_items;
DROP POLICY IF EXISTS "deny_update_faq_items" ON faq_items;
DROP POLICY IF EXISTS "deny_write_faq_items" ON faq_items;

CREATE POLICY "deny_delete_faq_items" ON faq_items AS RESTRICTIVE FOR DELETE TO anon, authenticated USING (false);
CREATE POLICY "deny_update_faq_items" ON faq_items AS RESTRICTIVE FOR UPDATE TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY "deny_write_faq_items" ON faq_items AS RESTRICTIVE FOR INSERT TO anon, authenticated WITH CHECK (false);

-- Fix site_settings: same issue
DROP POLICY IF EXISTS "deny_delete_site_settings" ON site_settings;
DROP POLICY IF EXISTS "deny_update_site_settings" ON site_settings;
DROP POLICY IF EXISTS "deny_write_site_settings" ON site_settings;

CREATE POLICY "deny_delete_site_settings" ON site_settings AS RESTRICTIVE FOR DELETE TO anon, authenticated USING (false);
CREATE POLICY "deny_update_site_settings" ON site_settings AS RESTRICTIVE FOR UPDATE TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY "deny_write_site_settings" ON site_settings AS RESTRICTIVE FOR INSERT TO anon, authenticated WITH CHECK (false);

-- Fix product_reviews: same issue
DROP POLICY IF EXISTS "deny_delete_product_reviews" ON product_reviews;
DROP POLICY IF EXISTS "deny_update_product_reviews" ON product_reviews;
DROP POLICY IF EXISTS "deny_write_product_reviews" ON product_reviews;

CREATE POLICY "deny_delete_product_reviews" ON product_reviews AS RESTRICTIVE FOR DELETE TO anon, authenticated USING (false);
CREATE POLICY "deny_update_product_reviews" ON product_reviews AS RESTRICTIVE FOR UPDATE TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY "deny_write_product_reviews" ON product_reviews AS RESTRICTIVE FOR INSERT TO anon, authenticated WITH CHECK (false);

-- ===== 20260328150053_4624ab58-1d9e-4e40-a3b2-dda99770cab7.sql =====

DROP POLICY IF EXISTS "Public read product_reviews" ON product_reviews;

-- ===== 20260328150505_87a37c42-22ef-462a-8e8e-b9b66519373d.sql =====
CREATE POLICY "deny_select_product_reviews" ON product_reviews AS RESTRICTIVE FOR SELECT TO anon, authenticated USING (false);

-- ===== 20260328150754_e367ebf8-ccea-495e-9814-1bc4684cbd1f.sql =====

-- Create storage bucket for site banners
INSERT INTO storage.buckets (id, name, public) VALUES ('site-banners', 'site-banners', true);

-- Allow public read on site-banners
CREATE POLICY "Public read site-banners" ON storage.objects FOR SELECT TO anon, authenticated USING (bucket_id = 'site-banners');

-- Deny direct writes from client (uploads go through edge function with service_role)
CREATE POLICY "deny_insert_site_banners" ON storage.objects AS RESTRICTIVE FOR INSERT TO anon, authenticated WITH CHECK (bucket_id != 'site-banners');
CREATE POLICY "deny_update_site_banners" ON storage.objects AS RESTRICTIVE FOR UPDATE TO anon, authenticated USING (bucket_id != 'site-banners') WITH CHECK (bucket_id != 'site-banners');
CREATE POLICY "deny_delete_site_banners" ON storage.objects AS RESTRICTIVE FOR DELETE TO anon, authenticated USING (bucket_id != 'site-banners');

-- ===== 20260328171059_c39935a8-5455-45dd-8019-5e57eac3952d.sql =====
ALTER TABLE public.telegram_captcha ADD COLUMN IF NOT EXISTS message_id bigint;

-- ===== 20260328191422_1310efdb-6d91-42aa-ae1e-4e850ad4aeb4.sql =====

CREATE TABLE wallets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  btc_address text NOT NULL,
  encrypted_private_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(user_id)
);

ALTER TABLE wallets ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_wallets" ON wallets AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

-- ===== 20260328193136_913771cc-5e47-49b5-bff0-52484c737ce4.sql =====
ALTER TABLE public.app_users ADD COLUMN balance_eur numeric NOT NULL DEFAULT 0;

-- ===== 20260328194731_f93f974e-b74f-4847-bd38-a71e9b3a7340.sql =====
ALTER TABLE public.wallets ADD COLUMN ltc_address text DEFAULT NULL;
ALTER TABLE public.wallets ADD COLUMN encrypted_private_key_ltc text DEFAULT NULL;

-- ===== 20260328202820_e7975582-d4d6-44a2-844a-3540cfb21578.sql =====
ALTER TABLE public.wallets ADD COLUMN encrypted_seed text;

-- ===== 20260328210649_1415f5c9-50b1-496f-b18a-f3a089d6d808.sql =====
DELETE FROM public.wallets;

-- ===== 20260328212845_d0b7dcec-c952-4343-8e7f-355c35dc543d.sql =====

CREATE TABLE public.cart_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  product_id uuid NOT NULL,
  variant_id uuid,
  variant_label text,
  quantity integer NOT NULL DEFAULT 1,
  price numeric NOT NULL DEFAULT 0,
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

ALTER TABLE public.cart_items ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_cart_items" ON public.cart_items AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

CREATE INDEX idx_cart_items_user_id ON public.cart_items(user_id);

-- ===== 20260328213311_dbe199bc-7596-40ab-90b8-f0ad00004fb3.sql =====
DROP TABLE IF EXISTS public.wallets;

-- ===== 20260328214043_83dbd173-d15b-4447-b47e-6853bfe4c3bd.sql =====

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

-- ===== 20260328221937_f45f7712-2339-4b96-ba23-92f4f93384e4.sql =====
CREATE TABLE public.orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  total numeric NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'completed',
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_orders" ON public.orders AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

CREATE INDEX idx_orders_user_id ON public.orders (user_id);
CREATE INDEX idx_orders_created_at ON public.orders (created_at DESC);

CREATE TABLE public.order_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  product_id uuid NOT NULL,
  product_name text NOT NULL,
  variant_label text,
  quantity integer NOT NULL DEFAULT 1,
  price numeric NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_order_items" ON public.order_items AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

CREATE INDEX idx_order_items_order_id ON public.order_items (order_id);

-- ===== 20260328224327_fec97757-d5d9-40f3-8dde-242a5a8fcddf.sql =====

-- Support tickets table (one per order)
CREATE TABLE public.support_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL UNIQUE,
  user_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'open',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_support_tickets_user_id ON public.support_tickets(user_id);
CREATE INDEX idx_support_tickets_order_id ON public.support_tickets(order_id);

ALTER TABLE public.support_tickets ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny_all_support_tickets" ON public.support_tickets AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

-- Ticket messages table (encrypted content)
CREATE TABLE public.ticket_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL REFERENCES public.support_tickets(id) ON DELETE CASCADE,
  sender_id uuid NOT NULL,
  sender_type text NOT NULL DEFAULT 'user',
  encrypted_content text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_ticket_messages_ticket_id ON public.ticket_messages(ticket_id);

ALTER TABLE public.ticket_messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny_all_ticket_messages" ON public.ticket_messages AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

-- ===== 20260328230938_5c8fd20a-e5ef-422a-aa02-3a2f27e0f498.sql =====
ALTER PUBLICATION supabase_realtime ADD TABLE public.app_users;

-- ===== 20260328231343_40b9e374-fc3e-487a-be90-f0576a7a8ffa.sql =====
ALTER TABLE public.products ADD COLUMN product_type text NOT NULL DEFAULT 'MEET-UP';

-- ===== 20260328234911_45b17f9c-3357-4867-b3fa-7db962b78a07.sql =====
INSERT INTO storage.buckets (id, name, public)
VALUES ('ticket-attachments', 'ticket-attachments', true)
ON CONFLICT (id) DO NOTHING;

CREATE POLICY "Public read ticket-attachments"
ON storage.objects FOR SELECT
TO anon, authenticated
USING (bucket_id = 'ticket-attachments');

-- ===== 20260329001559_798e0758-4d65-4bf4-8b41-7c1b500d97a3.sql =====

CREATE TABLE IF NOT EXISTS public.bitcoin_wallet (
  id integer PRIMARY KEY DEFAULT 1,
  seed_encrypted text,
  private_key_encrypted text,
  public_key text,
  address text,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

ALTER TABLE public.bitcoin_wallet ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_bitcoin_wallet"
ON public.bitcoin_wallet
AS RESTRICTIVE
FOR ALL
TO anon, authenticated
USING (false)
WITH CHECK (false);

-- ===== 20260329004008_39bfc8c7-e912-4545-ac51-911fdeb9b6b8.sql =====

CREATE TABLE public.invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  amount_eur numeric NOT NULL,
  btc_amount text NOT NULL DEFAULT '0',
  btc_address text NOT NULL,
  derivation_index integer NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  txid text,
  confirmations integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  confirmed_at timestamptz,
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '1 hour')
);

ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_invoices" ON public.invoices AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

-- Track next derivation index on bitcoin_wallet
ALTER TABLE public.bitcoin_wallet ADD COLUMN IF NOT EXISTS next_derivation_index integer NOT NULL DEFAULT 1;

-- Enable realtime for invoices
ALTER PUBLICATION supabase_realtime ADD TABLE public.invoices;

-- ===== 20260329200127_fa9f865a-b35e-4461-a839-1ae236d58dff.sql =====

-- Remove sensitive tables from Realtime publication
ALTER PUBLICATION supabase_realtime DROP TABLE public.app_users;
ALTER PUBLICATION supabase_realtime DROP TABLE public.invoices;

-- Make ticket-attachments bucket private
UPDATE storage.buckets SET public = false WHERE id = 'ticket-attachments';

-- Drop the permissive public read policy on ticket-attachments
DROP POLICY IF EXISTS "Public read ticket-attachments" ON storage.objects;

-- ===== 20260329200528_23d48789-ec52-4e42-8722-f766ac8844b5.sql =====

-- Add RLS policy for ticket-attachments: only ticket owner can read
CREATE POLICY "Ticket owner can read attachments"
ON storage.objects FOR SELECT
TO authenticated
USING (
  bucket_id = 'ticket-attachments'
  AND (storage.foldername(name))[1] IN (
    SELECT t.id::text FROM public.support_tickets t
    WHERE t.user_id = auth.uid()
  )
);

-- ===== 20260329200537_4fa68198-5696-4c9c-b0ef-08dddf9e6b23.sql =====

-- Remove the policy since this project uses custom auth, not Supabase Auth.
-- auth.uid() is always null. Access is handled via edge functions with service role key.
DROP POLICY IF EXISTS "Ticket owner can read attachments" ON storage.objects;

-- ===== 20260329203332_fdbb43da-8b7c-4f7f-87a1-5b65ec4b0a83.sql =====
ALTER TABLE public.app_users ADD COLUMN is_verified boolean NOT NULL DEFAULT false;

-- ===== 20260329221313_1fa03717-c51c-4463-80de-27e9a16a1279.sql =====

CREATE TABLE public.shipping_methods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  price numeric NOT NULL DEFAULT 0,
  delivery_time text NOT NULL DEFAULT '',
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.shipping_methods ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Public read shipping_methods" ON public.shipping_methods
  FOR SELECT TO anon, authenticated USING (true);

CREATE POLICY "deny_write_shipping_methods" ON public.shipping_methods
  FOR INSERT TO anon, authenticated WITH CHECK (false);

CREATE POLICY "deny_update_shipping_methods" ON public.shipping_methods
  FOR UPDATE TO anon, authenticated USING (false) WITH CHECK (false);

CREATE POLICY "deny_delete_shipping_methods" ON public.shipping_methods
  FOR DELETE TO anon, authenticated USING (false);

-- ===== 20260329223438_08555ad9-15f3-4f14-9c62-1e8cad19409b.sql =====
CREATE POLICY "deny_select_ticket_attachments"
ON storage.objects FOR SELECT
TO anon, authenticated
USING (bucket_id = 'ticket-attachments' AND false);

CREATE POLICY "deny_insert_ticket_attachments"
ON storage.objects FOR INSERT
TO anon, authenticated
WITH CHECK (bucket_id = 'ticket-attachments' AND false);

CREATE POLICY "deny_update_ticket_attachments"
ON storage.objects FOR UPDATE
TO anon, authenticated
USING (bucket_id = 'ticket-attachments' AND false)
WITH CHECK (bucket_id = 'ticket-attachments' AND false);

CREATE POLICY "deny_delete_ticket_attachments"
ON storage.objects FOR DELETE
TO anon, authenticated
USING (bucket_id = 'ticket-attachments' AND false);

-- ===== 20260330124607_01ed260c-8c02-4e18-850d-c46bba5b60c1.sql =====
ALTER TABLE public.orders
ADD COLUMN shipping_name text,
ADD COLUMN shipping_address text,
ADD COLUMN shipping_city text,
ADD COLUMN shipping_postal_code text,
ADD COLUMN shipping_country text DEFAULT 'France';

-- ===== 20260330125831_950c922e-0c0f-4281-9402-3ae8ec85ba70.sql =====
ALTER TABLE public.shipping_methods ADD COLUMN form_fields jsonb NOT NULL DEFAULT '[]'::jsonb;

-- ===== 20260330130040_cc606fa3-fd1e-4209-89a9-b247bc8c3976.sql =====
ALTER TABLE public.orders ADD COLUMN shipping_info jsonb DEFAULT NULL;

-- ===== 20260330130231_3417a6fa-85b1-4eda-bc25-3b928a66846e.sql =====

-- Table to store encrypted shipping form field values per order
CREATE TABLE public.order_shipping_fields (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  field_label text NOT NULL,
  encrypted_value text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.order_shipping_fields ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_order_shipping_fields" ON public.order_shipping_fields
  AS RESTRICTIVE FOR ALL TO anon, authenticated
  USING (false) WITH CHECK (false);

-- Remove the JSON column since we use the new table
ALTER TABLE public.orders DROP COLUMN IF EXISTS shipping_info;
ALTER TABLE public.orders DROP COLUMN IF EXISTS shipping_name;
ALTER TABLE public.orders DROP COLUMN IF EXISTS shipping_address;
ALTER TABLE public.orders DROP COLUMN IF EXISTS shipping_city;
ALTER TABLE public.orders DROP COLUMN IF EXISTS shipping_postal_code;
ALTER TABLE public.orders DROP COLUMN IF EXISTS shipping_country;

-- ===== 20260330140848_a3235fab-bd9b-41b4-b4b6-4bb6af06fedc.sql =====
DELETE FROM product_variants WHERE product_id IN (SELECT id FROM products WHERE product_type IN ('DIGITAL KEYS', 'ABONNEMENTS'));
DELETE FROM product_categories WHERE product_id IN (SELECT id FROM products WHERE product_type IN ('DIGITAL KEYS', 'ABONNEMENTS'));
DELETE FROM product_subcategories WHERE product_id IN (SELECT id FROM products WHERE product_type IN ('DIGITAL KEYS', 'ABONNEMENTS'));
DELETE FROM products WHERE product_type IN ('DIGITAL KEYS', 'ABONNEMENTS');

-- ===== 20260330144316_5ccb988b-a45a-48a3-a924-6715bb3342b0.sql =====

CREATE TABLE public.telegram_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id bigint NOT NULL UNIQUE,
  chat_type text NOT NULL DEFAULT 'group',
  title text,
  username text,
  member_count integer,
  bot_status text NOT NULL DEFAULT 'member',
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  left_at timestamptz
);

ALTER TABLE public.telegram_groups ENABLE ROW LEVEL SECURITY;

CREATE POLICY "No public access to telegram_groups"
  ON public.telegram_groups
  FOR ALL
  TO anon, authenticated
  USING (false);

-- ===== 20260330171436_c3aba337-a2f9-4d2b-be54-4235047d150e.sql =====

CREATE TABLE public.coupons (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  code text NOT NULL UNIQUE,
  discount_type text NOT NULL DEFAULT 'percent' CHECK (discount_type IN ('percent', 'fixed')),
  discount_value numeric NOT NULL DEFAULT 0,
  usage_limit text NOT NULL DEFAULT 'unlimited' CHECK (usage_limit IN ('single', 'unlimited')),
  scope text NOT NULL DEFAULT 'cart' CHECK (scope IN ('cart', 'products')),
  product_ids uuid[] DEFAULT '{}',
  is_active boolean NOT NULL DEFAULT true,
  uses_count integer NOT NULL DEFAULT 0,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

ALTER TABLE public.coupons ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_coupons" ON public.coupons
  AS RESTRICTIVE FOR ALL TO anon, authenticated
  USING (false) WITH CHECK (false);

CREATE TABLE public.coupon_uses (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  coupon_id uuid NOT NULL REFERENCES public.coupons(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  order_id uuid REFERENCES public.orders(id) ON DELETE SET NULL,
  used_at timestamp with time zone NOT NULL DEFAULT now(),
  UNIQUE (coupon_id, user_id)
);

ALTER TABLE public.coupon_uses ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_coupon_uses" ON public.coupon_uses
  AS RESTRICTIVE FOR ALL TO anon, authenticated
  USING (false) WITH CHECK (false);

-- ===== 20260330173608_96093204-b779-4b16-a721-4420be5b8c79.sql =====
-- Plugins registry
CREATE TABLE public.plugins (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  version text NOT NULL DEFAULT '1.0.0',
  is_active boolean NOT NULL DEFAULT false,
  plugin_type text NOT NULL DEFAULT 'webhook', -- 'webhook', 'widget', 'api'
  config jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.plugins ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny_all_plugins" ON public.plugins AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

-- Webhook subscriptions
CREATE TABLE public.plugin_webhooks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  plugin_id uuid NOT NULL REFERENCES public.plugins(id) ON DELETE CASCADE,
  event_name text NOT NULL, -- 'order.created', 'user.registered', 'cart.checkout', etc.
  url text NOT NULL,
  secret text, -- shared secret for HMAC signature
  is_active boolean NOT NULL DEFAULT true,
  last_triggered_at timestamptz,
  last_status integer, -- HTTP status code
  failure_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.plugin_webhooks ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny_all_plugin_webhooks" ON public.plugin_webhooks AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

-- API keys for developer access
CREATE TABLE public.plugin_api_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  plugin_id uuid NOT NULL REFERENCES public.plugins(id) ON DELETE CASCADE,
  key_hash text NOT NULL,
  key_prefix text NOT NULL, -- first 8 chars for display
  label text NOT NULL DEFAULT 'Default',
  permissions jsonb NOT NULL DEFAULT '["read:products","read:orders"]',
  is_active boolean NOT NULL DEFAULT true,
  last_used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.plugin_api_keys ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny_all_plugin_api_keys" ON public.plugin_api_keys AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

-- Webhook event log
CREATE TABLE public.plugin_webhook_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  webhook_id uuid NOT NULL REFERENCES public.plugin_webhooks(id) ON DELETE CASCADE,
  event_name text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}',
  response_status integer,
  response_body text,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.plugin_webhook_logs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny_all_plugin_webhook_logs" ON public.plugin_webhook_logs AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

-- ===== 20260412194138_539ccd9d-2aba-45ad-a988-0cce267ea796.sql =====

-- Create social_links table
CREATE TABLE IF NOT EXISTS public.social_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL DEFAULT '',
  url text NOT NULL DEFAULT '',
  description text NOT NULL DEFAULT '',
  icon_url text NOT NULL DEFAULT '',
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.social_links ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Public read social_links" ON public.social_links FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "deny_write_social_links" ON public.social_links AS RESTRICTIVE FOR INSERT TO anon, authenticated WITH CHECK (false);
CREATE POLICY "deny_update_social_links" ON public.social_links AS RESTRICTIVE FOR UPDATE TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY "deny_delete_social_links" ON public.social_links AS RESTRICTIVE FOR DELETE TO anon, authenticated USING (false);

-- Create category_shipping_methods table
CREATE TABLE IF NOT EXISTS public.category_shipping_methods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category_id uuid NOT NULL REFERENCES public.categories(id) ON DELETE CASCADE,
  shipping_method_id uuid NOT NULL REFERENCES public.shipping_methods(id) ON DELETE CASCADE,
  UNIQUE(category_id, shipping_method_id)
);

ALTER TABLE public.category_shipping_methods ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Public read category_shipping_methods" ON public.category_shipping_methods FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "deny_write_csm" ON public.category_shipping_methods AS RESTRICTIVE FOR INSERT TO anon, authenticated WITH CHECK (false);
CREATE POLICY "deny_update_csm" ON public.category_shipping_methods AS RESTRICTIVE FOR UPDATE TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY "deny_delete_csm" ON public.category_shipping_methods AS RESTRICTIVE FOR DELETE TO anon, authenticated USING (false);

-- ===== 20260412194847_4687529f-10e0-459b-a608-e289bec0dbf2.sql =====
-- Add video_urls array column to products
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS video_urls text[] NOT NULL DEFAULT '{}';

-- Add is_active column to social_links
ALTER TABLE public.social_links ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;

-- ===== 20260412204945_0c3b47ba-dc21-41a4-81f4-0bd66472b9e6.sql =====
CREATE TABLE public.social_icon_presets (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  label TEXT NOT NULL DEFAULT '',
  icon_url TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.social_icon_presets ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can view icon presets"
ON public.social_icon_presets
FOR SELECT
USING (true);

-- ===== 20260412211913_c6a2b797-0b63-4bf4-843b-e464c842ef2f.sql =====
ALTER TABLE public.site_settings ADD COLUMN IF NOT EXISTS pwa_icon_url text;

-- ===== 20260412225802_9d1e129a-99c3-4246-924c-6467813b7a2c.sql =====

-- Table for encrypted group chat messages
CREATE TABLE public.group_messages (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL,
  encrypted_username TEXT NOT NULL,
  encrypted_content TEXT NOT NULL,
  message_type TEXT NOT NULL DEFAULT 'text',
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

ALTER TABLE public.group_messages ENABLE ROW LEVEL SECURITY;

-- Allow anon/authenticated to read messages (needed for realtime)
CREATE POLICY "Anyone can read group messages"
  ON public.group_messages FOR SELECT
  USING (true);

-- Only service_role inserts (via edge function)
CREATE POLICY "Service role can insert messages"
  ON public.group_messages FOR INSERT
  WITH CHECK (false);

CREATE POLICY "Service role can delete messages"
  ON public.group_messages FOR DELETE
  USING (false);

CREATE INDEX idx_group_messages_created ON public.group_messages (created_at DESC);

-- Enable realtime
ALTER PUBLICATION supabase_realtime ADD TABLE public.group_messages;

-- Table for chat bans
CREATE TABLE public.chat_bans (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL,
  username TEXT NOT NULL,
  reason TEXT DEFAULT '',
  banned_by UUID NOT NULL,
  banned_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  expires_at TIMESTAMP WITH TIME ZONE,
  is_active BOOLEAN NOT NULL DEFAULT true
);

ALTER TABLE public.chat_bans ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Only service role manages bans"
  ON public.chat_bans FOR ALL
  USING (false);

CREATE INDEX idx_chat_bans_user ON public.chat_bans (user_id, is_active);

-- Add chat_enabled column to site_settings
ALTER TABLE public.site_settings ADD COLUMN IF NOT EXISTS chat_enabled BOOLEAN NOT NULL DEFAULT true;

-- Storage bucket for chat images
INSERT INTO storage.buckets (id, name, public) VALUES ('chat-images', 'chat-images', true)
ON CONFLICT (id) DO NOTHING;

CREATE POLICY "Chat images are publicly accessible"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'chat-images');

CREATE POLICY "Service role uploads chat images"
  ON storage.objects FOR INSERT
  WITH CHECK (bucket_id = 'chat-images');

-- ===== 20260413172435_5fd740bd-76fc-4e4e-b8ba-fca5ea44b90a.sql =====

-- Drop old permissive policies
DROP POLICY IF EXISTS "Anyone can read group messages" ON public.group_messages;
DROP POLICY IF EXISTS "Service role can delete messages" ON public.group_messages;
DROP POLICY IF EXISTS "Service role can insert messages" ON public.group_messages;

-- Authenticated users can read messages (required for Realtime subscriptions)
CREATE POLICY "Authenticated users can read group messages"
ON public.group_messages
FOR SELECT
TO authenticated
USING (true);

-- Block anon from reading
CREATE POLICY "deny_anon_select_group_messages"
ON public.group_messages
FOR SELECT
TO anon
USING (false);

-- Block public INSERT (only service_role via edge functions)
CREATE POLICY "deny_insert_group_messages"
ON public.group_messages
FOR INSERT
TO authenticated, anon
WITH CHECK (false);

-- Block public DELETE (only service_role via edge functions)
CREATE POLICY "deny_delete_group_messages"
ON public.group_messages
FOR DELETE
TO authenticated, anon
USING (false);

-- Block public UPDATE
CREATE POLICY "deny_update_group_messages"
ON public.group_messages
FOR UPDATE
TO authenticated, anon
USING (false)
WITH CHECK (false);

-- ===== 20260413180324_d658cac0-bcf7-4f58-b6ad-7fbc89b6ea93.sql =====

ALTER TABLE public.group_messages
ADD COLUMN reply_to_id uuid DEFAULT NULL,
ADD COLUMN reply_to_username text DEFAULT NULL,
ADD COLUMN reply_to_content text DEFAULT NULL;

-- ===== 20260416200603_d79c16cd-3714-4577-ade6-3511b768d582.sql =====
CREATE TABLE public.telegram_admin_notifications (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  event_key text NOT NULL UNIQUE,
  label text NOT NULL,
  description text NOT NULL DEFAULT '',
  message_template text NOT NULL DEFAULT '',
  is_enabled boolean NOT NULL DEFAULT true,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

ALTER TABLE public.telegram_admin_notifications ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_telegram_admin_notifications"
ON public.telegram_admin_notifications
AS RESTRICTIVE
FOR ALL
TO anon, authenticated
USING (false)
WITH CHECK (false);

CREATE TRIGGER update_telegram_admin_notifications_updated_at
BEFORE UPDATE ON public.telegram_admin_notifications
FOR EACH ROW
EXECUTE FUNCTION public.update_updated_at_column();

INSERT INTO public.telegram_admin_notifications (event_key, label, description, message_template, is_enabled)
VALUES (
  'ticket_user_reply',
  'Réponse utilisateur sur ticket',
  'Notifie l''admin Telegram lorsqu''un utilisateur envoie une réponse dans un ticket support.',
  E'🎫 <b>Nouvelle réponse ticket</b>\n\n👤 Utilisateur : <b>{username}</b>\n🆔 Ticket : <code>{ticket_id}</code>\n📦 Commande : <code>{order_id}</code>\n\n💬 {message_preview}',
  true
);

-- ===== 20260418172925_5568afb6-a7b3-4710-8118-7ea8417d6610.sql =====

-- Table: archive on/off par chat
CREATE TABLE public.telegram_chat_archives (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id bigint NOT NULL UNIQUE,
  is_enabled boolean NOT NULL DEFAULT true,
  enabled_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.telegram_chat_archives ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_telegram_chat_archives" ON public.telegram_chat_archives
  AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

-- Table: messages archivés (contenu chiffré)
CREATE TABLE public.telegram_archived_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id bigint NOT NULL,
  telegram_message_id bigint NOT NULL,
  message_type text NOT NULL DEFAULT 'text', -- text|photo|video|document|audio|voice|sticker
  encrypted_payload text NOT NULL, -- AES-256-GCM JSON: { text?, caption?, sender_name?, file_name?, mime_type? }
  encrypted_media_path text, -- chemin chiffré dans le bucket telegram-archives
  original_date timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(chat_id, telegram_message_id)
);

CREATE INDEX idx_telegram_archived_messages_chat ON public.telegram_archived_messages(chat_id, original_date);

ALTER TABLE public.telegram_archived_messages ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_telegram_archived_messages" ON public.telegram_archived_messages
  AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

-- Bucket privé pour médias chiffrés
INSERT INTO storage.buckets (id, name, public) VALUES ('telegram-archives', 'telegram-archives', false)
  ON CONFLICT (id) DO NOTHING;

-- Pas de policy publique => seul le service_role accède
CREATE POLICY "deny_anon_telegram_archives_select" ON storage.objects
  AS RESTRICTIVE FOR SELECT TO anon, authenticated USING (bucket_id <> 'telegram-archives');
CREATE POLICY "deny_anon_telegram_archives_insert" ON storage.objects
  AS RESTRICTIVE FOR INSERT TO anon, authenticated WITH CHECK (bucket_id <> 'telegram-archives');
CREATE POLICY "deny_anon_telegram_archives_update" ON storage.objects
  AS RESTRICTIVE FOR UPDATE TO anon, authenticated USING (bucket_id <> 'telegram-archives');
CREATE POLICY "deny_anon_telegram_archives_delete" ON storage.objects
  AS RESTRICTIVE FOR DELETE TO anon, authenticated USING (bucket_id <> 'telegram-archives');

-- ===== 20260418180253_0afa124e-1220-49f1-b7b5-176f5654e94c.sql =====
-- Add subscription gate columns to telegram_welcome
ALTER TABLE public.telegram_welcome
  ADD COLUMN IF NOT EXISTS subscription_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS subscription_chat_id bigint,
  ADD COLUMN IF NOT EXISTS subscription_chat_title text,
  ADD COLUMN IF NOT EXISTS subscription_invite_text text NOT NULL DEFAULT 'Pour continuer, merci de rejoindre notre canal officiel puis de cliquer sur "Vérifier l''abonnement".',
  ADD COLUMN IF NOT EXISTS subscription_join_button text NOT NULL DEFAULT '📢 Rejoindre',
  ADD COLUMN IF NOT EXISTS subscription_verify_button text NOT NULL DEFAULT '✅ Vérifier l''abonnement',
  ADD COLUMN IF NOT EXISTS subscription_failed_message text NOT NULL DEFAULT '❌ Vous n''avez pas encore rejoint le canal. Merci de cliquer sur "Rejoindre" puis de réessayer.';

-- Track validated users (so we don't ask again as long as they're still members)
CREATE TABLE IF NOT EXISTS public.telegram_subscription_validations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id bigint NOT NULL,
  target_chat_id bigint NOT NULL,
  validated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(chat_id, target_chat_id)
);

CREATE INDEX IF NOT EXISTS idx_telegram_sub_val_chat ON public.telegram_subscription_validations(chat_id);

ALTER TABLE public.telegram_subscription_validations ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_telegram_subscription_validations"
  ON public.telegram_subscription_validations
  AS RESTRICTIVE FOR ALL TO anon, authenticated
  USING (false) WITH CHECK (false);

-- ===== 20260420185051_b4e0e26c-5bb9-4c8c-99be-b8c8650b669f.sql =====

CREATE TABLE public.changelogs (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  version text NOT NULL DEFAULT '',
  title text NOT NULL,
  content text NOT NULL DEFAULT '',
  published_at timestamp with time zone NOT NULL DEFAULT now(),
  is_published boolean NOT NULL DEFAULT false,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

ALTER TABLE public.changelogs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_changelogs" ON public.changelogs
  AS RESTRICTIVE FOR ALL TO anon, authenticated
  USING (false) WITH CHECK (false);

CREATE INDEX idx_changelogs_published_at ON public.changelogs (published_at DESC);

-- ===== 20260420185426_717f2446-e335-4ad7-bd23-9c797b7e10e8.sql =====
DROP TABLE IF EXISTS public.changelogs;

-- ===== 20260421210531_81d030a0-753a-4cb4-8a43-8f02a69d0b7c.sql =====
ALTER TABLE public.site_settings ADD COLUMN default_view_mode text NOT NULL DEFAULT 'list';

-- ===== 20260421214321_7ba613c3-866c-4cff-afe6-e988e424026e.sql =====

-- Table for user-facing Telegram notification templates
CREATE TABLE public.telegram_user_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_key text NOT NULL UNIQUE,
  label text NOT NULL,
  description text NOT NULL DEFAULT '',
  message_template text NOT NULL DEFAULT '',
  is_enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.telegram_user_notifications ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_telegram_user_notifications"
  ON public.telegram_user_notifications
  AS RESTRICTIVE
  FOR ALL
  TO anon, authenticated
  USING (false)
  WITH CHECK (false);

-- Seed the 3 notification events
INSERT INTO public.telegram_user_notifications (event_key, label, description, message_template) VALUES
  ('order_status_changed', 'Changement de statut de commande', 'Envoyé quand le statut d''une commande change (ex: payée, livrée, annulée)', '📦 <b>Commande mise à jour</b>

Votre commande <code>{order_id_short}</code> est passée au statut : <b>{new_status}</b>'),
  ('ticket_admin_reply', 'Réponse admin sur un ticket', 'Envoyé quand un administrateur répond à un ticket de support', '🎫 <b>Nouvelle réponse sur votre ticket</b>

Un administrateur a répondu à votre ticket. Connectez-vous pour voir la réponse.'),
  ('wallet_credited', 'Rechargement wallet crédité', 'Envoyé quand un rechargement de wallet est confirmé et crédité', '💰 <b>Wallet rechargé !</b>

Votre compte a été crédité de <b>{amount} €</b>. Nouveau solde : <b>{new_balance} €</b>');

-- ===== 20260422191213_7bc5ffb6-6135-43eb-b926-52566a9833f4.sql =====

-- Litecoin wallet table (mirrors bitcoin_wallet)
CREATE TABLE public.litecoin_wallet (
  id integer NOT NULL DEFAULT 1 PRIMARY KEY,
  seed_encrypted text,
  private_key_encrypted text,
  public_key text,
  address text,
  next_derivation_index integer NOT NULL DEFAULT 1,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

ALTER TABLE public.litecoin_wallet ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_litecoin_wallet" ON public.litecoin_wallet
  AS RESTRICTIVE FOR ALL TO anon, authenticated
  USING (false) WITH CHECK (false);

-- LTC invoices table (mirrors invoices)
CREATE TABLE public.ltc_invoices (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id uuid NOT NULL,
  amount_eur numeric NOT NULL,
  ltc_amount text NOT NULL DEFAULT '0',
  ltc_address text NOT NULL,
  derivation_index integer NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  txid text,
  confirmations integer NOT NULL DEFAULT 0,
  confirmed_at timestamp with time zone,
  expires_at timestamp with time zone NOT NULL DEFAULT (now() + interval '1 hour'),
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

ALTER TABLE public.ltc_invoices ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_ltc_invoices" ON public.ltc_invoices
  AS RESTRICTIVE FOR ALL TO anon, authenticated
  USING (false) WITH CHECK (false);

-- ===== 20260422193016_1e9ae4ab-e908-4f7e-bd20-87807a3c2081.sql =====

-- Ethereum wallet config (single row, like bitcoin_wallet / litecoin_wallet)
CREATE TABLE public.ethereum_wallet (
  id integer NOT NULL DEFAULT 1 PRIMARY KEY,
  seed_encrypted text,
  private_key_encrypted text,
  public_key text,
  address text,
  next_derivation_index integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.ethereum_wallet ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_ethereum_wallet"
  ON public.ethereum_wallet
  AS RESTRICTIVE
  FOR ALL
  TO anon, authenticated
  USING (false)
  WITH CHECK (false);

-- ETH invoices
CREATE TABLE public.eth_invoices (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id uuid NOT NULL,
  amount_eur numeric NOT NULL,
  eth_amount text NOT NULL DEFAULT '0',
  eth_address text NOT NULL,
  derivation_index integer NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  txid text,
  confirmations integer NOT NULL DEFAULT 0,
  confirmed_at timestamptz,
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '1 hour'),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.eth_invoices ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_eth_invoices"
  ON public.eth_invoices
  AS RESTRICTIVE
  FOR ALL
  TO anon, authenticated
  USING (false)
  WITH CHECK (false);

-- ===== 20260424233352_04f4fead-de10-4140-9f64-01bf05d8e45d.sql =====
ALTER TABLE public.cart_items ADD COLUMN IF NOT EXISTS selected_product_type text;

-- ===== 20260425124802_acbdaacb-1e89-4ee5-8aa1-51cada9d5308.sql =====
-- Add banner videos array to site_settings
ALTER TABLE public.site_settings
ADD COLUMN IF NOT EXISTS banner_videos text[] NOT NULL DEFAULT '{}';

-- Create public storage bucket for banner videos
INSERT INTO storage.buckets (id, name, public)
VALUES ('site-banner-videos', 'site-banner-videos', true)
ON CONFLICT (id) DO NOTHING;

-- Public read access for banner videos
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects'
      AND policyname = 'Public read site-banner-videos'
  ) THEN
    CREATE POLICY "Public read site-banner-videos"
    ON storage.objects FOR SELECT
    USING (bucket_id = 'site-banner-videos');
  END IF;
END $$;

-- ===== 20260425130944_85667e12-35d9-4cc0-a8d4-4553c35707c2.sql =====
-- Add avatar_url column to app_users
ALTER TABLE public.app_users ADD COLUMN IF NOT EXISTS avatar_url text;

-- Create avatars storage bucket (public read)
INSERT INTO storage.buckets (id, name, public)
VALUES ('avatars', 'avatars', true)
ON CONFLICT (id) DO NOTHING;

-- Public read access for avatars
DO $$ BEGIN
  CREATE POLICY "Avatars are publicly accessible"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'avatars');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ===== 20260426144257_f1bebbb2-bc13-43a1-8b79-cf2d213fd18f.sql =====

DROP POLICY IF EXISTS "Avatars are publicly accessible" ON storage.objects;
DROP POLICY IF EXISTS "Chat images are publicly accessible" ON storage.objects;
DROP POLICY IF EXISTS "Public read product images" ON storage.objects;
DROP POLICY IF EXISTS "Public read site-banners" ON storage.objects;
DROP POLICY IF EXISTS "Public read site-banner-videos" ON storage.objects;
DROP POLICY IF EXISTS "Public read telegram-images" ON storage.objects;

-- ===== 20260426145802_ff888d9b-a64b-464c-ade4-1da7b5a1251d.sql =====
DROP POLICY IF EXISTS "Service role uploads chat images" ON storage.objects;

-- ===== 20260427212036_f70ffe73-d18f-4cd9-908a-22a4fea5921b.sql =====
-- Explicitly deny anonymous INSERT on chat-images bucket.
-- Authenticated user uploads still go through the group-chat edge function
-- (which uses the service role key and bypasses RLS), so chat functionality is unaffected.

DROP POLICY IF EXISTS "Service role uploads chat images" ON storage.objects;
DROP POLICY IF EXISTS "deny_anon_chat_images_insert" ON storage.objects;
DROP POLICY IF EXISTS "deny_authenticated_chat_images_insert" ON storage.objects;

-- Block ALL direct INSERTs from client-side users (anon + authenticated) on chat-images.
-- Only service_role (used by our edge function) can write to this bucket.
CREATE POLICY "deny_client_chat_images_insert"
ON storage.objects
FOR INSERT
TO anon, authenticated
WITH CHECK (bucket_id <> 'chat-images');

-- Same protection for UPDATE / DELETE so clients cannot tamper with uploaded chat media.
DROP POLICY IF EXISTS "deny_client_chat_images_update" ON storage.objects;
CREATE POLICY "deny_client_chat_images_update"
ON storage.objects
FOR UPDATE
TO anon, authenticated
USING (bucket_id <> 'chat-images')
WITH CHECK (bucket_id <> 'chat-images');

DROP POLICY IF EXISTS "deny_client_chat_images_delete" ON storage.objects;
CREATE POLICY "deny_client_chat_images_delete"
ON storage.objects
FOR DELETE
TO anon, authenticated
USING (bucket_id <> 'chat-images');

-- ===== 20260427212322_103ccbbf-21f1-4033-bad8-e62e12e5039f.sql =====
-- Remove the permissive SELECT policy that allowed any authenticated client to read all messages.
-- All reads now go through the `group-chat` Edge Function (service_role), which validates the custom session token.
DROP POLICY IF EXISTS "Authenticated users can read group messages" ON public.group_messages;
DROP POLICY IF EXISTS "deny_anon_select_group_messages" ON public.group_messages;

-- Restrictive deny-all SELECT for both anon and authenticated roles.
CREATE POLICY "deny_select_group_messages"
ON public.group_messages
AS RESTRICTIVE
FOR SELECT
TO anon, authenticated
USING (false);

-- ===== 20260427212910_49ef13a8-41d9-401d-b80d-29c503c89734.sql =====
CREATE TABLE public.theme_settings (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  background TEXT NOT NULL DEFAULT '210 25% 8%',
  foreground TEXT NOT NULL DEFAULT '0 0% 95%',
  primary_color TEXT NOT NULL DEFAULT '265 85% 65%',
  primary_foreground TEXT NOT NULL DEFAULT '0 0% 100%',
  secondary TEXT NOT NULL DEFAULT '210 20% 16%',
  accent TEXT NOT NULL DEFAULT '280 70% 60%',
  muted TEXT NOT NULL DEFAULT '210 15% 20%',
  muted_foreground TEXT NOT NULL DEFAULT '210 10% 55%',
  border TEXT NOT NULL DEFAULT '265 30% 22%',
  glow_violet TEXT NOT NULL DEFAULT '265 90% 70%',
  glow_blue TEXT NOT NULL DEFAULT '220 85% 60%',
  gradient_from TEXT NOT NULL DEFAULT '265 85% 65%',
  gradient_to TEXT NOT NULL DEFAULT '220 85% 60%',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.theme_settings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Public read theme_settings"
ON public.theme_settings FOR SELECT
TO anon, authenticated
USING (true);

CREATE POLICY "deny_write_theme_settings"
ON public.theme_settings FOR INSERT
TO anon, authenticated
WITH CHECK (false);

CREATE POLICY "deny_update_theme_settings"
ON public.theme_settings FOR UPDATE
TO anon, authenticated
USING (false) WITH CHECK (false);

CREATE POLICY "deny_delete_theme_settings"
ON public.theme_settings FOR DELETE
TO anon, authenticated
USING (false);

INSERT INTO public.theme_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

CREATE TRIGGER update_theme_settings_updated_at
BEFORE UPDATE ON public.theme_settings
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ===== 20260428202413_d6cfb2c5-e441-4e91-a371-fa07d02d5376.sql =====
ALTER TABLE public.telegram_config ADD COLUMN IF NOT EXISTS backup_bot_token_encrypted text;

-- ===== 20260428203640_989c8705-428d-4fd9-86f3-cea4a71092e8.sql =====
ALTER TABLE public.telegram_config
ADD COLUMN IF NOT EXISTS backup_bot_enabled boolean NOT NULL DEFAULT false;

-- ===== 20260428204930_5d022cf8-6dcf-4fe3-93b2-0bad7ebb86ef.sql =====
ALTER TABLE public.telegram_interactions ADD COLUMN IF NOT EXISTS bot_source text NOT NULL DEFAULT 'main';

-- ===== 20260428205411_afb1f23b-c299-45ce-ae1d-7d21c91f5d3a.sql =====
ALTER TABLE public.telegram_interactions
  ADD COLUMN IF NOT EXISTS used_main_bot boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS used_backup_bot boolean NOT NULL DEFAULT false;

UPDATE public.telegram_interactions
SET used_main_bot = true
WHERE bot_source IS NULL OR bot_source = 'main';

UPDATE public.telegram_interactions
SET used_backup_bot = true
WHERE bot_source = 'backup';

-- ===== 20260429173501_293194a1-68a7-4bdd-9686-06bb17c2ba9e.sql =====
ALTER TABLE public.telegram_welcome
  ADD COLUMN IF NOT EXISTS backup_captcha_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS backup_welcome_enabled boolean NOT NULL DEFAULT true;

-- ===== 20260429174324_592e4a27-fe2f-4ea0-b261-bd0c0f973afb.sql =====
CREATE TABLE public.telegram_announce_templates (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  name text NOT NULL UNIQUE,
  encrypted_payload text NOT NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

ALTER TABLE public.telegram_announce_templates ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_telegram_announce_templates"
ON public.telegram_announce_templates
AS RESTRICTIVE
FOR ALL
TO anon, authenticated
USING (false)
WITH CHECK (false);

CREATE TRIGGER trg_telegram_announce_templates_updated_at
BEFORE UPDATE ON public.telegram_announce_templates
FOR EACH ROW
EXECUTE FUNCTION public.update_updated_at_column();

-- ===== 20260429183214_0fd46669-713c-4a8c-8bc6-cbd6dd1a5438.sql =====
ALTER TABLE public.telegram_welcome
ADD COLUMN IF NOT EXISTS backup_subscription_enabled boolean NOT NULL DEFAULT true;

-- ===== 20260429184219_3311c4e2-4dbb-4608-ab62-888c4ba206fd.sql =====
ALTER TABLE public.telegram_welcome ADD COLUMN IF NOT EXISTS main_subscription_enabled boolean NOT NULL DEFAULT true;

-- ===== 20260429184641_7e19b5b7-92b3-478a-a077-52f14a16c8d3.sql =====
ALTER TABLE public.telegram_welcome
  ADD COLUMN IF NOT EXISTS subscription_targets jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS subscription_require_all boolean NOT NULL DEFAULT true;

-- ===== 20260429191045_b0149ecd-a5f1-473a-8769-87991a6ef793.sql =====
ALTER TABLE public.telegram_welcome
ADD COLUMN IF NOT EXISTS subscription_bot_targets jsonb NOT NULL DEFAULT '[]'::jsonb;

-- ===== 20260429200138_8a285a20-af3b-4ee7-aa9d-153070d43dcc.sql =====
ALTER TABLE public.telegram_welcome ADD COLUMN IF NOT EXISTS subscription_image_url TEXT;

-- ===== 20260429203530_54612ce6-fac6-4add-a20e-564ba7f86b1b.sql =====
ALTER TABLE public.telegram_welcome 
ADD COLUMN IF NOT EXISTS subscription_success_message text NOT NULL DEFAULT '✅ Parfait ! Vous avez bien rejoint tous les canaux et bots requis. Bienvenue !';

-- ===== 20260501184949_f3430388-66ae-452e-a0a4-559ff0d0cf24.sql =====
CREATE TABLE IF NOT EXISTS public.payment_methods (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  code text NOT NULL UNIQUE,
  label text NOT NULL,
  is_enabled boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

ALTER TABLE public.payment_methods ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Public read payment_methods" ON public.payment_methods FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "deny_write_payment_methods" ON public.payment_methods AS RESTRICTIVE FOR INSERT TO anon, authenticated WITH CHECK (false);
CREATE POLICY "deny_update_payment_methods" ON public.payment_methods AS RESTRICTIVE FOR UPDATE TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY "deny_delete_payment_methods" ON public.payment_methods AS RESTRICTIVE FOR DELETE TO anon, authenticated USING (false);

INSERT INTO public.payment_methods (code, label, sort_order) VALUES
  ('btc', 'Bitcoin (BTC)', 1),
  ('ltc', 'Litecoin (LTC)', 2),
  ('eth', 'Ethereum (ETH)', 3),
  ('pcs', 'Coupon PCS', 4)
ON CONFLICT (code) DO NOTHING;

-- ===== 20260502101913_56625510-16b4-464b-bc9d-71e07575bfe8.sql =====
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS pending_order_id uuid;
ALTER TABLE public.ltc_invoices ADD COLUMN IF NOT EXISTS pending_order_id uuid;
ALTER TABLE public.eth_invoices ADD COLUMN IF NOT EXISTS pending_order_id uuid;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS payment_method text NOT NULL DEFAULT 'balance';

CREATE INDEX IF NOT EXISTS idx_invoices_pending_order ON public.invoices(pending_order_id) WHERE pending_order_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_ltc_invoices_pending_order ON public.ltc_invoices(pending_order_id) WHERE pending_order_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_eth_invoices_pending_order ON public.eth_invoices(pending_order_id) WHERE pending_order_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_orders_payment_method ON public.orders(payment_method);

-- ===== 20260505192002_67c38896-e4a4-49e2-be3b-e119e3edc984.sql =====
CREATE TABLE IF NOT EXISTS public.eth_withdrawals (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  admin_user_id uuid NOT NULL,
  admin_username text NOT NULL,
  destination text NOT NULL,
  total_sent_eth text NOT NULL DEFAULT '0',
  tx_count integer NOT NULL DEFAULT 0,
  success_count integer NOT NULL DEFAULT 0,
  results jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

ALTER TABLE public.eth_withdrawals ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_eth_withdrawals" ON public.eth_withdrawals
  AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

CREATE INDEX IF NOT EXISTS idx_eth_withdrawals_created_at ON public.eth_withdrawals(created_at DESC);

-- ===== 20260505200224_c370d32f-f3f5-4963-af2a-a295fab21f45.sql =====
-- Create product_variant_groups table
CREATE TABLE public.product_variant_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL,
  name text,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_pvg_product ON public.product_variant_groups(product_id);

ALTER TABLE public.product_variant_groups ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Public read product_variant_groups"
  ON public.product_variant_groups FOR SELECT
  TO anon, authenticated
  USING (true);

CREATE POLICY "deny_write_pvg"
  ON public.product_variant_groups AS RESTRICTIVE FOR INSERT
  TO anon, authenticated
  WITH CHECK (false);

CREATE POLICY "deny_update_pvg"
  ON public.product_variant_groups AS RESTRICTIVE FOR UPDATE
  TO anon, authenticated
  USING (false) WITH CHECK (false);

CREATE POLICY "deny_delete_pvg"
  ON public.product_variant_groups AS RESTRICTIVE FOR DELETE
  TO anon, authenticated
  USING (false);

-- Add group_id to product_variants (nullable for retro-compat)
ALTER TABLE public.product_variants
  ADD COLUMN group_id uuid REFERENCES public.product_variant_groups(id) ON DELETE CASCADE;

CREATE INDEX idx_pv_group ON public.product_variants(group_id);

-- ===== 20260514055653_27656a46-984c-4750-b894-b26c20e358ab.sql =====
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS image_urls TEXT[] NOT NULL DEFAULT '{}'::text[];
UPDATE public.products SET image_urls = ARRAY[image_url] WHERE image_url IS NOT NULL AND (image_urls IS NULL OR array_length(image_urls,1) IS NULL);

-- ===== 20260514075029_98217fe2-e3cd-4f56-950c-2cb99c585277.sql =====
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS image_group_ids text[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS video_group_ids text[] NOT NULL DEFAULT '{}'::text[];

-- ===== 20260514083504_a0c85a6a-a04a-4c77-8977-a54a72f69f80.sql =====
ALTER TABLE public.product_variants ADD COLUMN IF NOT EXISTS promo_price numeric NULL;

-- ===== 20260514084342_3b39fd6d-43c2-4d50-ae48-41e556941d49.sql =====
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS is_pinned boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS idx_products_pinned ON public.products(is_pinned) WHERE is_pinned = true;

-- ===== 20260514090348_e0a9f7e4-34e1-4b56-bbf2-5c2a064b40b3.sql =====

-- Promotion automatique du grade "Clients" lorsqu'une commande passe en statut payee ou livree
CREATE OR REPLACE FUNCTION public.auto_promote_to_clients()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.status IN ('payee', 'livree')
     AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM NEW.status)
  THEN
    UPDATE public.app_users
    SET grade = 'Clients'
    WHERE id = NEW.user_id
      AND grade = 'membre';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_orders_auto_promote_clients ON public.orders;
CREATE TRIGGER trg_orders_auto_promote_clients
AFTER INSERT OR UPDATE OF status ON public.orders
FOR EACH ROW
EXECUTE FUNCTION public.auto_promote_to_clients();

-- ===== 20260514090402_f1ecea29-bfc5-4ebd-a85b-77437da6eca4.sql =====

REVOKE EXECUTE ON FUNCTION public.auto_promote_to_clients() FROM PUBLIC, anon, authenticated;

-- ===== 20260514090807_c44f6043-bd97-478a-b32f-a54417c359d0.sql =====

-- 1) Nouveau champ liste de grades
ALTER TABLE public.app_users
  ADD COLUMN IF NOT EXISTS grades text[] NOT NULL DEFAULT '{}';

-- 2) Backfill : copie le grade unique actuel dans la liste pour chaque utilisateur
UPDATE public.app_users
SET grades = ARRAY[grade]
WHERE (grades IS NULL OR array_length(grades, 1) IS NULL)
  AND grade IS NOT NULL;

-- 3) Trigger de synchronisation : maintient le champ scalaire `grade` en cohérence
CREATE OR REPLACE FUNCTION public.sync_grade_from_grades()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  -- Déduplication + nettoyage de la liste
  IF NEW.grades IS NULL THEN
    NEW.grades := '{}';
  END IF;
  SELECT COALESCE(array_agg(DISTINCT g ORDER BY g), '{}')
    INTO NEW.grades
    FROM unnest(NEW.grades) AS g
    WHERE g IS NOT NULL AND g <> '';

  -- Recalcule le grade scalaire (priorité Admin > premier grade > 'membre')
  IF 'Admin' = ANY(NEW.grades) THEN
    NEW.grade := 'Admin';
  ELSIF array_length(NEW.grades, 1) > 0 THEN
    NEW.grade := NEW.grades[1];
  ELSE
    NEW.grade := 'membre';
    NEW.grades := ARRAY['membre'];
  END IF;

  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.sync_grade_from_grades() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_app_users_sync_grade ON public.app_users;
CREATE TRIGGER trg_app_users_sync_grade
BEFORE INSERT OR UPDATE OF grades ON public.app_users
FOR EACH ROW
EXECUTE FUNCTION public.sync_grade_from_grades();

-- 4) Met à jour la promotion automatique en "Clients" pour ajouter au tableau (sans écraser)
CREATE OR REPLACE FUNCTION public.auto_promote_to_clients()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.status IN ('payee', 'livree')
     AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM NEW.status)
  THEN
    UPDATE public.app_users
    SET grades = array_append(grades, 'Clients')
    WHERE id = NEW.user_id
      AND NOT ('Clients' = ANY(grades));
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.auto_promote_to_clients() FROM PUBLIC, anon, authenticated;

-- ===== 20260514093721_b99fad54-296f-4be4-8b01-42f672ccccbc.sql =====
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS stats_public boolean NOT NULL DEFAULT false;

-- ===== 20260514103259_1eca523a-c0ad-4ab0-ae35-f299ff2c8c65.sql =====
-- Stock par produit (et par variante si applicable)
CREATE TABLE IF NOT EXISTS public.product_stocks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL,
  variant_id uuid,
  quantity integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Unicité: une ligne par (product, variant). Pour les produits sans variante, une ligne unique avec variant_id NULL.
CREATE UNIQUE INDEX IF NOT EXISTS product_stocks_product_variant_uniq
  ON public.product_stocks (product_id, variant_id)
  WHERE variant_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS product_stocks_product_only_uniq
  ON public.product_stocks (product_id)
  WHERE variant_id IS NULL;

ALTER TABLE public.product_stocks ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_product_stocks"
  ON public.product_stocks
  AS RESTRICTIVE
  FOR ALL
  TO anon, authenticated
  USING (false)
  WITH CHECK (false);

CREATE TRIGGER update_product_stocks_updated_at
  BEFORE UPDATE ON public.product_stocks
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ===== 20260514104238_438eb560-4222-4368-91e6-b88f14c62949.sql =====
-- 1) Unité de mesure
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS stock_unit text NOT NULL DEFAULT 'unit';

ALTER TABLE public.product_variants
  ADD COLUMN IF NOT EXISTS stock_unit text;

-- 2) product_stocks.quantity -> numeric pour supporter les grammes
ALTER TABLE public.product_stocks
  ALTER COLUMN quantity TYPE numeric USING quantity::numeric,
  ALTER COLUMN quantity SET DEFAULT 0;

-- 3) Table des mouvements
CREATE TABLE IF NOT EXISTS public.stock_movements (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  product_id uuid NOT NULL,
  variant_id uuid,
  movement_type text NOT NULL, -- 'add' | 'remove' | 'adjust'
  delta numeric NOT NULL,      -- signé (>0 entrée, <0 sortie, 0 possible si adjust set)
  total_price numeric,         -- prix total (achat si add, vente si remove), null si adjust
  unit text NOT NULL DEFAULT 'unit',
  note text,
  admin_user_id uuid,
  admin_username text,
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_stock_movements_product ON public.stock_movements(product_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_stock_movements_variant ON public.stock_movements(variant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_stock_movements_created ON public.stock_movements(created_at DESC);

ALTER TABLE public.stock_movements ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_stock_movements"
  ON public.stock_movements
  AS RESTRICTIVE
  FOR ALL
  TO anon, authenticated
  USING (false)
  WITH CHECK (false);

-- ===== 20260514105426_b82e8fbc-986f-4525-8297-5995876730ab.sql =====

-- Stock par groupe de variantes (type) au lieu de par variante (déclinaison de prix)

-- 1. Ajouter colonne variant_group_id
ALTER TABLE public.product_stocks ADD COLUMN IF NOT EXISTS variant_group_id uuid;
ALTER TABLE public.stock_movements ADD COLUMN IF NOT EXISTS variant_group_id uuid;

-- 2. FK + index
ALTER TABLE public.product_stocks
  ADD CONSTRAINT product_stocks_variant_group_fkey
  FOREIGN KEY (variant_group_id) REFERENCES public.product_variant_groups(id) ON DELETE CASCADE;

ALTER TABLE public.stock_movements
  ADD CONSTRAINT stock_movements_variant_group_fkey
  FOREIGN KEY (variant_group_id) REFERENCES public.product_variant_groups(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_product_stocks_group ON public.product_stocks(product_id, variant_group_id);
CREATE INDEX IF NOT EXISTS idx_stock_movements_group ON public.stock_movements(variant_group_id, created_at DESC);

-- 3. Unicité pour stock par groupe
CREATE UNIQUE INDEX IF NOT EXISTS product_stocks_product_group_uniq
  ON public.product_stocks(product_id, variant_group_id)
  WHERE variant_group_id IS NOT NULL;

-- 4. Migration des données existantes : agréger les stocks par variante en stocks par groupe
INSERT INTO public.product_stocks (product_id, variant_group_id, quantity)
SELECT ps.product_id, pv.group_id, SUM(ps.quantity)
FROM public.product_stocks ps
JOIN public.product_variants pv ON pv.id = ps.variant_id
WHERE ps.variant_id IS NOT NULL AND pv.group_id IS NOT NULL
GROUP BY ps.product_id, pv.group_id
ON CONFLICT (product_id, variant_group_id) WHERE variant_group_id IS NOT NULL
DO UPDATE SET quantity = product_stocks.quantity + EXCLUDED.quantity;

-- Supprimer les anciens stocks par variante (remplacés par stocks par groupe)
DELETE FROM public.product_stocks WHERE variant_id IS NOT NULL;

-- 5. Unité de stock par groupe (override produit)
ALTER TABLE public.product_variant_groups ADD COLUMN IF NOT EXISTS stock_unit text;
ALTER TABLE public.product_variant_groups
  ADD CONSTRAINT product_variant_groups_stock_unit_check
  CHECK (stock_unit IS NULL OR stock_unit IN ('unit', 'g'));

-- ===== 20260514112937_c432ec81-80b3-4c0a-8840-3a55d2a62c15.sql =====
ALTER TABLE public.product_variants ADD COLUMN IF NOT EXISTS stock_deduction numeric;

-- ===== 20260514113753_6a1e58c4-34c3-456a-b206-de03a4e0f908.sql =====
DROP INDEX IF EXISTS public.product_stocks_product_only_uniq;
CREATE UNIQUE INDEX product_stocks_product_only_uniq
  ON public.product_stocks (product_id)
  WHERE (variant_id IS NULL AND variant_group_id IS NULL);

-- ===== 20260514121840_90240b6e-95e0-489d-9441-6c17614ecf00.sql =====
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS stock_tracking_enabled boolean NOT NULL DEFAULT false;

-- ===== 20260514124716_e6ed4681-872d-4851-b59b-02046e535041.sql =====
DELETE FROM stock_movements WHERE product_id = '99948b8c-275f-4f99-9cda-b4d32fe9efd0';
UPDATE product_stocks SET quantity = 0, updated_at = now() WHERE product_id = '99948b8c-275f-4f99-9cda-b4d32fe9efd0';

-- ===== 20260514192604_2011bc47-6124-45ff-9fbb-ed49e5212c6f.sql =====

CREATE TABLE public.telegram_contact_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  label text NOT NULL,
  telegram_url text NOT NULL,
  category_ids uuid[] NOT NULL DEFAULT '{}',
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.telegram_contact_links ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Public read telegram_contact_links"
  ON public.telegram_contact_links FOR SELECT
  TO anon, authenticated
  USING (is_active = true);

CREATE POLICY "deny_write_telegram_contact_links"
  ON public.telegram_contact_links AS RESTRICTIVE FOR INSERT
  TO anon, authenticated
  WITH CHECK (false);

CREATE POLICY "deny_update_telegram_contact_links"
  ON public.telegram_contact_links AS RESTRICTIVE FOR UPDATE
  TO anon, authenticated
  USING (false) WITH CHECK (false);

CREATE POLICY "deny_delete_telegram_contact_links"
  ON public.telegram_contact_links AS RESTRICTIVE FOR DELETE
  TO anon, authenticated
  USING (false);

CREATE TRIGGER trg_telegram_contact_links_updated
BEFORE UPDATE ON public.telegram_contact_links
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ===== 20260514210539_3eb28b54-cfaf-47c5-914a-d5886f951485.sql =====
CREATE TABLE public.casino_state (
  user_id uuid PRIMARY KEY,
  credits integer NOT NULL DEFAULT 100,
  plays_today integer NOT NULL DEFAULT 0,
  last_play_date date,
  last_claim_date date,
  total_won integer NOT NULL DEFAULT 0,
  total_lost integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.casino_state ENABLE ROW LEVEL SECURITY;

CREATE POLICY deny_all_casino_state ON public.casino_state
  AS RESTRICTIVE FOR ALL TO anon, authenticated
  USING (false) WITH CHECK (false);

-- ===== 20260514212153_39e01592-cf7b-4779-81c3-a28b91ce01a3.sql =====
ALTER TABLE public.casino_state
  ADD COLUMN IF NOT EXISTS extra_plays_today integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_purchase_date date;

-- ===== 20260514221556_2aa2fc14-770f-46d5-8d37-27bdcc4b1ea8.sql =====
CREATE TABLE public.casino_spins (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL,
  bet INTEGER NOT NULL DEFAULT 0,
  win INTEGER NOT NULL DEFAULT 0,
  net INTEGER NOT NULL DEFAULT 0,
  combo TEXT NOT NULL DEFAULT 'none',
  reels TEXT[] NOT NULL DEFAULT '{}',
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

CREATE INDEX idx_casino_spins_user_created ON public.casino_spins(user_id, created_at DESC);

ALTER TABLE public.casino_spins ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_casino_spins" ON public.casino_spins
  AS RESTRICTIVE FOR ALL TO anon, authenticated
  USING (false) WITH CHECK (false);

-- ===== 20260514233527_54cdcdfe-6fdc-4bfc-a153-f07a69d7fb0b.sql =====
ALTER TABLE public.casino_state ADD COLUMN IF NOT EXISTS winnings INTEGER NOT NULL DEFAULT 0;

-- ===== 20260515095643_c7d88041-1635-4996-84af-d50144d2e0fb.sql =====
UPDATE public.casino_state SET extra_plays_today = 0, plays_today = 0, updated_at = now() WHERE user_id = (SELECT id FROM public.app_users WHERE username = 'plugs market' LIMIT 1);

-- ===== 20260515102543_0efa3bcb-2e9a-475a-a9e5-943f1fbba7d3.sql =====
CREATE TABLE IF NOT EXISTS public.casino_pool (
  id integer PRIMARY KEY DEFAULT 1,
  total_revenue_tokens bigint NOT NULL DEFAULT 0,
  total_distributed_tokens bigint NOT NULL DEFAULT 0,
  payout_ratio numeric NOT NULL DEFAULT 0.5,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT casino_pool_singleton CHECK (id = 1)
);

INSERT INTO public.casino_pool (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.casino_pool ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_casino_pool" ON public.casino_pool
  AS RESTRICTIVE FOR ALL TO anon, authenticated
  USING (false) WITH CHECK (false);

-- ===== 20260515103726_a1eaa46b-ba89-4606-9d33-6e4f15e8cbfa.sql =====
-- Table de configuration dynamique du casino (singleton id=1)
CREATE TABLE IF NOT EXISTS public.casino_config (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  tokens_per_eur integer NOT NULL DEFAULT 250,
  min_convert_tokens integer NOT NULL DEFAULT 1250,
  daily_bonus_winnings integer NOT NULL DEFAULT 50,
  max_plays_per_day integer NOT NULL DEFAULT 10,
  payouts_3 jsonb NOT NULL DEFAULT '{"🍒":20,"🍋":30,"🍇":50,"🔔":250,"⭐":1000,"💎":10000,"7️⃣":50000}'::jsonb,
  payouts_2 jsonb NOT NULL DEFAULT '{"🍒":5,"🍋":8,"🍇":12,"🔔":20,"⭐":40,"💎":80,"7️⃣":150}'::jsonb,
  play_packs jsonb NOT NULL DEFAULT '{"pack_10":{"plays":10,"price_eur":5},"pack_50":{"plays":50,"price_eur":10},"pack_250":{"plays":250,"price_eur":20}}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.casino_config (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.casino_config ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_casino_config" ON public.casino_config
  AS RESTRICTIVE FOR ALL TO anon, authenticated
  USING (false) WITH CHECK (false);

-- ===== 20260515115244_b86be2cd-3518-4149-86c3-25b2827d3f52.sql =====
-- Revoke EXECUTE on SECURITY DEFINER functions from public roles.
-- These are only invoked by Edge Functions (using the service role) or by
-- triggers (which run as the table owner), so anonymous/authenticated users
-- have no business calling them directly.

REVOKE EXECUTE ON FUNCTION public.track_telegram_interaction(bigint, text, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.auto_promote_to_clients() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.sync_grade_from_grades() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.update_updated_at_column() FROM PUBLIC, anon, authenticated;

-- ===== 20260515115630_aa879564-2252-4bbf-8001-631d5df386cd.sql =====
-- Restrict realtime broadcasts on group_messages to non-sensitive metadata only.
-- Even though the content is AES-encrypted at rest, broadcasting the full row to
-- any subscriber leaks message volume, timing, and (already encrypted) payloads.
-- Clients only need a "something changed" ping; they re-fetch via the
-- authenticated edge function which performs decryption + auth checks.

ALTER PUBLICATION supabase_realtime DROP TABLE public.group_messages;
ALTER PUBLICATION supabase_realtime ADD TABLE public.group_messages (id, created_at, message_type);

-- REPLICA IDENTITY FULL is required so DELETE events still expose the `id`
-- column in `payload.old` (clients filter their local list by it).
ALTER TABLE public.group_messages REPLICA IDENTITY FULL;

-- ===== 20260515190445_8d35ccb7-deb1-43d0-a2b9-33b2383d827d.sql =====

CREATE TABLE public.casino_purchases (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id uuid NOT NULL,
  pack_id text NOT NULL,
  plays integer NOT NULL,
  price_eur numeric NOT NULL,
  tokens_added bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_casino_purchases_user ON public.casino_purchases(user_id, created_at DESC);
ALTER TABLE public.casino_purchases ENABLE ROW LEVEL SECURITY;
CREATE POLICY deny_all_casino_purchases ON public.casino_purchases AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

CREATE TABLE public.casino_conversions (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id uuid NOT NULL,
  tokens_converted bigint NOT NULL,
  eur_credited numeric NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_casino_conversions_user ON public.casino_conversions(user_id, created_at DESC);
ALTER TABLE public.casino_conversions ENABLE ROW LEVEL SECURITY;
CREATE POLICY deny_all_casino_conversions ON public.casino_conversions AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

-- ===== 20260515202052_c9bc52d6-6515-48ed-b898-27c8ffef3b68.sql =====
CREATE TABLE public.telegram_review_sessions (
  chat_id BIGINT PRIMARY KEY,
  step TEXT NOT NULL DEFAULT 'select_product',
  product_id UUID,
  rating INTEGER,
  page INTEGER NOT NULL DEFAULT 0,
  message_id BIGINT,
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '15 minutes'),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.telegram_review_sessions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_telegram_review_sessions"
ON public.telegram_review_sessions
AS RESTRICTIVE
FOR ALL
TO anon, authenticated
USING (false)
WITH CHECK (false);

CREATE INDEX idx_telegram_review_sessions_expires ON public.telegram_review_sessions(expires_at);

-- ===== 20260515212406_25415f32-9ad7-4918-9a25-ccca49cc0d68.sql =====
ALTER TABLE public.product_reviews
  ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'app',
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'approved',
  ADD COLUMN IF NOT EXISTS telegram_chat_id BIGINT,
  ADD COLUMN IF NOT EXISTS telegram_username TEXT,
  ADD COLUMN IF NOT EXISTS telegram_first_name TEXT;

ALTER TABLE public.product_reviews
  ALTER COLUMN user_id DROP NOT NULL;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'product_reviews_source_check') THEN
    ALTER TABLE public.product_reviews
      ADD CONSTRAINT product_reviews_source_check CHECK (source IN ('app','telegram'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'product_reviews_status_check') THEN
    ALTER TABLE public.product_reviews
      ADD CONSTRAINT product_reviews_status_check CHECK (status IN ('approved','pending','rejected'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_product_reviews_status ON public.product_reviews (status);
CREATE INDEX IF NOT EXISTS idx_product_reviews_source ON public.product_reviews (source);

-- ===== 20260520210218_1f80f30f-0c81-46d3-96d7-30acf5e0cafb.sql =====

ALTER TABLE public.group_messages
  ALTER COLUMN user_id DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS telegram_chat_id bigint,
  ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'app';

ALTER TABLE public.group_messages
  DROP CONSTRAINT IF EXISTS group_messages_author_check;
ALTER TABLE public.group_messages
  ADD CONSTRAINT group_messages_author_check
  CHECK (user_id IS NOT NULL OR telegram_chat_id IS NOT NULL);

CREATE INDEX IF NOT EXISTS idx_group_messages_tg ON public.group_messages (telegram_chat_id);

ALTER TABLE public.chat_bans
  ALTER COLUMN user_id DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS telegram_chat_id bigint;

CREATE INDEX IF NOT EXISTS idx_chat_bans_tg ON public.chat_bans (telegram_chat_id, is_active);

-- ===== 20260520220132_4db86f17-22d9-4060-8ef1-bd69e89e65f3.sql =====
-- Fix realtime publication so deleting group chat messages is allowed again.
-- Column-list publications cannot publish deletes safely here, which blocks DELETE on group_messages.
-- We keep realtime limited to INSERT only; other clients already reload/fetch messages through the secure Edge Function.
ALTER PUBLICATION supabase_realtime DROP TABLE public.group_messages;
ALTER PUBLICATION supabase_realtime SET (publish = 'insert');
ALTER PUBLICATION supabase_realtime ADD TABLE public.group_messages (id, message_type, created_at);

-- ===== 20260522190046_d8012da2-9d9f-415e-9979-3a6bdcf0c6a2.sql =====
ALTER TABLE public.telegram_interactions
  ADD COLUMN IF NOT EXISTS photo_url TEXT,
  ADD COLUMN IF NOT EXISTS photo_fetched_at TIMESTAMPTZ;

-- ===== 20260522191303_9d8c9301-0c6e-4986-8779-28e637bfb988.sql =====

-- Sticker packs
CREATE TABLE public.sticker_packs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  cover_url text,
  position integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.sticker_packs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Public read sticker_packs" ON public.sticker_packs FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "deny_write_sticker_packs" ON public.sticker_packs AS RESTRICTIVE FOR INSERT TO anon, authenticated WITH CHECK (false);
CREATE POLICY "deny_update_sticker_packs" ON public.sticker_packs AS RESTRICTIVE FOR UPDATE TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY "deny_delete_sticker_packs" ON public.sticker_packs AS RESTRICTIVE FOR DELETE TO anon, authenticated USING (false);

-- Stickers
CREATE TABLE public.stickers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pack_id uuid NOT NULL REFERENCES public.sticker_packs(id) ON DELETE CASCADE,
  image_url text NOT NULL,
  emoji text,
  position integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_stickers_pack ON public.stickers(pack_id, position);
ALTER TABLE public.stickers ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Public read stickers" ON public.stickers FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "deny_write_stickers" ON public.stickers AS RESTRICTIVE FOR INSERT TO anon, authenticated WITH CHECK (false);
CREATE POLICY "deny_update_stickers" ON public.stickers AS RESTRICTIVE FOR UPDATE TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY "deny_delete_stickers" ON public.stickers AS RESTRICTIVE FOR DELETE TO anon, authenticated USING (false);

-- Custom emoji packs
CREATE TABLE public.custom_emoji_packs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  position integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.custom_emoji_packs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Public read custom_emoji_packs" ON public.custom_emoji_packs FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "deny_write_custom_emoji_packs" ON public.custom_emoji_packs AS RESTRICTIVE FOR INSERT TO anon, authenticated WITH CHECK (false);
CREATE POLICY "deny_update_custom_emoji_packs" ON public.custom_emoji_packs AS RESTRICTIVE FOR UPDATE TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY "deny_delete_custom_emoji_packs" ON public.custom_emoji_packs AS RESTRICTIVE FOR DELETE TO anon, authenticated USING (false);

-- Custom emojis
CREATE TABLE public.custom_emojis (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pack_id uuid NOT NULL REFERENCES public.custom_emoji_packs(id) ON DELETE CASCADE,
  shortcode text NOT NULL,
  image_url text NOT NULL,
  position integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (pack_id, shortcode)
);
CREATE INDEX idx_custom_emojis_pack ON public.custom_emojis(pack_id, position);
ALTER TABLE public.custom_emojis ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Public read custom_emojis" ON public.custom_emojis FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "deny_write_custom_emojis" ON public.custom_emojis AS RESTRICTIVE FOR INSERT TO anon, authenticated WITH CHECK (false);
CREATE POLICY "deny_update_custom_emojis" ON public.custom_emojis AS RESTRICTIVE FOR UPDATE TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY "deny_delete_custom_emojis" ON public.custom_emojis AS RESTRICTIVE FOR DELETE TO anon, authenticated USING (false);

-- updated_at trigger
CREATE TRIGGER trg_sticker_packs_updated BEFORE UPDATE ON public.sticker_packs FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_custom_emoji_packs_updated BEFORE UPDATE ON public.custom_emoji_packs FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Public bucket for stickers/emojis
INSERT INTO storage.buckets (id, name, public) VALUES ('chat-stickers', 'chat-stickers', true)
ON CONFLICT (id) DO UPDATE SET public = true;

CREATE POLICY "Public read chat-stickers" ON storage.objects FOR SELECT TO anon, authenticated USING (bucket_id = 'chat-stickers');

-- ===== 20260524200741_eab4f872-3052-4670-89fe-61980dee3f6c.sql =====
ALTER PUBLICATION supabase_realtime DROP TABLE public.group_messages;

-- ===== 20260524201653_dc2fe7a9-45c9-442d-82db-fd7074482165.sql =====

-- shipping_methods: convert PERMISSIVE deny → RESTRICTIVE
DROP POLICY IF EXISTS deny_delete_shipping_methods ON public.shipping_methods;
DROP POLICY IF EXISTS deny_update_shipping_methods ON public.shipping_methods;
DROP POLICY IF EXISTS deny_write_shipping_methods ON public.shipping_methods;

CREATE POLICY deny_delete_shipping_methods ON public.shipping_methods
  AS RESTRICTIVE FOR DELETE TO anon, authenticated USING (false);
CREATE POLICY deny_update_shipping_methods ON public.shipping_methods
  AS RESTRICTIVE FOR UPDATE TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY deny_write_shipping_methods ON public.shipping_methods
  AS RESTRICTIVE FOR INSERT TO anon, authenticated WITH CHECK (false);

-- theme_settings: same hardening
DROP POLICY IF EXISTS deny_delete_theme_settings ON public.theme_settings;
DROP POLICY IF EXISTS deny_update_theme_settings ON public.theme_settings;
DROP POLICY IF EXISTS deny_write_theme_settings ON public.theme_settings;

CREATE POLICY deny_delete_theme_settings ON public.theme_settings
  AS RESTRICTIVE FOR DELETE TO anon, authenticated USING (false);
CREATE POLICY deny_update_theme_settings ON public.theme_settings
  AS RESTRICTIVE FOR UPDATE TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY deny_write_theme_settings ON public.theme_settings
  AS RESTRICTIVE FOR INSERT TO anon, authenticated WITH CHECK (false);

-- ===== 20260524202625_cb2589b9-66e3-4aa6-bd5c-5e29a7be3c7e.sql =====
-- Remove broad SELECT (listing) policy on public chat-stickers bucket.
-- Files remain accessible via public URLs because the bucket is public;
-- only the ability to *list* files is removed for anon/authenticated clients.
-- Admin edge functions use service_role and bypass RLS, so admin listing still works.
DROP POLICY IF EXISTS "Public read chat-stickers" ON storage.objects;

-- ===== 20260524213053_89e489ea-2bd8-4dce-974f-c858fa690e31.sql =====
UPDATE public.site_settings SET pwa_icon_url = NULL, updated_at = NOW() WHERE id = 1 AND pwa_icon_url LIKE '%pwa_icon_1779495307795%';

-- ===== 20260524215203_c6d5381d-2e17-409a-928b-033fd65707a3.sql =====
UPDATE public.telegram_interactions SET photo_fetched_at = NULL;

-- ===== 20260524220829_b69e2879-1854-4657-a14b-70b2884cd4c4.sql =====
ALTER TABLE public.group_messages ADD COLUMN IF NOT EXISTS media_group_id uuid;
CREATE INDEX IF NOT EXISTS idx_group_messages_media_group_id ON public.group_messages (media_group_id) WHERE media_group_id IS NOT NULL;

-- ===== 20260525021740_644d3883-f126-4c2f-9a85-8f93b77adbee.sql =====
DROP TABLE IF EXISTS public.casino_spins CASCADE;
DROP TABLE IF EXISTS public.casino_conversions CASCADE;
DROP TABLE IF EXISTS public.casino_purchases CASCADE;
DROP TABLE IF EXISTS public.casino_state CASCADE;
DROP TABLE IF EXISTS public.casino_pool CASCADE;
DROP TABLE IF EXISTS public.casino_config CASCADE;

-- ===== 20260525023010_b5e56294-a54a-48d5-97ca-72af1bac6809.sql =====
ALTER TABLE public.site_settings
ADD COLUMN IF NOT EXISTS chat_reopen_at timestamptz NULL;

-- ===== 20260525024513_6ccf8e9b-300c-4f4f-9769-d686c8ad89b2.sql =====
ALTER TABLE public.app_users
  ADD COLUMN IF NOT EXISTS is_banned boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS ban_reason text,
  ADD COLUMN IF NOT EXISTS ban_until timestamptz,
  ADD COLUMN IF NOT EXISTS banned_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_app_users_is_banned ON public.app_users(is_banned) WHERE is_banned = true;

-- ===== 20260525035042_2e741189-23a5-4fed-9f69-2504cdc90c63.sql =====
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

-- ===== 20260525131125_d189563a-6184-4e60-9f74-82ab022b042f.sql =====

create table public.group_message_reactions (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null,
  user_key text not null,
  encrypted_username text not null,
  emoji text not null,
  created_at timestamptz not null default now(),
  unique (message_id, user_key, emoji)
);

create index idx_gmr_message on public.group_message_reactions(message_id);

alter table public.group_message_reactions enable row level security;

create policy "deny_all_group_message_reactions"
on public.group_message_reactions
as restrictive
for all
to anon, authenticated
using (false)
with check (false);

-- ===== 20260529002719_137c958e-592c-451b-be5b-b160d91ef6ca.sql =====

-- Conversations
CREATE TABLE public.ai_conversations (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL,
  title TEXT NOT NULL DEFAULT 'Nouvelle conversation',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT ALL ON public.ai_conversations TO service_role;
ALTER TABLE public.ai_conversations ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny all ai_conversations" ON public.ai_conversations FOR ALL USING (false) WITH CHECK (false);

CREATE INDEX idx_ai_conv_user ON public.ai_conversations(user_id, updated_at DESC);

-- Messages
CREATE TABLE public.ai_messages (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  conversation_id UUID NOT NULL REFERENCES public.ai_conversations(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('user','assistant','system')),
  content TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT ALL ON public.ai_messages TO service_role;
ALTER TABLE public.ai_messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny all ai_messages" ON public.ai_messages FOR ALL USING (false) WITH CHECK (false);

CREATE INDEX idx_ai_msg_conv ON public.ai_messages(conversation_id, created_at);

-- Rate limit log (1 row per AI call)
CREATE TABLE public.ai_rate_limit (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT ALL ON public.ai_rate_limit TO service_role;
ALTER TABLE public.ai_rate_limit ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny all ai_rate_limit" ON public.ai_rate_limit FOR ALL USING (false) WITH CHECK (false);

CREATE INDEX idx_ai_rl_user_time ON public.ai_rate_limit(user_id, created_at DESC);

-- Updated_at trigger on conversations
CREATE TRIGGER trg_ai_conv_updated
BEFORE UPDATE ON public.ai_conversations
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ===== 20260529205215_86d38e26-4956-45ce-8086-c84793d3a08e.sql =====
DROP TABLE IF EXISTS public.btcpay_config CASCADE;

-- ===== 20260529230716_c4348880-9400-4320-9e36-a369f7c59462.sql =====

-- Table singleton paramètres backup
CREATE TABLE public.backup_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  enabled boolean NOT NULL DEFAULT false,
  frequency_hours integer NOT NULL DEFAULT 24,
  retention_count integer NOT NULL DEFAULT 30,
  drive_folder_id text,
  drive_folder_name text DEFAULT 'PlugsMarket Backups',
  last_run_at timestamptz,
  last_status text,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT ALL ON public.backup_settings TO service_role;
ALTER TABLE public.backup_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "service only" ON public.backup_settings AS RESTRICTIVE FOR ALL TO public USING (false) WITH CHECK (false);

INSERT INTO public.backup_settings (enabled, frequency_hours, retention_count) VALUES (false, 24, 30);

-- Historique
CREATE TABLE public.backup_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  status text NOT NULL DEFAULT 'running',
  size_bytes bigint,
  file_name text,
  drive_file_id text,
  drive_view_link text,
  trigger text NOT NULL DEFAULT 'auto',
  error text
);

GRANT ALL ON public.backup_history TO service_role;
ALTER TABLE public.backup_history ENABLE ROW LEVEL SECURITY;
CREATE POLICY "service only hist" ON public.backup_history AS RESTRICTIVE FOR ALL TO public USING (false) WITH CHECK (false);

CREATE INDEX idx_backup_history_started ON public.backup_history (started_at DESC);

CREATE TRIGGER trg_backup_settings_updated_at
BEFORE UPDATE ON public.backup_settings
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Extensions pour cron
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

-- ===== 20260529230838_2fc5ff0e-33cf-4d6b-9d1b-fdf94eb10b35.sql =====

ALTER TABLE public.backup_settings ADD COLUMN IF NOT EXISTS cron_secret text NOT NULL DEFAULT encode(gen_random_bytes(32), 'hex');

-- ===== 20260601175000_21d3dc1e-a2d4-4c12-adbb-b08f94891410.sql =====
ALTER TABLE public.telegram_interactions
  ADD COLUMN IF NOT EXISTS photo_url text,
  ADD COLUMN IF NOT EXISTS photo_fetched_at timestamptz;

-- ===== 20260601222726_ddfadd73-1577-4768-8037-1b2c65114b17.sql =====
DROP POLICY IF EXISTS "Public read admin_widget_orders" ON public.admin_widget_orders;

CREATE POLICY "deny_select_admin_widget_orders"
ON public.admin_widget_orders
AS RESTRICTIVE
FOR SELECT
TO anon, authenticated
USING (false);

REVOKE SELECT ON public.admin_widget_orders FROM anon, authenticated;

-- ===== 20260601224111_925323e4-405a-4d53-89e4-6c261dbcf5df.sql =====
CREATE SCHEMA IF NOT EXISTS extensions;
GRANT USAGE ON SCHEMA extensions TO postgres, anon, authenticated, service_role;
DROP EXTENSION IF EXISTS pg_net;
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;

-- ===== 20260601230021_19079634-66c7-4c4f-b589-c64b76afba76.sql =====
UPDATE public.telegram_interactions
SET photo_url = NULL, photo_fetched_at = NULL
WHERE photo_url ILIKE '%api.telegram.org/file/bot%';

-- ===== 20260601232543_dcda128c-e9f1-4b50-889b-c69129aabf2b.sql =====

ALTER TABLE public.app_users
  ADD COLUMN IF NOT EXISTS last_ip text,
  ADD COLUMN IF NOT EXISTS last_ip_at timestamp with time zone;

ALTER TABLE public.telegram_interactions
  ADD COLUMN IF NOT EXISTS last_ip text,
  ADD COLUMN IF NOT EXISTS last_ip_at timestamp with time zone;

-- ===== 20260602172426_5f06f0ea-9d0b-47e5-9df4-081cfcd5abf2.sql =====
ALTER TABLE public.app_users ADD COLUMN IF NOT EXISTS last_user_agent text;
ALTER TABLE public.telegram_interactions ADD COLUMN IF NOT EXISTS last_user_agent text;

-- ===== 20260602175530_ebdb96eb-4fb2-4953-ae44-8be978f6cf0a.sql =====
CREATE TABLE public.user_session_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_key text NOT NULL,
  user_id uuid NULL,
  telegram_chat_id bigint NULL,
  ip_hash text NOT NULL,
  ua_hash text NOT NULL DEFAULT '',
  ip_encrypted text NOT NULL,
  user_agent_encrypted text NULL,
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  seen_count integer NOT NULL DEFAULT 1
);

CREATE UNIQUE INDEX user_session_history_subject_ip_ua_uniq
  ON public.user_session_history (subject_key, ip_hash, ua_hash);

CREATE INDEX user_session_history_user_id_idx
  ON public.user_session_history (user_id, last_seen_at DESC);

CREATE INDEX user_session_history_chat_id_idx
  ON public.user_session_history (telegram_chat_id, last_seen_at DESC);

GRANT ALL ON public.user_session_history TO service_role;

ALTER TABLE public.user_session_history ENABLE ROW LEVEL SECURITY;

CREATE POLICY deny_all_user_session_history
  ON public.user_session_history
  AS RESTRICTIVE
  FOR ALL
  TO anon, authenticated
  USING (false)
  WITH CHECK (false);

-- ===== 20260602184011_94c7b23b-6353-4794-9e04-06cff8854cf7.sql =====
-- Add actions for listing banned site users and unbanning them
-- This is a data-only migration, no schema changes needed

-- No SQL needed for this migration as we only add Edge Function logic
-- The app_users table already has is_banned, banned_at, ban_until, ban_reason columns
-- The telegram_interactions table already has is_banned, banned_at, ban_until, ban_reason columns

-- ===== 20260602185757_5a057350-7ed9-4696-bf2b-ebb1e0b4ba87.sql =====

CREATE TABLE IF NOT EXISTS public.banned_visitors (
  visitor_id text PRIMARY KEY,
  reason text,
  ban_until timestamptz,
  banned_at timestamptz NOT NULL DEFAULT now(),
  banned_by uuid,
  last_ip_encrypted text,
  last_user_agent_encrypted text
);

GRANT ALL ON public.banned_visitors TO service_role;

ALTER TABLE public.banned_visitors ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny all banned_visitors" ON public.banned_visitors AS RESTRICTIVE FOR ALL TO public USING (false) WITH CHECK (false);

-- ===== 20260602193339_4bf3650d-6a1c-4054-aa83-2c966325b26d.sql =====

-- Nettoyage des doublons de visiteurs anonymes dans user_session_history
-- Pour chaque (ip_hash, ua_hash), on fusionne toutes les lignes 'visitor:*' en une seule
-- avec un subject_key déterministe = 'visitor:' || sha256(ip_hash|ua_hash) (32 premiers car)

CREATE EXTENSION IF NOT EXISTS pgcrypto;

WITH visitor_groups AS (
  SELECT
    ip_hash,
    ua_hash,
    'visitor:' || substr(encode(digest(ip_hash || '|' || COALESCE(ua_hash, ''), 'sha256'), 'hex'), 1, 32) AS new_subject_key,
    MIN(first_seen_at) AS first_seen,
    MAX(last_seen_at) AS last_seen,
    SUM(COALESCE(seen_count, 1)) AS total_count,
    (ARRAY_AGG(id ORDER BY first_seen_at ASC))[1] AS keep_id,
    ARRAY_AGG(id) AS all_ids
  FROM public.user_session_history
  WHERE subject_key LIKE 'visitor:%'
  GROUP BY ip_hash, ua_hash
)
UPDATE public.user_session_history h
SET
  subject_key = vg.new_subject_key,
  first_seen_at = vg.first_seen,
  last_seen_at = vg.last_seen,
  seen_count = vg.total_count
FROM visitor_groups vg
WHERE h.id = vg.keep_id;

-- Supprimer les doublons (toutes les lignes visiteurs sauf la "keep_id")
DELETE FROM public.user_session_history h
USING (
  SELECT
    ip_hash,
    ua_hash,
    (ARRAY_AGG(id ORDER BY first_seen_at ASC))[1] AS keep_id
  FROM public.user_session_history
  WHERE subject_key LIKE 'visitor:%'
  GROUP BY ip_hash, ua_hash
) vg
WHERE h.subject_key LIKE 'visitor:%'
  AND h.ip_hash = vg.ip_hash
  AND COALESCE(h.ua_hash, '') = COALESCE(vg.ua_hash, '')
  AND h.id <> vg.keep_id;

-- ===== 20260602205236_550bdbc4-891d-4b38-9f9c-26cb8d090e21.sql =====
ALTER TABLE public.telegram_interactions ADD COLUMN IF NOT EXISTS last_message_id BIGINT;

-- ===== 20260603190632_be7f4b55-0aa3-46c2-866f-9a3b75fc5c99.sql =====

CREATE TABLE IF NOT EXISTS public.chat_members (
  subject_key text PRIMARY KEY,
  app_user_id uuid,
  telegram_chat_id bigint,
  encrypted_username text NOT NULL,
  message_count integer NOT NULL DEFAULT 0,
  first_message_at timestamptz NOT NULL DEFAULT now(),
  last_message_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS chat_members_app_user_id_idx ON public.chat_members(app_user_id) WHERE app_user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS chat_members_tg_chat_id_idx ON public.chat_members(telegram_chat_id) WHERE telegram_chat_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS chat_members_last_message_idx ON public.chat_members(last_message_at DESC);

GRANT ALL ON public.chat_members TO service_role;

ALTER TABLE public.chat_members ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_chat_members" ON public.chat_members AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

-- Backfill from existing group_messages
INSERT INTO public.chat_members (subject_key, app_user_id, telegram_chat_id, encrypted_username, message_count, first_message_at, last_message_at)
SELECT
  CASE WHEN user_id IS NOT NULL THEN 'u:' || user_id::text
       WHEN telegram_chat_id IS NOT NULL THEN 'tg:' || telegram_chat_id::text
  END AS subject_key,
  user_id,
  telegram_chat_id,
  (array_agg(encrypted_username ORDER BY created_at DESC))[1] AS encrypted_username,
  count(*) AS message_count,
  min(created_at) AS first_message_at,
  max(created_at) AS last_message_at
FROM public.group_messages
WHERE user_id IS NOT NULL OR telegram_chat_id IS NOT NULL
GROUP BY 1, user_id, telegram_chat_id
ON CONFLICT (subject_key) DO NOTHING;

-- ===== 20260604172522_96dc962a-f1bb-428c-b9cc-c72fb34e1b0b.sql =====

CREATE TABLE public.media_albums (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  description text,
  cover_bucket text,
  cover_path text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.media_albums TO service_role;
ALTER TABLE public.media_albums ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny all media_albums" ON public.media_albums AS RESTRICTIVE FOR ALL USING (false) WITH CHECK (false);

CREATE TABLE public.media_album_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  album_id uuid NOT NULL REFERENCES public.media_albums(id) ON DELETE CASCADE,
  bucket text NOT NULL,
  path text NOT NULL,
  added_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(album_id, bucket, path)
);
CREATE INDEX media_album_items_album_idx ON public.media_album_items(album_id);
GRANT ALL ON public.media_album_items TO service_role;
ALTER TABLE public.media_album_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny all media_album_items" ON public.media_album_items AS RESTRICTIVE FOR ALL USING (false) WITH CHECK (false);

CREATE TRIGGER update_media_albums_updated_at
  BEFORE UPDATE ON public.media_albums
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ===== 20260604175103_b6a8e75e-035f-47d7-b0f7-54ecbc4e1529.sql =====
CREATE TABLE public.media_metadata (
  bucket TEXT NOT NULL,
  path TEXT NOT NULL,
  title TEXT,
  description TEXT,
  tags TEXT[] NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (bucket, path)
);
GRANT ALL ON public.media_metadata TO service_role;
ALTER TABLE public.media_metadata ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny all media_metadata" ON public.media_metadata FOR ALL USING (false) WITH CHECK (false);
CREATE TRIGGER trg_media_metadata_updated BEFORE UPDATE ON public.media_metadata FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ===== 20260606130823_10bcaa5e-bd5c-4717-a15c-efd5d472b553.sql =====
ALTER TABLE public.telegram_contact_links ADD COLUMN IF NOT EXISTS platform text NOT NULL DEFAULT 'telegram';

-- ===== 20260606142430_eca0b262-40b6-4c4c-96a4-eb8c48e471bf.sql =====
ALTER TABLE public.site_settings ADD COLUMN IF NOT EXISTS meetup_ticket_enabled boolean NOT NULL DEFAULT true;

-- ===== 20260606171613_1bb55828-c9ed-4e6e-ba69-f246603b235e.sql =====

-- Referral system
ALTER TABLE public.app_users
  ADD COLUMN IF NOT EXISTS referral_code text;

-- Generate unique referral codes for existing users
UPDATE public.app_users
SET referral_code = 'ref' || substr(md5(id::text || random()::text), 1, 8)
WHERE referral_code IS NULL;

ALTER TABLE public.app_users
  ALTER COLUMN referral_code SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS app_users_referral_code_key
  ON public.app_users(referral_code);

-- Track referrer on telegram interactions (one Telegram profile = one sponsor max)
ALTER TABLE public.telegram_interactions
  ADD COLUMN IF NOT EXISTS referred_by_user_id uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS referred_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_telegram_interactions_referrer
  ON public.telegram_interactions(referred_by_user_id);

-- Default for new users
CREATE OR REPLACE FUNCTION public.set_referral_code_default()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.referral_code IS NULL OR NEW.referral_code = '' THEN
    NEW.referral_code := 'ref' || substr(md5(COALESCE(NEW.id::text, gen_random_uuid()::text) || random()::text || clock_timestamp()::text), 1, 8);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_app_users_referral_code ON public.app_users;
CREATE TRIGGER trg_app_users_referral_code
  BEFORE INSERT ON public.app_users
  FOR EACH ROW EXECUTE FUNCTION public.set_referral_code_default();

-- ===== 20260610191751_96d6387d-e5ad-49a9-b529-e0a25b733b8d.sql =====
CREATE TABLE public.discord_config (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  bot_token_encrypted TEXT,
  application_id TEXT,
  bot_username TEXT,
  bot_name TEXT,
  bot_avatar TEXT,
  is_connected BOOLEAN NOT NULL DEFAULT false,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT ALL ON public.discord_config TO service_role;

ALTER TABLE public.discord_config ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_discord_config" ON public.discord_config
  AS RESTRICTIVE FOR ALL
  TO anon, authenticated
  USING (false) WITH CHECK (false);

INSERT INTO public.discord_config (id) VALUES (1) ON CONFLICT DO NOTHING;

-- ===== 20260610211201_cad09613-1465-422e-8ffd-bdd6111911e4.sql =====

-- Extend discord_config with OAuth2 fields
ALTER TABLE public.discord_config
  ADD COLUMN IF NOT EXISTS oauth_client_id TEXT,
  ADD COLUMN IF NOT EXISTS oauth_client_secret_encrypted TEXT;

-- Verification links
CREATE TABLE public.discord_verification_links (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  token TEXT NOT NULL UNIQUE,
  label TEXT,
  guild_id TEXT NOT NULL,
  guild_name TEXT,
  role_id TEXT,
  role_name TEXT,
  max_uses INTEGER,
  uses_count INTEGER NOT NULL DEFAULT 0,
  expires_at TIMESTAMPTZ,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at TIMESTAMPTZ
);
CREATE INDEX idx_dvl_token ON public.discord_verification_links(token);
GRANT ALL ON public.discord_verification_links TO service_role;
ALTER TABLE public.discord_verification_links ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny_all_dvl" ON public.discord_verification_links AS RESTRICTIVE TO anon, authenticated USING (false) WITH CHECK (false);

-- Verified users
CREATE TABLE public.discord_verified_users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  discord_id TEXT NOT NULL UNIQUE,
  discord_username TEXT,
  discord_global_name TEXT,
  avatar TEXT,
  email TEXT,
  access_token_encrypted TEXT,
  refresh_token_encrypted TEXT,
  token_expires_at TIMESTAMPTZ,
  scopes TEXT,
  app_user_id UUID,
  first_verified_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_verified_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_dvu_discord_id ON public.discord_verified_users(discord_id);
GRANT ALL ON public.discord_verified_users TO service_role;
ALTER TABLE public.discord_verified_users ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny_all_dvu" ON public.discord_verified_users AS RESTRICTIVE TO anon, authenticated USING (false) WITH CHECK (false);

-- History of guild joins
CREATE TABLE public.discord_verification_uses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  verified_user_id UUID REFERENCES public.discord_verified_users(id) ON DELETE CASCADE,
  link_id UUID REFERENCES public.discord_verification_links(id) ON DELETE SET NULL,
  guild_id TEXT NOT NULL,
  guild_name TEXT,
  role_id TEXT,
  role_name TEXT,
  success BOOLEAN NOT NULL DEFAULT TRUE,
  error_message TEXT,
  ip TEXT,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_dvuses_user ON public.discord_verification_uses(verified_user_id);
CREATE INDEX idx_dvuses_link ON public.discord_verification_uses(link_id);
GRANT ALL ON public.discord_verification_uses TO service_role;
ALTER TABLE public.discord_verification_uses ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny_all_dvuses" ON public.discord_verification_uses AS RESTRICTIVE TO anon, authenticated USING (false) WITH CHECK (false);

-- ===== 20260610220139_4e91eecd-e5e6-4ca3-b321-2359d29de336.sql =====
ALTER TABLE public.discord_verification_links ADD COLUMN IF NOT EXISTS embed_config jsonb NOT NULL DEFAULT '{}'::jsonb;

-- ===== 20260610230933_f68786d9-15fc-41e9-96ea-50d8f6db24c5.sql =====

-- Pull jobs
CREATE TABLE public.discord_pull_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  guild_id text NOT NULL,
  guild_name text,
  role_id text,
  role_name text,
  mode text NOT NULL DEFAULT 'missing', -- 'all' | 'missing' | 'selection'
  status text NOT NULL DEFAULT 'running', -- 'running' | 'paused' | 'done' | 'cancelled' | 'failed'
  delay_ms integer NOT NULL DEFAULT 4000,
  total integer NOT NULL DEFAULT 0,
  processed integer NOT NULL DEFAULT 0,
  success_count integer NOT NULL DEFAULT 0,
  already_in_count integer NOT NULL DEFAULT 0,
  fail_count integer NOT NULL DEFAULT 0,
  skipped_count integer NOT NULL DEFAULT 0,
  created_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  finished_at timestamptz,
  last_progress_at timestamptz,
  error text
);

CREATE INDEX idx_discord_pull_jobs_guild ON public.discord_pull_jobs(guild_id, created_at DESC);

GRANT SELECT ON public.discord_pull_jobs TO authenticated;
GRANT ALL ON public.discord_pull_jobs TO service_role;
ALTER TABLE public.discord_pull_jobs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny_all_pull_jobs" ON public.discord_pull_jobs AS RESTRICTIVE FOR ALL TO public USING (false) WITH CHECK (false);

-- Pull job items
CREATE TABLE public.discord_pull_job_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id uuid NOT NULL REFERENCES public.discord_pull_jobs(id) ON DELETE CASCADE,
  verified_user_id uuid REFERENCES public.discord_verified_users(id) ON DELETE SET NULL,
  discord_id text NOT NULL,
  discord_username text,
  discord_global_name text,
  avatar text,
  status text NOT NULL DEFAULT 'pending', -- 'pending' | 'success' | 'already_in' | 'failed' | 'skipped'
  error_message text,
  processed_at timestamptz,
  position integer NOT NULL DEFAULT 0
);

CREATE INDEX idx_discord_pull_items_job ON public.discord_pull_job_items(job_id, status, position);
CREATE INDEX idx_discord_pull_items_pending ON public.discord_pull_job_items(job_id, position) WHERE status = 'pending';

GRANT SELECT ON public.discord_pull_job_items TO authenticated;
GRANT ALL ON public.discord_pull_job_items TO service_role;
ALTER TABLE public.discord_pull_job_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny_all_pull_items" ON public.discord_pull_job_items AS RESTRICTIVE FOR ALL TO public USING (false) WITH CHECK (false);

-- ===== 20260610234920_d1b5325b-5e28-443f-9db3-9b9b643b11db.sql =====

CREATE TABLE public.discord_announcements (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  name TEXT NOT NULL DEFAULT 'Nouvelle annonce',
  guild_id TEXT,
  channel_id TEXT,
  content TEXT DEFAULT '',
  embeds JSONB NOT NULL DEFAULT '[]'::jsonb,
  components JSONB NOT NULL DEFAULT '[]'::jsonb,
  schedule_enabled BOOLEAN NOT NULL DEFAULT false,
  schedule_paused BOOLEAN NOT NULL DEFAULT false,
  schedule_interval_minutes INTEGER NOT NULL DEFAULT 60,
  schedule_next_run_at TIMESTAMPTZ,
  last_sent_at TIMESTAMPTZ,
  last_message_id TEXT,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT ALL ON public.discord_announcements TO service_role;
ALTER TABLE public.discord_announcements ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny_all_discord_announcements" ON public.discord_announcements AS RESTRICTIVE FOR ALL TO public USING (false) WITH CHECK (false);

CREATE INDEX idx_discord_announcements_schedule ON public.discord_announcements(schedule_enabled, schedule_paused, schedule_next_run_at);

CREATE TRIGGER trg_discord_announcements_updated
BEFORE UPDATE ON public.discord_announcements
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TABLE public.discord_announcement_runs (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  announcement_id UUID REFERENCES public.discord_announcements(id) ON DELETE CASCADE,
  guild_id TEXT,
  channel_id TEXT,
  message_id TEXT,
  status TEXT NOT NULL,
  error TEXT,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT ALL ON public.discord_announcement_runs TO service_role;
ALTER TABLE public.discord_announcement_runs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny_all_discord_announcement_runs" ON public.discord_announcement_runs AS RESTRICTIVE FOR ALL TO public USING (false) WITH CHECK (false);

CREATE INDEX idx_discord_announcement_runs_ann ON public.discord_announcement_runs(announcement_id, sent_at DESC);

-- ===== 20260611232601_da86fecb-ef55-4f3c-ac92-cd2c71183b60.sql =====
ALTER TABLE public.telegram_welcome ADD COLUMN IF NOT EXISTS subscription_buttons jsonb NOT NULL DEFAULT '[]'::jsonb;

-- ===== 20260612002525_b18124e9-ddce-4229-95bd-ff50d8a16a85.sql =====
ALTER TABLE public.telegram_config ADD COLUMN IF NOT EXISTS site_base_url text;

-- ===== 20260612041402_27336e0f-d2af-4cb5-8507-f1ff6dfd67a0.sql =====

ALTER TABLE public.site_settings
  ADD COLUMN IF NOT EXISTS pwa_name TEXT,
  ADD COLUMN IF NOT EXISTS pwa_short_name TEXT,
  ADD COLUMN IF NOT EXISTS pwa_description TEXT,
  ADD COLUMN IF NOT EXISTS pwa_theme_color TEXT NOT NULL DEFAULT '#09090b',
  ADD COLUMN IF NOT EXISTS pwa_background_color TEXT NOT NULL DEFAULT '#09090b',
  ADD COLUMN IF NOT EXISTS pwa_display TEXT NOT NULL DEFAULT 'standalone',
  ADD COLUMN IF NOT EXISTS pwa_orientation TEXT NOT NULL DEFAULT 'portrait',
  ADD COLUMN IF NOT EXISTS pwa_categories TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS pwa_icon_maskable BOOLEAN NOT NULL DEFAULT true;

-- ===== 20260612154434_fcc2d5f6-2003-4993-83a4-63aeb7672996.sql =====

ALTER TABLE public.discord_config ADD COLUMN IF NOT EXISTS public_key text;

CREATE TABLE IF NOT EXISTS public.discord_button_actions (
  custom_id text PRIMARY KEY,
  announcement_id uuid,
  guild_id text,
  action_type text NOT NULL CHECK (action_type IN ('none','ephemeral_link','public_message','toggle_role')),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT ALL ON public.discord_button_actions TO service_role;

ALTER TABLE public.discord_button_actions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_discord_button_actions"
ON public.discord_button_actions
AS RESTRICTIVE
FOR ALL
TO public
USING (false)
WITH CHECK (false);

CREATE TRIGGER trg_discord_button_actions_updated
BEFORE UPDATE ON public.discord_button_actions
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ===== 20260612163320_e89e4821-7089-4c47-ab7f-d7aa4f6d6497.sql =====
ALTER TABLE public.discord_announcements ADD COLUMN IF NOT EXISTS last_channel_id text;

-- ===== 20260612175735_7d3bd174-8511-4834-82f0-a618bec11b8c.sql =====

CREATE TABLE public.discord_member_events_config (
  guild_id TEXT PRIMARY KEY,
  guild_name TEXT,
  enabled BOOLEAN NOT NULL DEFAULT false,
  primed BOOLEAN NOT NULL DEFAULT false,
  join_enabled BOOLEAN NOT NULL DEFAULT true,
  join_channel_id TEXT,
  join_content TEXT DEFAULT '',
  join_embeds JSONB NOT NULL DEFAULT '[]'::jsonb,
  join_components JSONB NOT NULL DEFAULT '[]'::jsonb,
  leave_enabled BOOLEAN NOT NULL DEFAULT true,
  leave_channel_id TEXT,
  leave_content TEXT DEFAULT '',
  leave_embeds JSONB NOT NULL DEFAULT '[]'::jsonb,
  leave_components JSONB NOT NULL DEFAULT '[]'::jsonb,
  last_polled_at TIMESTAMPTZ,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT ALL ON public.discord_member_events_config TO service_role;
ALTER TABLE public.discord_member_events_config ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny all members events config" ON public.discord_member_events_config AS RESTRICTIVE FOR ALL TO public USING (false) WITH CHECK (false);
CREATE TRIGGER trg_dmec_updated BEFORE UPDATE ON public.discord_member_events_config
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TABLE public.discord_member_snapshot (
  guild_id TEXT NOT NULL,
  member_id TEXT NOT NULL,
  seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (guild_id, member_id)
);
CREATE INDEX idx_dms_guild ON public.discord_member_snapshot(guild_id);
GRANT ALL ON public.discord_member_snapshot TO service_role;
ALTER TABLE public.discord_member_snapshot ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny all member snapshot" ON public.discord_member_snapshot AS RESTRICTIVE FOR ALL TO public USING (false) WITH CHECK (false);

CREATE TABLE public.discord_member_event_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  guild_id TEXT NOT NULL,
  member_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  channel_id TEXT,
  message_id TEXT,
  status TEXT NOT NULL,
  error TEXT,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_dmer_guild ON public.discord_member_event_runs(guild_id, sent_at DESC);
GRANT ALL ON public.discord_member_event_runs TO service_role;
ALTER TABLE public.discord_member_event_runs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny all member event runs" ON public.discord_member_event_runs AS RESTRICTIVE FOR ALL TO public USING (false) WITH CHECK (false);

-- ===== 20260612190657_94253418-6156-49ba-81eb-9608be94fcda.sql =====
CREATE TABLE public.discord_automod_word_filters (
  guild_id text PRIMARY KEY,
  enabled boolean NOT NULL DEFAULT false,
  words text[] NOT NULL DEFAULT '{}',
  ignored_role_ids text[] NOT NULL DEFAULT '{}',
  ignored_channel_ids text[] NOT NULL DEFAULT '{}',
  censor boolean NOT NULL DEFAULT false,
  silent boolean NOT NULL DEFAULT false,
  block_before_send boolean NOT NULL DEFAULT true,
  alert_channel_id text,
  timeout_seconds integer NOT NULL DEFAULT 0,
  custom_block_message text,
  discord_rule_id text,
  last_sync_error text,
  last_synced_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT ALL ON public.discord_automod_word_filters TO service_role;

ALTER TABLE public.discord_automod_word_filters ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_automod_filters" ON public.discord_automod_word_filters
  AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

CREATE TRIGGER trg_automod_filters_updated
  BEFORE UPDATE ON public.discord_automod_word_filters
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ===== 20260612195454_6990380e-ad39-403e-8604-dadf9d4d173b.sql =====
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

SELECT cron.unschedule(jobid)
FROM cron.job
WHERE jobname = 'discord-automod-scan-1min';

SELECT cron.schedule(
  'discord-automod-scan-1min',
  '* * * * *',
  $$
  SELECT net.http_post(
    url:='https://fjnlealojdadgtldlzyy.supabase.co/functions/v1/discord-automod-scan',
    headers:='{"Content-Type":"application/json","apikey":"***REMOVED-OLD-ANON-KEY***"}'::jsonb,
    body:='{}'::jsonb
  );
  $$
);

-- ===== 20260612200548_30bf9217-02d5-4ff7-809b-64443e327eef.sql =====

ALTER TABLE public.discord_automod_word_filters
  ADD COLUMN IF NOT EXISTS timeout_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS kick_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS ban_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS ban_seconds integer NOT NULL DEFAULT 0;

-- Backfill timeout_enabled from legacy timeout_seconds
UPDATE public.discord_automod_word_filters
  SET timeout_enabled = true
  WHERE timeout_seconds > 0 AND timeout_enabled = false;

CREATE TABLE IF NOT EXISTS public.discord_pending_unbans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  guild_id text NOT NULL,
  user_id text NOT NULL,
  unban_at timestamptz NOT NULL,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT ALL ON public.discord_pending_unbans TO service_role;
ALTER TABLE public.discord_pending_unbans ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny_all_pending_unbans" ON public.discord_pending_unbans
  AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

CREATE INDEX IF NOT EXISTS idx_pending_unbans_due ON public.discord_pending_unbans(unban_at);
CREATE UNIQUE INDEX IF NOT EXISTS uq_pending_unbans_guild_user ON public.discord_pending_unbans(guild_id, user_id);

-- ===== 20260612204508_5ade18dc-aac5-4377-bb24-8383e7fbd238.sql =====
ALTER TABLE public.discord_member_snapshot ADD COLUMN IF NOT EXISTS username text, ADD COLUMN IF NOT EXISTS global_name text;

-- ===== 20260612210140_15dbaeba-4d2f-4c7d-b8ca-3cfcb0ff10a7.sql =====

CREATE TABLE public.discord_automod_link_filters (
  guild_id text PRIMARY KEY,
  enabled boolean NOT NULL DEFAULT false,
  allowed_links text[] NOT NULL DEFAULT '{}'::text[],
  ignored_role_ids text[] NOT NULL DEFAULT '{}'::text[],
  ignored_channel_ids text[] NOT NULL DEFAULT '{}'::text[],
  censor boolean NOT NULL DEFAULT false,
  silent boolean NOT NULL DEFAULT false,
  block_before_send boolean NOT NULL DEFAULT true,
  alert_channel_id text,
  timeout_enabled boolean NOT NULL DEFAULT false,
  timeout_seconds integer NOT NULL DEFAULT 0,
  kick_enabled boolean NOT NULL DEFAULT false,
  ban_enabled boolean NOT NULL DEFAULT false,
  ban_seconds integer NOT NULL DEFAULT 0,
  custom_block_message text,
  discord_rule_id text,
  last_sync_error text,
  last_synced_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT ALL ON public.discord_automod_link_filters TO service_role;

ALTER TABLE public.discord_automod_link_filters ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_automod_link_filters"
  ON public.discord_automod_link_filters
  AS RESTRICTIVE
  TO anon, authenticated
  USING (false)
  WITH CHECK (false);

CREATE TRIGGER trg_automod_link_filters_updated
  BEFORE UPDATE ON public.discord_automod_link_filters
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ===== 20260612212214_2dac890c-37df-4d03-8261-0cd94606b736.sql =====

CREATE TABLE public.discord_automod_invite_filters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  guild_id text NOT NULL UNIQUE,
  enabled boolean NOT NULL DEFAULT false,
  allowed_invites text[] NOT NULL DEFAULT '{}',
  allowed_guild_ids text[] NOT NULL DEFAULT '{}',
  ignored_role_ids text[] NOT NULL DEFAULT '{}',
  ignored_channel_ids text[] NOT NULL DEFAULT '{}',
  censor boolean NOT NULL DEFAULT false,
  silent boolean NOT NULL DEFAULT false,
  block_before_send boolean NOT NULL DEFAULT true,
  alert_channel_id text,
  timeout_enabled boolean NOT NULL DEFAULT false,
  timeout_seconds integer NOT NULL DEFAULT 600,
  kick_enabled boolean NOT NULL DEFAULT false,
  ban_enabled boolean NOT NULL DEFAULT false,
  ban_seconds integer NOT NULL DEFAULT 0,
  custom_block_message text,
  discord_rule_id text,
  last_synced_at timestamptz,
  last_sync_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT ALL ON public.discord_automod_invite_filters TO service_role;

ALTER TABLE public.discord_automod_invite_filters ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny all client access"
  ON public.discord_automod_invite_filters
  AS RESTRICTIVE
  FOR ALL
  USING (false)
  WITH CHECK (false);

CREATE TRIGGER update_discord_automod_invite_filters_updated_at
  BEFORE UPDATE ON public.discord_automod_invite_filters
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ===== 20260612213518_b436a656-fbbe-43b4-9e99-5738eb7e92ed.sql =====
CREATE TABLE public.discord_automod_spam_filters (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  guild_id TEXT NOT NULL UNIQUE,
  enabled BOOLEAN NOT NULL DEFAULT false,
  interval_seconds INTEGER NOT NULL DEFAULT 5,
  message_limit INTEGER NOT NULL DEFAULT 5,
  ignored_role_ids TEXT[] NOT NULL DEFAULT '{}',
  ignored_channel_ids TEXT[] NOT NULL DEFAULT '{}',
  alert_channel_id TEXT,
  censor BOOLEAN NOT NULL DEFAULT false,
  silent BOOLEAN NOT NULL DEFAULT false,
  timeout_enabled BOOLEAN NOT NULL DEFAULT true,
  timeout_seconds INTEGER NOT NULL DEFAULT 600,
  kick_enabled BOOLEAN NOT NULL DEFAULT false,
  ban_enabled BOOLEAN NOT NULL DEFAULT false,
  ban_seconds INTEGER NOT NULL DEFAULT 0,
  delete_messages BOOLEAN NOT NULL DEFAULT true,
  custom_block_message TEXT,
  last_sync_error TEXT,
  last_synced_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT ALL ON public.discord_automod_spam_filters TO service_role;
ALTER TABLE public.discord_automod_spam_filters ENABLE ROW LEVEL SECURITY;
CREATE POLICY "service role only" ON public.discord_automod_spam_filters FOR ALL USING (false) WITH CHECK (false);
CREATE TRIGGER update_discord_automod_spam_filters_updated_at BEFORE UPDATE ON public.discord_automod_spam_filters FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TABLE public.discord_automod_spam_seen (
  guild_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  message_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (guild_id, user_id, message_id)
);
CREATE INDEX idx_automod_spam_seen_lookup ON public.discord_automod_spam_seen (guild_id, user_id, created_at DESC);
GRANT ALL ON public.discord_automod_spam_seen TO service_role;
ALTER TABLE public.discord_automod_spam_seen ENABLE ROW LEVEL SECURITY;
CREATE POLICY "service role only" ON public.discord_automod_spam_seen FOR ALL USING (false) WITH CHECK (false);

-- ===== 20260612214459_faf1653e-3d94-4316-bd11-5aa32ab0e5aa.sql =====
CREATE TABLE public.discord_automod_mention_filters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  guild_id text NOT NULL UNIQUE,
  enabled boolean NOT NULL DEFAULT false,
  block_everyone boolean NOT NULL DEFAULT true,
  block_here boolean NOT NULL DEFAULT true,
  blocked_role_ids text[] NOT NULL DEFAULT '{}',
  ignored_role_ids text[] NOT NULL DEFAULT '{}',
  ignored_channel_ids text[] NOT NULL DEFAULT '{}',
  alert_channel_id text,
  censor boolean NOT NULL DEFAULT false,
  silent boolean NOT NULL DEFAULT false,
  timeout_enabled boolean NOT NULL DEFAULT true,
  timeout_seconds integer NOT NULL DEFAULT 600,
  kick_enabled boolean NOT NULL DEFAULT false,
  ban_enabled boolean NOT NULL DEFAULT false,
  ban_seconds integer NOT NULL DEFAULT 0,
  delete_messages boolean NOT NULL DEFAULT true,
  custom_block_message text,
  discord_rule_id text,
  last_synced_at timestamptz,
  last_sync_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT ALL ON public.discord_automod_mention_filters TO service_role;

ALTER TABLE public.discord_automod_mention_filters ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny all to anon and authenticated"
  ON public.discord_automod_mention_filters
  AS RESTRICTIVE
  FOR ALL
  TO anon, authenticated
  USING (false)
  WITH CHECK (false);

CREATE TRIGGER update_discord_automod_mention_filters_updated_at
  BEFORE UPDATE ON public.discord_automod_mention_filters
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ===== 20260612222516_9050354a-be90-4c83-9582-5bf299a6f0ba.sql =====

-- Panels
CREATE TABLE public.discord_ticket_panels (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  name TEXT NOT NULL DEFAULT 'Nouveau panneau',
  guild_id TEXT NOT NULL,
  channel_id TEXT,
  category_id TEXT,
  log_channel_id TEXT,
  title TEXT NOT NULL DEFAULT 'Support',
  description TEXT NOT NULL DEFAULT 'Cliquez sur un bouton pour ouvrir un ticket.',
  color INTEGER NOT NULL DEFAULT 5793266,
  message_id TEXT,
  last_published_at TIMESTAMPTZ,
  last_error TEXT,
  enabled BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT ALL ON public.discord_ticket_panels TO service_role;
ALTER TABLE public.discord_ticket_panels ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny_all_discord_ticket_panels" ON public.discord_ticket_panels AS RESTRICTIVE FOR ALL TO public USING (false) WITH CHECK (false);
CREATE TRIGGER trg_discord_ticket_panels_updated BEFORE UPDATE ON public.discord_ticket_panels FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Buttons
CREATE TABLE public.discord_ticket_buttons (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  panel_id UUID NOT NULL REFERENCES public.discord_ticket_panels(id) ON DELETE CASCADE,
  position INTEGER NOT NULL DEFAULT 0,
  label TEXT NOT NULL DEFAULT 'Ouvrir un ticket',
  emoji TEXT,
  style INTEGER NOT NULL DEFAULT 1, -- 1 primary, 2 secondary, 3 success, 4 danger
  allowed_role_ids TEXT[] NOT NULL DEFAULT '{}',
  channel_prefix TEXT NOT NULL DEFAULT 'ticket-',
  welcome_message TEXT NOT NULL DEFAULT 'Bonjour {user}, merci d''avoir ouvert un ticket. Un membre du staff vous répondra rapidement.',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT ALL ON public.discord_ticket_buttons TO service_role;
ALTER TABLE public.discord_ticket_buttons ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny_all_discord_ticket_buttons" ON public.discord_ticket_buttons AS RESTRICTIVE FOR ALL TO public USING (false) WITH CHECK (false);
CREATE INDEX idx_ticket_buttons_panel ON public.discord_ticket_buttons(panel_id);
CREATE TRIGGER trg_discord_ticket_buttons_updated BEFORE UPDATE ON public.discord_ticket_buttons FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Tickets
CREATE TABLE public.discord_tickets (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  panel_id UUID REFERENCES public.discord_ticket_panels(id) ON DELETE SET NULL,
  button_id UUID REFERENCES public.discord_ticket_buttons(id) ON DELETE SET NULL,
  panel_name TEXT,
  button_label TEXT,
  guild_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  channel_name TEXT,
  creator_discord_id TEXT NOT NULL,
  creator_username TEXT,
  creator_avatar_url TEXT,
  status TEXT NOT NULL DEFAULT 'open',
  opened_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  closed_at TIMESTAMPTZ,
  closed_by_discord_id TEXT,
  closed_by_username TEXT,
  pinned_message_id TEXT,
  last_synced_message_id TEXT,
  last_synced_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT ALL ON public.discord_tickets TO service_role;
ALTER TABLE public.discord_tickets ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny_all_discord_tickets" ON public.discord_tickets AS RESTRICTIVE FOR ALL TO public USING (false) WITH CHECK (false);
CREATE INDEX idx_tickets_panel ON public.discord_tickets(panel_id);
CREATE INDEX idx_tickets_status ON public.discord_tickets(status);
CREATE INDEX idx_tickets_channel ON public.discord_tickets(channel_id);
CREATE TRIGGER trg_discord_tickets_updated BEFORE UPDATE ON public.discord_tickets FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Messages (transcript)
CREATE TABLE public.discord_ticket_messages (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  ticket_id UUID NOT NULL REFERENCES public.discord_tickets(id) ON DELETE CASCADE,
  discord_message_id TEXT NOT NULL,
  author_discord_id TEXT,
  author_username TEXT,
  author_avatar_url TEXT,
  author_is_bot BOOLEAN NOT NULL DEFAULT false,
  content TEXT,
  attachments JSONB NOT NULL DEFAULT '[]',
  embeds JSONB NOT NULL DEFAULT '[]',
  message_created_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT ALL ON public.discord_ticket_messages TO service_role;
ALTER TABLE public.discord_ticket_messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny_all_discord_ticket_messages" ON public.discord_ticket_messages AS RESTRICTIVE FOR ALL TO public USING (false) WITH CHECK (false);
CREATE UNIQUE INDEX idx_ticket_messages_unique ON public.discord_ticket_messages(ticket_id, discord_message_id);
CREATE INDEX idx_ticket_messages_ticket ON public.discord_ticket_messages(ticket_id, message_created_at);

-- ===== 20260612231309_c835246a-6d31-4a59-9f7d-5f3c6eafc77e.sql =====
ALTER TABLE public.discord_ticket_buttons ADD COLUMN IF NOT EXISTS required_role_ids TEXT[] NOT NULL DEFAULT '{}';

-- ===== 20260613092056_d81079dd-388d-4884-8297-9d807ee2a5ef.sql =====

CREATE TABLE public.discord_voice_hubs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  guild_id TEXT NOT NULL UNIQUE,
  guild_name TEXT,
  enabled BOOLEAN NOT NULL DEFAULT false,
  hub_channel_id TEXT,
  category_id TEXT,
  default_name_template TEXT NOT NULL DEFAULT '🔊 Salon de {username}',
  default_user_limit INT NOT NULL DEFAULT 0,
  default_bitrate INT NOT NULL DEFAULT 64000,
  allow_rename BOOLEAN NOT NULL DEFAULT true,
  allow_limit_change BOOLEAN NOT NULL DEFAULT true,
  allow_lock BOOLEAN NOT NULL DEFAULT true,
  allow_kick BOOLEAN NOT NULL DEFAULT true,
  delete_when_empty BOOLEAN NOT NULL DEFAULT true,
  webhook_secret TEXT NOT NULL DEFAULT encode(gen_random_bytes(24), 'hex'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT ALL ON public.discord_voice_hubs TO service_role;
ALTER TABLE public.discord_voice_hubs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "voice_hubs_service_only" ON public.discord_voice_hubs AS RESTRICTIVE FOR ALL USING (false) WITH CHECK (false);

CREATE TRIGGER discord_voice_hubs_updated_at
  BEFORE UPDATE ON public.discord_voice_hubs
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TABLE public.discord_voice_temp_channels (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  guild_id TEXT NOT NULL,
  hub_id UUID REFERENCES public.discord_voice_hubs(id) ON DELETE SET NULL,
  channel_id TEXT NOT NULL UNIQUE,
  channel_name TEXT,
  owner_discord_id TEXT NOT NULL,
  owner_username TEXT,
  locked BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT ALL ON public.discord_voice_temp_channels TO service_role;
ALTER TABLE public.discord_voice_temp_channels ENABLE ROW LEVEL SECURITY;
CREATE POLICY "voice_temp_service_only" ON public.discord_voice_temp_channels AS RESTRICTIVE FOR ALL USING (false) WITH CHECK (false);

CREATE INDEX idx_voice_temp_guild ON public.discord_voice_temp_channels(guild_id);
CREATE INDEX idx_voice_temp_owner ON public.discord_voice_temp_channels(owner_discord_id);

-- ===== 20260613101112_9a8f0e8d-abc6-4b0d-8a56-86a29f7bd37e.sql =====
CREATE TABLE public.discord_stats_channels (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  guild_id TEXT NOT NULL,
  guild_name TEXT,
  channel_id TEXT NOT NULL,
  channel_type TEXT NOT NULL CHECK (channel_type IN ('voice','text','category','stage')),
  stat_type TEXT NOT NULL CHECK (stat_type IN ('members_total','online','boosts','role_count','channel_count')),
  name_template TEXT NOT NULL DEFAULT '{count} membres',
  parent_id TEXT,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  last_rendered_name TEXT,
  last_value BIGINT,
  last_updated_at TIMESTAMPTZ,
  last_error TEXT,
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_discord_stats_channels_guild ON public.discord_stats_channels(guild_id);
CREATE UNIQUE INDEX idx_discord_stats_channels_channel ON public.discord_stats_channels(channel_id);

GRANT ALL ON public.discord_stats_channels TO service_role;

ALTER TABLE public.discord_stats_channels ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny all to anon/auth on discord_stats_channels"
ON public.discord_stats_channels AS RESTRICTIVE FOR ALL
TO anon, authenticated USING (false) WITH CHECK (false);

CREATE TRIGGER trg_discord_stats_channels_updated_at
BEFORE UPDATE ON public.discord_stats_channels
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ===== 20260614104650_db0c03a9-aeae-470c-87ae-8c63585533be.sql =====

CREATE TABLE IF NOT EXISTS public.telegram_broadcast_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bot_target text NOT NULL DEFAULT 'main',
  total integer NOT NULL DEFAULT 0,
  sent integer NOT NULL DEFAULT 0,
  failed integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'running',
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);

GRANT ALL ON public.telegram_broadcast_jobs TO service_role;

ALTER TABLE public.telegram_broadcast_jobs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "service role only" ON public.telegram_broadcast_jobs
  AS RESTRICTIVE FOR ALL TO public USING (false) WITH CHECK (false);

-- ===== 20260614105242_09c10598-7ddd-40ff-b24d-571b5bbf4a21.sql =====

ALTER TABLE public.telegram_broadcast_jobs
  ADD COLUMN IF NOT EXISTS message_text text,
  ADD COLUMN IF NOT EXISTS buttons jsonb DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS media_count integer NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_telegram_broadcast_jobs_created_at
  ON public.telegram_broadcast_jobs (created_at DESC);

-- ===== 20260614111348_e8184ff5-b0c4-4c10-8247-a9b03b11a77f.sql =====
ALTER TABLE public.discord_verification_uses RENAME COLUMN ip TO ip_encrypted;
UPDATE public.discord_verification_uses SET ip_encrypted = NULL WHERE ip_encrypted IS NOT NULL;

-- ===== 20260614183840_65e9ee49-b69c-41e2-92c9-d5a6538d1175.sql =====
CREATE TABLE IF NOT EXISTS public.meetup_order_forms (
  product_type text PRIMARY KEY,
  title text NOT NULL DEFAULT '',
  form_fields jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_active boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.meetup_order_forms TO anon, authenticated;
GRANT ALL ON public.meetup_order_forms TO service_role;

ALTER TABLE public.meetup_order_forms ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Forms readable by everyone" ON public.meetup_order_forms;
CREATE POLICY "Forms readable by everyone"
  ON public.meetup_order_forms
  FOR SELECT
  TO anon, authenticated
  USING (true);

-- ===== 20260614184900_6677e5e5-f3de-4067-9679-0ce06a67375e.sql =====
GRANT ALL ON public.meetup_order_forms TO service_role;
GRANT SELECT ON public.meetup_order_forms TO anon, authenticated;

INSERT INTO public.meetup_order_forms (product_type, title, form_fields, is_active, updated_at)
VALUES (
  'LIVRAISON',
  'Informations LIVRAISON',
  '[
    {"id":"f_creneau","label":"CRENAUX HORRAIRE ?","placeholder":"17h / 20h","type":"text","required":true},
    {"id":"f_tel","label":"NUM DE TEL","placeholder":"0606060606","type":"text","required":true},
    {"id":"f_adresse","label":"ADRESSE COMPLETE","placeholder":"10 rue albert, 47000 agen","type":"text","required":true}
  ]'::jsonb,
  true,
  now()
)
ON CONFLICT (product_type) DO UPDATE
SET title = EXCLUDED.title,
    form_fields = EXCLUDED.form_fields,
    is_active = EXCLUDED.is_active,
    updated_at = now();

-- ===== 20260616155303_89595503-c3b5-4077-a3a8-eff77696140b.sql =====
CREATE TABLE public.telegram_media_file_ids (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  bot_token_hash text NOT NULL,
  bucket text NOT NULL,
  path text NOT NULL,
  media_type text NOT NULL CHECK (media_type IN ('photo','video','document')),
  file_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (bot_token_hash, bucket, path, media_type)
);

CREATE INDEX telegram_media_file_ids_lookup_idx ON public.telegram_media_file_ids(bot_token_hash, bucket, path);

GRANT ALL ON public.telegram_media_file_ids TO service_role;

ALTER TABLE public.telegram_media_file_ids ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny all telegram_media_file_ids" ON public.telegram_media_file_ids
  AS RESTRICTIVE FOR ALL USING (false) WITH CHECK (false);

CREATE TRIGGER trg_telegram_media_file_ids_updated
  BEFORE UPDATE ON public.telegram_media_file_ids
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ===== 20260616202125_faf6f750-3def-46bf-ab8f-545e29a7962f.sql =====

-- BTC
CREATE OR REPLACE FUNCTION public.confirm_btc_invoice(
  p_invoice_id uuid,
  p_txid text,
  p_confirmations int,
  p_amount_eur numeric
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_inv public.invoices%ROWTYPE;
  v_new_balance numeric;
BEGIN
  SELECT * INTO v_inv FROM public.invoices WHERE id = p_invoice_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('result','not_found');
  END IF;
  IF v_inv.status = 'confirmed' THEN
    RETURN jsonb_build_object('result','already_confirmed','user_id',v_inv.user_id,'pending_order_id',v_inv.pending_order_id,'amount_eur',v_inv.amount_eur);
  END IF;
  IF v_inv.status NOT IN ('pending','detected') THEN
    RETURN jsonb_build_object('result','invalid_state','status',v_inv.status);
  END IF;

  UPDATE public.invoices
    SET status='confirmed', txid=p_txid, confirmations=p_confirmations,
        confirmed_at=now(), amount_eur=p_amount_eur
    WHERE id=p_invoice_id;

  IF v_inv.pending_order_id IS NOT NULL THEN
    UPDATE public.orders SET status='payee'
      WHERE id=v_inv.pending_order_id AND status='en_attente';
    RETURN jsonb_build_object('result','order_paid','user_id',v_inv.user_id,'pending_order_id',v_inv.pending_order_id,'amount_eur',p_amount_eur);
  ELSE
    UPDATE public.app_users SET balance_eur = balance_eur + p_amount_eur
      WHERE id=v_inv.user_id
      RETURNING balance_eur INTO v_new_balance;
    RETURN jsonb_build_object('result','wallet_credited','user_id',v_inv.user_id,'amount_eur',p_amount_eur,'new_balance',v_new_balance);
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.confirm_btc_invoice(uuid,text,int,numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_btc_invoice(uuid,text,int,numeric) TO service_role;

-- ETH
CREATE OR REPLACE FUNCTION public.confirm_eth_invoice(
  p_invoice_id uuid,
  p_txid text,
  p_confirmations int,
  p_amount_eur numeric
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_inv public.eth_invoices%ROWTYPE;
  v_new_balance numeric;
BEGIN
  SELECT * INTO v_inv FROM public.eth_invoices WHERE id = p_invoice_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('result','not_found');
  END IF;
  IF v_inv.status = 'confirmed' THEN
    RETURN jsonb_build_object('result','already_confirmed','user_id',v_inv.user_id,'pending_order_id',v_inv.pending_order_id,'amount_eur',v_inv.amount_eur);
  END IF;
  IF v_inv.status NOT IN ('pending','detected') THEN
    RETURN jsonb_build_object('result','invalid_state','status',v_inv.status);
  END IF;

  UPDATE public.eth_invoices
    SET status='confirmed', txid=p_txid, confirmations=p_confirmations,
        confirmed_at=now(), amount_eur=p_amount_eur
    WHERE id=p_invoice_id;

  IF v_inv.pending_order_id IS NOT NULL THEN
    UPDATE public.orders SET status='payee'
      WHERE id=v_inv.pending_order_id AND status='en_attente';
    RETURN jsonb_build_object('result','order_paid','user_id',v_inv.user_id,'pending_order_id',v_inv.pending_order_id,'amount_eur',p_amount_eur);
  ELSE
    UPDATE public.app_users SET balance_eur = balance_eur + p_amount_eur
      WHERE id=v_inv.user_id
      RETURNING balance_eur INTO v_new_balance;
    RETURN jsonb_build_object('result','wallet_credited','user_id',v_inv.user_id,'amount_eur',p_amount_eur,'new_balance',v_new_balance);
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.confirm_eth_invoice(uuid,text,int,numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_eth_invoice(uuid,text,int,numeric) TO service_role;

-- LTC
CREATE OR REPLACE FUNCTION public.confirm_ltc_invoice(
  p_invoice_id uuid,
  p_txid text,
  p_confirmations int,
  p_amount_eur numeric
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_inv public.ltc_invoices%ROWTYPE;
  v_new_balance numeric;
BEGIN
  SELECT * INTO v_inv FROM public.ltc_invoices WHERE id = p_invoice_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('result','not_found');
  END IF;
  IF v_inv.status = 'confirmed' THEN
    RETURN jsonb_build_object('result','already_confirmed','user_id',v_inv.user_id,'pending_order_id',v_inv.pending_order_id,'amount_eur',v_inv.amount_eur);
  END IF;
  IF v_inv.status NOT IN ('pending','detected') THEN
    RETURN jsonb_build_object('result','invalid_state','status',v_inv.status);
  END IF;

  UPDATE public.ltc_invoices
    SET status='confirmed', txid=p_txid, confirmations=p_confirmations,
        confirmed_at=now(), amount_eur=p_amount_eur
    WHERE id=p_invoice_id;

  IF v_inv.pending_order_id IS NOT NULL THEN
    UPDATE public.orders SET status='payee'
      WHERE id=v_inv.pending_order_id AND status='en_attente';
    RETURN jsonb_build_object('result','order_paid','user_id',v_inv.user_id,'pending_order_id',v_inv.pending_order_id,'amount_eur',p_amount_eur);
  ELSE
    UPDATE public.app_users SET balance_eur = balance_eur + p_amount_eur
      WHERE id=v_inv.user_id
      RETURNING balance_eur INTO v_new_balance;
    RETURN jsonb_build_object('result','wallet_credited','user_id',v_inv.user_id,'amount_eur',p_amount_eur,'new_balance',v_new_balance);
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.confirm_ltc_invoice(uuid,text,int,numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_ltc_invoice(uuid,text,int,numeric) TO service_role;

-- ===== 20260616215123_ca799f19-5cc7-42f5-b5bb-e761ac45a37f.sql =====

ALTER TABLE public.discord_verified_users
  ADD COLUMN IF NOT EXISTS last_ip text,
  ADD COLUMN IF NOT EXISTS last_ip_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_user_agent text,
  ADD COLUMN IF NOT EXISTS last_accept_language text,
  ADD COLUMN IF NOT EXISTS last_country text;

ALTER TABLE public.discord_verification_uses
  ADD COLUMN IF NOT EXISTS user_agent text,
  ADD COLUMN IF NOT EXISTS accept_language text,
  ADD COLUMN IF NOT EXISTS country text;

-- ===== 20260616221751_0f85fab1-5cf1-4f7f-9e2d-9d0ef6943fec.sql =====
-- 1) Toggle "lien de vérification de connexion application"
ALTER TABLE public.discord_verification_links
  ADD COLUMN IF NOT EXISTS is_login_verifier boolean NOT NULL DEFAULT false;

-- 2) Unicité : un compte Discord ne peut être lié qu'à un seul utilisateur app
CREATE UNIQUE INDEX IF NOT EXISTS uniq_dvu_app_user_id
  ON public.discord_verified_users(app_user_id)
  WHERE app_user_id IS NOT NULL;

-- 3) Table d'intentions de liaison Discord ↔ compte app (one-shot, 15 min)
CREATE TABLE IF NOT EXISTS public.discord_link_intents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  app_user_id uuid NOT NULL,
  link_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '15 minutes'),
  consumed_at timestamptz
);
GRANT ALL ON public.discord_link_intents TO service_role;
ALTER TABLE public.discord_link_intents ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "deny_all_dli" ON public.discord_link_intents;
CREATE POLICY "deny_all_dli" ON public.discord_link_intents
  AS RESTRICTIVE TO anon, authenticated
  USING (false) WITH CHECK (false);
CREATE INDEX IF NOT EXISTS idx_dli_expires ON public.discord_link_intents(expires_at);

-- ===== 20260616224608_6dd70e79-06c6-4253-a99f-3b6962410905.sql =====
ALTER TABLE public.discord_link_intents
  ADD COLUMN IF NOT EXISTS session_token_hash text,
  ADD COLUMN IF NOT EXISTS pending_discord_id text,
  ADD COLUMN IF NOT EXISTS pending_payload jsonb,
  ADD COLUMN IF NOT EXISTS pending_at timestamptz;

-- ===== 20260616231034_8cf2f90f-9f9f-4aaa-81b5-2b6bc8866f95.sql =====
ALTER TABLE public.discord_verified_users
  ADD COLUMN IF NOT EXISTS is_banned boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS ban_reason text,
  ADD COLUMN IF NOT EXISTS ban_until timestamptz,
  ADD COLUMN IF NOT EXISTS banned_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_dvu_is_banned ON public.discord_verified_users (is_banned) WHERE is_banned = true;

-- ===== 20260616235737_e9770e0b-2ce3-4967-95b0-b74a9a9503de.sql =====
CREATE TABLE IF NOT EXISTS public.discord_login_states (
  state text PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON public.discord_login_states FROM PUBLIC;
REVOKE ALL ON public.discord_login_states FROM anon;
REVOKE ALL ON public.discord_login_states FROM authenticated;
GRANT ALL ON public.discord_login_states TO service_role;
ALTER TABLE public.discord_login_states ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny_all_anon_authenticated"
  ON public.discord_login_states
  AS RESTRICTIVE
  FOR ALL
  TO anon, authenticated
  USING (false)
  WITH CHECK (false);
CREATE INDEX IF NOT EXISTS idx_discord_login_states_created_at
  ON public.discord_login_states (created_at);

-- ===== 20260617013931_2d9ca1b3-9ec9-42b8-a671-42640e9f10aa.sql =====

CREATE TABLE IF NOT EXISTS public.discord_changelog_config (
  id smallint PRIMARY KEY DEFAULT 1,
  enabled boolean NOT NULL DEFAULT false,
  guild_id text,
  channel_id text,
  channel_type integer,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT discord_changelog_config_single CHECK (id = 1)
);
GRANT ALL ON public.discord_changelog_config TO service_role;
ALTER TABLE public.discord_changelog_config ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny all" ON public.discord_changelog_config AS RESTRICTIVE FOR ALL TO public USING (false) WITH CHECK (false);

INSERT INTO public.discord_changelog_config (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.discord_changelog_posts (
  version text PRIMARY KEY,
  message_id text,
  channel_id text,
  posted_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.discord_changelog_posts TO service_role;
ALTER TABLE public.discord_changelog_posts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny all" ON public.discord_changelog_posts AS RESTRICTIVE FOR ALL TO public USING (false) WITH CHECK (false);

-- ===== 20260617015841_1c1b1ccb-ceb5-4a68-83da-a6de33afba24.sql =====

CREATE TABLE IF NOT EXISTS public.discord_product_autopost_config (
  id smallint PRIMARY KEY DEFAULT 1,
  enabled boolean NOT NULL DEFAULT false,
  guild_id text,
  channel_id text,
  channel_type integer,
  support_button_id uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT discord_product_autopost_config_single CHECK (id = 1)
);
GRANT ALL ON public.discord_product_autopost_config TO service_role;
ALTER TABLE public.discord_product_autopost_config ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny all" ON public.discord_product_autopost_config AS RESTRICTIVE FOR ALL TO public USING (false) WITH CHECK (false);

INSERT INTO public.discord_product_autopost_config (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.discord_product_autopost_posts (
  product_id uuid PRIMARY KEY,
  message_id text,
  channel_id text,
  posted_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.discord_product_autopost_posts TO service_role;
ALTER TABLE public.discord_product_autopost_posts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny all" ON public.discord_product_autopost_posts AS RESTRICTIVE FOR ALL TO public USING (false) WITH CHECK (false);

-- ===== 20260617184814_e6836466-bcbe-4b94-b3d6-2edf9f230d9a.sql =====
-- =====================================================================
-- SAFETY-NET: ensure all Discord-related tables exist on every remix.
-- Fully idempotent. Safe to re-run.
-- =====================================================================

-- 1. discord_config (singleton row id = 1) -----------------------------
CREATE TABLE IF NOT EXISTS public.discord_config (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  bot_token_encrypted TEXT,
  application_id TEXT,
  bot_username TEXT,
  bot_name TEXT,
  bot_avatar TEXT,
  is_connected BOOLEAN NOT NULL DEFAULT false,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.discord_config ADD COLUMN IF NOT EXISTS oauth_client_id TEXT;
ALTER TABLE public.discord_config ADD COLUMN IF NOT EXISTS oauth_client_secret_encrypted TEXT;
ALTER TABLE public.discord_config ADD COLUMN IF NOT EXISTS public_key TEXT;

GRANT ALL ON public.discord_config TO service_role;
ALTER TABLE public.discord_config ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "deny_all_discord_config" ON public.discord_config;
CREATE POLICY "deny_all_discord_config" ON public.discord_config
  AS RESTRICTIVE TO anon, authenticated
  USING (false) WITH CHECK (false);

INSERT INTO public.discord_config (id) VALUES (1) ON CONFLICT DO NOTHING;

-- 2. discord_verification_links --------------------------------------
CREATE TABLE IF NOT EXISTS public.discord_verification_links (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  token TEXT NOT NULL UNIQUE,
  label TEXT,
  guild_id TEXT NOT NULL,
  guild_name TEXT,
  role_id TEXT,
  role_name TEXT,
  max_uses INTEGER,
  uses_count INTEGER NOT NULL DEFAULT 0,
  expires_at TIMESTAMPTZ,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at TIMESTAMPTZ
);

ALTER TABLE public.discord_verification_links
  ADD COLUMN IF NOT EXISTS embed_config JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.discord_verification_links
  ADD COLUMN IF NOT EXISTS is_login_verifier BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS idx_dvl_token ON public.discord_verification_links(token);

GRANT ALL ON public.discord_verification_links TO service_role;
ALTER TABLE public.discord_verification_links ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "deny_all_dvl" ON public.discord_verification_links;
CREATE POLICY "deny_all_dvl" ON public.discord_verification_links
  AS RESTRICTIVE TO anon, authenticated
  USING (false) WITH CHECK (false);

-- 3. discord_verification_uses ---------------------------------------
CREATE TABLE IF NOT EXISTS public.discord_verification_uses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  verified_user_id UUID,
  link_id UUID REFERENCES public.discord_verification_links(id) ON DELETE SET NULL,
  guild_id TEXT NOT NULL,
  guild_name TEXT,
  role_id TEXT,
  role_name TEXT,
  success BOOLEAN NOT NULL DEFAULT true,
  error_message TEXT,
  ip_encrypted TEXT,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  user_agent TEXT,
  accept_language TEXT,
  country TEXT
);

CREATE INDEX IF NOT EXISTS idx_dvuses_link ON public.discord_verification_uses(link_id);
CREATE INDEX IF NOT EXISTS idx_dvuses_user ON public.discord_verification_uses(verified_user_id);

GRANT ALL ON public.discord_verification_uses TO service_role;
ALTER TABLE public.discord_verification_uses ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "deny_all_dvuses" ON public.discord_verification_uses;
CREATE POLICY "deny_all_dvuses" ON public.discord_verification_uses
  AS RESTRICTIVE TO anon, authenticated
  USING (false) WITH CHECK (false);

-- 4. discord_login_states (OAuth login state cache) ------------------
CREATE TABLE IF NOT EXISTS public.discord_login_states (
  state TEXT PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT ALL ON public.discord_login_states TO service_role;
ALTER TABLE public.discord_login_states ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "deny_all_dls" ON public.discord_login_states;
CREATE POLICY "deny_all_dls" ON public.discord_login_states
  AS RESTRICTIVE TO anon, authenticated
  USING (false) WITH CHECK (false);

-- ===== 20260618170617_9f288cac-d049-4c80-8b16-cd24ee070902.sql =====

CREATE TABLE IF NOT EXISTS public.discord_product_autopost_config (
  id smallint PRIMARY KEY DEFAULT 1,
  enabled boolean NOT NULL DEFAULT false,
  guild_id text,
  channel_id text,
  channel_type integer,
  support_button_id uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT discord_product_autopost_config_single CHECK (id = 1)
);
GRANT ALL ON public.discord_product_autopost_config TO service_role;
ALTER TABLE public.discord_product_autopost_config ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "deny all" ON public.discord_product_autopost_config;
DROP POLICY IF EXISTS "deny_all_discord_product_autopost_config" ON public.discord_product_autopost_config;
CREATE POLICY "deny_all_discord_product_autopost_config"
  ON public.discord_product_autopost_config
  AS RESTRICTIVE FOR ALL TO public
  USING (false) WITH CHECK (false);
INSERT INTO public.discord_product_autopost_config (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.discord_product_autopost_posts (
  product_id uuid PRIMARY KEY,
  message_id text,
  channel_id text,
  posted_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.discord_product_autopost_posts TO service_role;
ALTER TABLE public.discord_product_autopost_posts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "deny all" ON public.discord_product_autopost_posts;
DROP POLICY IF EXISTS "deny_all_discord_product_autopost_posts" ON public.discord_product_autopost_posts;
CREATE POLICY "deny_all_discord_product_autopost_posts"
  ON public.discord_product_autopost_posts
  AS RESTRICTIVE FOR ALL TO public
  USING (false) WITH CHECK (false);

CREATE TABLE IF NOT EXISTS public.discord_ticket_panels (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  name TEXT NOT NULL DEFAULT 'Nouveau panneau',
  guild_id TEXT NOT NULL,
  channel_id TEXT,
  category_id TEXT,
  log_channel_id TEXT,
  title TEXT NOT NULL DEFAULT 'Support',
  description TEXT NOT NULL DEFAULT 'Cliquez sur un bouton pour ouvrir un ticket.',
  color INTEGER NOT NULL DEFAULT 5793266,
  message_id TEXT,
  last_published_at TIMESTAMPTZ,
  last_error TEXT,
  enabled BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT ALL ON public.discord_ticket_panels TO service_role;
ALTER TABLE public.discord_ticket_panels ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "deny_all_discord_ticket_panels" ON public.discord_ticket_panels;
CREATE POLICY "deny_all_discord_ticket_panels"
  ON public.discord_ticket_panels
  AS RESTRICTIVE FOR ALL TO public
  USING (false) WITH CHECK (false);

CREATE TABLE IF NOT EXISTS public.discord_ticket_buttons (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  panel_id UUID NOT NULL REFERENCES public.discord_ticket_panels(id) ON DELETE CASCADE,
  position INTEGER NOT NULL DEFAULT 0,
  label TEXT NOT NULL DEFAULT 'Ouvrir un ticket',
  emoji TEXT,
  style INTEGER NOT NULL DEFAULT 1,
  allowed_role_ids TEXT[] NOT NULL DEFAULT '{}',
  channel_prefix TEXT NOT NULL DEFAULT 'ticket-',
  welcome_message TEXT NOT NULL DEFAULT 'Bonjour {user}, merci d''avoir ouvert un ticket.',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.discord_ticket_buttons
  ADD COLUMN IF NOT EXISTS required_role_ids TEXT[] NOT NULL DEFAULT '{}';
CREATE INDEX IF NOT EXISTS idx_ticket_buttons_panel
  ON public.discord_ticket_buttons(panel_id);
GRANT ALL ON public.discord_ticket_buttons TO service_role;
ALTER TABLE public.discord_ticket_buttons ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "deny_all_discord_ticket_buttons" ON public.discord_ticket_buttons;
CREATE POLICY "deny_all_discord_ticket_buttons"
  ON public.discord_ticket_buttons
  AS RESTRICTIVE FOR ALL TO public
  USING (false) WITH CHECK (false);

-- ===== 20260618211008_c520dded-be70-4da1-8cd5-6377fac24338.sql =====

-- Categories (self-referencing for unlimited depth)
CREATE TABLE public.blog_categories (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  parent_id UUID REFERENCES public.blog_categories(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  description TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX blog_categories_parent_idx ON public.blog_categories(parent_id);

GRANT SELECT ON public.blog_categories TO anon, authenticated;
GRANT ALL ON public.blog_categories TO service_role;
ALTER TABLE public.blog_categories ENABLE ROW LEVEL SECURITY;
CREATE POLICY "blog_categories_public_read" ON public.blog_categories FOR SELECT TO anon, authenticated USING (true);

-- Posts
CREATE TABLE public.blog_posts (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  category_id UUID REFERENCES public.blog_categories(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  excerpt TEXT,
  content TEXT NOT NULL DEFAULT '',
  cover_image_url TEXT,
  author_name TEXT NOT NULL DEFAULT 'Admin',
  is_published BOOLEAN NOT NULL DEFAULT false,
  published_at TIMESTAMPTZ,
  views_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX blog_posts_category_idx ON public.blog_posts(category_id);
CREATE INDEX blog_posts_published_idx ON public.blog_posts(is_published, published_at DESC);

GRANT SELECT ON public.blog_posts TO anon, authenticated;
GRANT ALL ON public.blog_posts TO service_role;
ALTER TABLE public.blog_posts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "blog_posts_public_read" ON public.blog_posts FOR SELECT TO anon, authenticated USING (is_published = true);

-- Comments
CREATE TABLE public.blog_comments (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  post_id UUID NOT NULL REFERENCES public.blog_posts(id) ON DELETE CASCADE,
  user_id UUID REFERENCES public.app_users(id) ON DELETE SET NULL,
  author_name TEXT NOT NULL,
  content TEXT NOT NULL,
  is_hidden BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX blog_comments_post_idx ON public.blog_comments(post_id, created_at DESC);

GRANT SELECT ON public.blog_comments TO anon, authenticated;
GRANT ALL ON public.blog_comments TO service_role;
ALTER TABLE public.blog_comments ENABLE ROW LEVEL SECURITY;
CREATE POLICY "blog_comments_public_read" ON public.blog_comments FOR SELECT TO anon, authenticated USING (is_hidden = false);

-- updated_at triggers
CREATE TRIGGER blog_categories_updated_at BEFORE UPDATE ON public.blog_categories FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER blog_posts_updated_at BEFORE UPDATE ON public.blog_posts FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER blog_comments_updated_at BEFORE UPDATE ON public.blog_comments FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ===== 20260619110252_46b4172b-548a-4aa7-b7a8-e0a330bd8b32.sql =====
GRANT SELECT ON public.blog_categories TO anon, authenticated;
GRANT ALL ON public.blog_categories TO service_role;
GRANT SELECT ON public.blog_posts TO anon, authenticated;
GRANT ALL ON public.blog_posts TO service_role;
GRANT SELECT ON public.blog_comments TO anon, authenticated;
GRANT ALL ON public.blog_comments TO service_role;

-- ===== 20260619112900_f220fc5f-9b3a-4b64-b66a-eae5dfce06b3.sql =====

CREATE TABLE public.blog_post_views (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id uuid NOT NULL REFERENCES public.blog_posts(id) ON DELETE CASCADE,
  user_id uuid,
  visitor_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX blog_post_views_user_uniq ON public.blog_post_views(post_id, user_id) WHERE user_id IS NOT NULL;
CREATE UNIQUE INDEX blog_post_views_visitor_uniq ON public.blog_post_views(post_id, visitor_id) WHERE user_id IS NULL AND visitor_id IS NOT NULL;
CREATE INDEX blog_post_views_post_idx ON public.blog_post_views(post_id);
GRANT ALL ON public.blog_post_views TO service_role;
ALTER TABLE public.blog_post_views ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny all" ON public.blog_post_views FOR ALL USING (false) WITH CHECK (false);

-- ===== 20260619181050_4fbed77a-8962-4b9e-bb35-92a91657eb1a.sql =====
UPDATE public.blog_posts
SET content = $md$# Bienvenue dans PMv2 — Premiers pas dans le panel admin

Ce guide vous accompagne pour personnaliser votre application PMv2 depuis le panel admin. Nous allons couvrir deux sections essentielles : **Website / Site** puis **Website / Application**.

> Pour y accéder : ouvrez votre **Profil**, entrez dans le **Panel Admin**, puis ouvrez le widget **Website**.

---

## Étape 1 — Personnaliser votre site (Website / Site)

L'onglet **Site** regroupe tout ce qui touche à l'apparence publique de votre boutique : identité visuelle, bannière d'accueil, ambiance vidéo et affichage des produits.

### 1.1 En-tête du site

- **Titre du site** — nom affiché en grand sur la bannière et utilisé partout (onglet navigateur, partages, PWA si vide). Ex : `PLUGS MARKET`.
- **Slogan** — phrase courte affichée sous le titre dans la bannière. Ex : `DEMO TESTING APP`.

Une fois modifiés, cliquez sur **Enregistrer les modifications** en bas de page.

### 1.2 Bannière d'arrière-plan (image)

C'est l'image affichée derrière le titre en haut de la page d'accueil.

- Cliquez sur la zone pointillée **Cliquez pour uploader une image** pour envoyer un fichier depuis votre appareil.
- Ou cliquez sur **Choisir depuis la bibliothèque** pour réutiliser une image déjà uploadée.
- Formats acceptés : **JPG, PNG, WebP**, taille **max 5 Mo**.
- Une fois en place, vous pouvez **Changer**, ouvrir la **Bibliothèque** ou **Supprimer** la bannière.
- Si vous laissez vide, la bannière sera un fond uni.

### 1.3 Vidéos d'arrière-plan

Vous pouvez remplacer l'image fixe par une ou plusieurs vidéos qui défileront en boucle.

- Cliquez sur **Uploader** pour envoyer une vidéo (compression automatique).
- Ou utilisez **Bibliothèque** pour réutiliser une vidéo existante.
- Formats : **MP4, WebM, MOV, MKV**.
- Plusieurs vidéos s'enchaîneront automatiquement en boucle.
- **Les vidéos prennent le pas sur l'image de bannière** : si une vidéo est présente, elle s'affichera en priorité.
- Cliquez sur l'icône poubelle d'une miniature pour la supprimer.

### 1.4 Affichage produits par défaut

Choisissez la vue présentée aux nouveaux visiteurs avant qu'ils ne fassent leur propre choix :

- **Liste** — produits empilés verticalement, fiche complète.
- **Grille** — produits en mosaïque, compact.

> Les visiteurs peuvent ensuite basculer eux-mêmes entre les deux vues. Ce réglage ne fixe que la vue initiale.

### 1.5 Thème & couleurs (sous-section Thème)

Depuis l'écran principal **Website**, ouvrez le widget **Thème & couleurs** pour modifier :

- Couleurs **principale**, **accent**, **fond**, **texte**, **bordures**.
- **Lueurs néon** (violet/bleu) et **dégradés** (début/fin).
- Sélection rapide via **palettes prédéfinies** (Cyan & Violet, Néon Cyber, Magie Noire, Océan Profond) ou personnalisation fine avec le sélecteur de couleur.
- Bouton **Reset** pour revenir aux couleurs d'origine.

> Les changements s'appliquent en temps réel en aperçu. Pensez à **Sauvegarder** pour les rendre permanents.

### 1.6 Liens sociaux

Le widget **Liens sociaux** permet de gérer les boutons Telegram, Discord, etc. affichés sur la page d'accueil : titre, URL, description et icône (uploadable ou via icônes prédéfinies).

---

## Étape 2 — Personnaliser l'application installable (Website / Application)

L'onglet **Application** configure le comportement de votre site **lorsqu'il est installé en raccourci sur l'écran d'accueil** d'un téléphone (PWA — Progressive Web App). C'est ce qui transforme votre site web en application installable Android / iOS / Windows.

### 2.1 Icône de l'application

- Uploadez l'image qui servira d'icône sur l'écran d'accueil après installation.
- Format **carré recommandé : 512×512 px minimum**.
- Formats : JPG, PNG, WebP, **max 2 Mo**.
- Aperçu temps réel affiché à côté avec le nom de votre app.

### 2.2 Identité de l'application

Ces champs apparaissent dans la boîte d'installation (Chrome Android, Safari iOS, Edge Windows…).

- **Nom complet** (60 caractères max) — affiché dans la boîte d'installation. Si vide, le titre du site est réutilisé.
- **Nom court** (12 caractères max) — affiché sous l'icône sur l'écran d'accueil.
- **Description** (300 caractères max) — courte présentation de l'app.

### 2.3 Couleurs système

- **Couleur de thème** — colore la **barre d'état** du téléphone (Chrome Android, Edge, Safari iOS 15+).
- **Couleur de fond (splash screen)** — affichée pendant le **chargement** de l'app installée.

Chaque champ a un sélecteur de couleur et un champ texte pour saisir la valeur hex (ex : `#09090b`).

### 2.4 Affichage & comportement

**Mode d'affichage** — comment l'app s'affiche une fois lancée :
- **Standalone** *(recommandé)* — comme une app native, sans barre du navigateur.
- **Plein écran** — masque aussi la barre d'état système.
- **Minimal** — garde quelques contrôles du navigateur.
- **Navigateur** — s'ouvre comme un onglet classique.

**Orientation** — Portrait, Paysage, Libre ou Naturelle.

**Catégories** — mots-clés séparés par des virgules (`shopping, business, social`) qui aident à classer l'app dans les stores tiers compatibles.

**Icône adaptative (maskable)** — à activer si vous voulez qu'Android applique automatiquement une forme à votre icône (cercle, carré arrondi…). Désactivez si votre icône a déjà sa propre forme finie.

> N'oubliez pas le bouton **Enregistrer la configuration PWA** en bas de la section.

---

## Récapitulatif

| Section | Ce que vous personnalisez |
|---|---|
| **Site** | Titre, slogan, bannière image/vidéo, vue produits par défaut |
| **Thème & couleurs** | Palette complète du site (couleurs, lueurs, dégradés) |
| **Liens sociaux** | Boutons Telegram, Discord, etc. de la page d'accueil |
| **Application (PWA)** | Icône, nom, couleurs système, mode d'affichage, orientation |

Une fois ces deux étapes terminées, votre boutique a sa propre identité visuelle **et** se comporte comme une vraie application installable. Passez ensuite aux étapes suivantes du guide pour configurer votre boutique, vos produits et vos intégrations.
$md$,
    updated_at = now()
WHERE id = 'e6f4413f-18c2-489f-b572-480da9838b41';

-- ===== 20260619204314_3453da33-f307-4837-8751-9e0b9b684737.sql =====
UPDATE public.blog_posts SET content = $CONTENT$__1. À quoi sert la section Message d'accueil__

Cette section configure tout ce que reçoit un nouvel utilisateur quand il lance ton bot Telegram (commande /start) :

- Image de bienvenue
- Texte personnalisé avec variables ({first_name}, {username}, etc.)
- Boutons interactifs (liens, Mini App, invitations, bot de secours)
- Captcha anti-bot (optionnel)
- Vérification d'abonnement à un ou plusieurs canaux/groupes/bots (optionnel)

Tout est éditable depuis **Admin > Outils > Bot Telegram > Message d'accueil** et s'applique aussi bien au bot principal qu'au bot de secours (avec interrupteurs séparés).

__2. Image de bienvenue__

En haut de la page, tu peux uploader une image (PNG/JPG/WEBP) qui s'affichera au-dessus du message. Deux options :

- **Téléverser** : bouton `Upload` → sélectionne un fichier
- **Bibliothèque** : bouton `Bibliothèque` → choisis une image déjà uploadée

L'image apparaît en preview immédiatement. Croix rouge pour la retirer.

__3. Message texte personnalisé__

Le champ texte accepte la **mise en forme HTML Telegram** (`<b>gras</b>`, `<i>italique</i>`, `<a href="…">lien</a>`).

Variables disponibles (cliquables pour insertion auto) :

- `{first_name}` — Prénom de l'utilisateur
- `{last_name}` — Nom de l'utilisateur
- `{username}` — @username Telegram
- `{user_id}` — ID numérique
- `{language}` — Code langue (fr, en, …)

Exemple : `Bienvenue {first_name} 👋 sur notre boutique !`

__4. Boutons interactifs__

Bouton bleu `+ Ajouter un bouton`. Chaque bouton possède :

- **Texte** : libellé affiché
- **Type** :
  - `Lien` → URL externe (https://…)
  - `Mini App` → ouvre ta PWA dans Telegram (URL de l'app)
  - `Invitation` → génère un lien éphémère à usage unique vers un ou plusieurs canaux/groupes (sélection multiple)
  - `Bot` → renvoie vers ton bot principal ou bot de secours
- **Ligne (row)** : numéro de rangée pour grouper plusieurs boutons côte à côte

Flèches ↑ ↓ pour réordonner, croix rouge pour supprimer.

__5. Captcha anti-bot__

Interrupteur `Captcha activé`. Quand activé :

- Une image avec un code aléatoire est générée à chaque /start
- L'utilisateur doit retaper le code pour accéder au message de bienvenue
- Le message du captcha est personnalisable avec la variable `{captcha}`

Exemple : `🔒 Pour continuer, recopie le code : {captcha}`

Utile pour bloquer les bots spammeurs.

__6. Vérification d'abonnement__

Interrupteur `Vérification d'abonnement activée`. Force l'utilisateur à rejoindre un ou plusieurs canaux/groupes (et/ou démarrer ton bot de secours) avant d'accéder au message principal.

**Sources disponibles** :

- **Canaux/Groupes admin** : liste auto-détectée (le bot doit être admin du canal)
- **Bots** : principal ou secours

Pour chaque cible, configure :

- Libellé du bouton (ex: `📢 Rejoindre le canal`)
- Ligne (row) pour grouper les boutons
- Ordre d'affichage

**Mode strict** : interrupteur `Exiger tous les abonnements` → tous les canaux doivent être rejoints. Sinon, un seul suffit.

__7. Textes de la vérification__

Personnalise chaque message :

- **Image de vérification** (optionnelle)
- **Texte d'invitation** : explique pourquoi rejoindre
- **Bouton Rejoindre** (libellé global, ex: `📢 Rejoindre`)
- **Bouton Vérifier** (ex: `✅ Vérifier l'abonnement`)
- **Message d'échec** : affiché si l'utilisateur clique sur Vérifier sans avoir rejoint
- **Message de succès** : affiché quand tout est validé

__8. Activation par bot__

En haut de chaque bloc, des interrupteurs séparés pour le **bot principal** et le **bot de secours** :

- `Message d'accueil principal / secours`
- `Captcha principal / secours`
- `Vérification d'abonnement principale / secours`

Tu peux par exemple activer le captcha uniquement sur le bot principal et laisser le bot de secours sans friction.

__9. Réception du bot de secours__

Interrupteur global `Réception activée` pour le bot de secours. Quand désactivé, le bot ne traite plus les messages entrants (utile en maintenance).

__10. Sauvegarder__

Bouton bleu `Sauvegarder` en bas de page. La nouvelle configuration s'applique **immédiatement** au prochain /start reçu par le bot.

__11. Tester__

Ouvre ton bot sur Telegram (depuis la section Configuration → bouton `Ouvrir le bot`) et tape `/start`. Tu verras exactement ce que reçoivent tes nouveaux utilisateurs.

__12. Bonnes pratiques__

- **Image légère** : <500 KB, format paysage (1280×720 recommandé)
- **Message court** : Telegram affiche un aperçu, évite les pavés
- **Captcha** : active-le si tu vois beaucoup d'inscriptions bot
- **Vérification d'abonnement** : utile pour booster ton canal officiel
- **Tester les boutons** : surtout les invitations (limite de 1 usage)
- **Sauvegarder à chaque modif** : sinon perte des changements
$CONTENT$
WHERE id = '3bac1a78-4d81-4ea0-9607-a7c74f5827f7';

-- ===== 20260619204851_032b6cfb-dc80-4bdc-ae0a-cf5c9df1b86e.sql =====
UPDATE public.blog_posts SET content = $PMV$__1. À quoi sert la section Message d'accueil__

Cette section configure tout ce que reçoit un nouvel utilisateur quand il lance ton bot Telegram (commande /start) :

- Image de bienvenue
- Texte personnalisé avec variables ({first_name}, {username}, etc.)
- Boutons interactifs (liens, Mini App, invitations, bot de secours)
- Captcha anti-bot (optionnel)
- Vérification d'abonnement à un ou plusieurs canaux/groupes/bots (optionnel)

Tout est éditable depuis **Admin > Outils > Bot Telegram > Message d'accueil** et s'applique au bot principal comme au bot de secours (interrupteurs séparés).

__2. Image de bienvenue__

En haut de la page, tu peux uploader une image (PNG/JPG/WEBP) qui s'affichera au-dessus du message. Deux options :

- **Téléverser** : bouton `Upload` → sélectionne un fichier
- **Bibliothèque** : bouton `Bibliothèque` → choisis une image déjà uploadée

L'image apparaît en preview immédiatement. Croix rouge pour la retirer.

__3. Message texte personnalisé__

Le champ texte accepte la **mise en forme HTML Telegram** (gras, italique, liens).

Variables disponibles (cliquables pour insertion auto) :

- `{first_name}` — Prénom de l'utilisateur
- `{last_name}` — Nom de l'utilisateur
- `{username}` — @username Telegram
- `{user_id}` — ID numérique
- `{language}` — Code langue (fr, en, ...)

Exemple : `Bienvenue {first_name} 👋 sur notre boutique !`

__4. Boutons interactifs__

Bouton bleu `+ Ajouter un bouton`. Chaque bouton possède :

- **Texte** : libellé affiché
- **Type** :
  - `Lien` → URL externe (https://...)
  - `Mini App` → ouvre ta PWA dans Telegram
  - `Invitation` → génère un lien éphémère à usage unique vers un ou plusieurs canaux/groupes (sélection multiple)
  - `Bot` → renvoie vers ton bot principal ou bot de secours
- **Ligne (row)** : numéro de rangée pour grouper plusieurs boutons côte à côte

Flèches ↑ ↓ pour réordonner, croix rouge pour supprimer.

__5. Captcha anti-bot__

Interrupteur `Captcha activé`. Quand activé :

- Une image avec un code aléatoire est générée à chaque /start
- L'utilisateur doit retaper le code pour accéder au message de bienvenue
- Le message du captcha est personnalisable avec la variable `{captcha}`

Exemple : `🔒 Pour continuer, recopie le code : {captcha}`

Utile pour bloquer les bots spammeurs.

__6. Vérification d'abonnement__

Interrupteur `Vérification d'abonnement activée`. Force l'utilisateur à rejoindre un ou plusieurs canaux/groupes (et/ou démarrer ton bot de secours) avant d'accéder au message principal.

**Sources disponibles** :

- **Canaux/Groupes admin** : liste auto-détectée (le bot doit être admin du canal)
- **Bots** : principal ou secours

Pour chaque cible, configure :

- Libellé du bouton (ex: `📢 Rejoindre le canal`)
- Ligne (row) pour grouper les boutons
- Ordre d'affichage

**Mode strict** : interrupteur `Exiger tous les abonnements` → tous les canaux doivent être rejoints. Sinon, un seul suffit.

__7. Textes de la vérification__

Personnalise chaque message :

- **Image de vérification** (optionnelle)
- **Texte d'invitation** : explique pourquoi rejoindre
- **Bouton Rejoindre** (libellé global, ex: `📢 Rejoindre`)
- **Bouton Vérifier** (ex: `✅ Vérifier l'abonnement`)
- **Message d'échec** : affiché si l'utilisateur clique sur Vérifier sans avoir rejoint
- **Message de succès** : affiché quand tout est validé

__8. Activation par bot__

En haut de chaque bloc, des interrupteurs séparés pour le **bot principal** et le **bot de secours** :

- `Message d'accueil principal / secours`
- `Captcha principal / secours`
- `Vérification d'abonnement principale / secours`

Tu peux par exemple activer le captcha uniquement sur le bot principal et laisser le bot de secours sans friction.

__9. Réception du bot de secours__

Interrupteur global `Réception activée` pour le bot de secours. Quand désactivé, le bot ne traite plus les messages entrants (utile en maintenance).

__10. Sauvegarder__

Bouton bleu `Sauvegarder` en bas de page. La nouvelle configuration s'applique **immédiatement** au prochain /start reçu par le bot.

__11. Tester__

Ouvre ton bot sur Telegram (depuis la section Configuration → bouton `Ouvrir le bot`) et tape `/start`. Tu verras exactement ce que reçoivent tes nouveaux utilisateurs.

__12. Bonnes pratiques__

- **Image légère** : <500 KB, format paysage (1280×720 recommandé)
- **Message court** : Telegram affiche un aperçu, évite les pavés
- **Captcha** : active-le si tu vois beaucoup d'inscriptions bot
- **Vérification d'abonnement** : utile pour booster ton canal officiel
- **Tester les boutons** : surtout les invitations (limite de 1 usage)
- **Sauvegarder à chaque modif** : sinon perte des changements$PMV$, updated_at = now() WHERE id = '3bac1a78-4d81-4ea0-9607-a7c74f5827f7';

-- ===== 20260619205007_0bd44842-009c-43a6-9b0d-c7d73251fc1a.sql =====
UPDATE public.blog_posts SET excerpt = 'Guide complet pour personnaliser le message d''accueil de votre bot Telegram : image, texte avec variables, boutons interactifs, captcha anti-bot et vérification d''abonnement aux canaux.', updated_at = now() WHERE id = '3bac1a78-4d81-4ea0-9607-a7c74f5827f7';

-- ===== 20260619205531_e5b5d5ac-ab02-45ce-b0fb-a51673f80ee7.sql =====
UPDATE public.blog_posts SET 
excerpt = 'Guide complet pour gérer les canaux et groupes Telegram dans PMv2 : détection auto, statut du bot, sauvegarde chiffrée AES-256-GCM des messages, réimport et suppression.',
content = $PMV$__1. À quoi sert la section Canaux & Groupes__

Cette section liste tous les canaux et groupes Telegram dans lesquels ton bot a été ajouté. Elle te permet de :

- Visualiser les canaux/groupes actifs et inactifs
- Voir le statut du bot dans chaque conversation (Admin / Membre / Supprimé)
- Activer une sauvegarde chiffrée des messages
- Réimporter ou supprimer les archives

Accessible depuis **Admin > Outils > Bot Telegram > Canaux & Groupes**.

__2. Comment le bot détecte les canaux__

Le bot détecte **automatiquement** chaque groupe ou canal dans lequel il est ajouté. Aucun bouton « ajouter » manuel : il suffit d'ajouter le bot dans Telegram et il apparaîtra dans la liste après la première interaction.

- Pour un **groupe** : ajoute le bot comme membre normal
- Pour un **canal** : ajoute le bot comme **administrateur** (sinon il ne peut pas lire les messages)

Bouton de rafraîchissement en haut à droite pour forcer la mise à jour.

__3. Compteur Actifs / Inactifs__

En haut de la liste, deux compteurs :

- **Actifs** (cyan) : le bot est toujours présent dans le canal/groupe
- **Inactifs** (gris) : le bot a été retiré, kické, ou le canal a été supprimé

Touche le compteur pour filtrer la liste.

__4. Lecture d'une carte canal/groupe__

Chaque carte affiche :

- **Icône d'antenne** : type de conversation (canal ou groupe)
- **Nom du canal/groupe** + badge de statut du bot :
  - `ADMIN` (bleu) : bot administrateur, accès complet
  - `MEMBRE` : bot membre simple (canal en lecture limitée)
  - `SUPPRIMÉ` (rouge) : le bot a quitté ou a été retiré
- **@username** (si défini)
- **ID** : identifiant Telegram unique (commence par `-100…` pour les canaux/supergroupes)
- **Membres** : nombre actuel d'abonnés
- **Détecté le** : première détection par le bot
- **Dernière activité** / **Quitté le** : selon le statut
- Badge `Canal` ou `Groupe` à droite + flèche pour ouvrir le détail

__5. Page de détail d'un canal__

Tape sur une carte pour ouvrir le détail. Tu verras :

- **Type** : Canal / Groupe / Supergroupe
- **Username** : lien cliquable vers Telegram
- **ID** numérique
- **Membres** : nombre d'abonnés
- **Statut du bot** : ADMIN / MEMBRE / SUPPRIMÉ
- **Détecté le** + **Dernière activité**
- Section **Sauvegarde chiffrée**
- Section **Administrateurs** (liste des admins humains + bot)

Bouton de rafraîchissement en haut à droite pour resynchroniser depuis Telegram.

__6. Sauvegarde chiffrée des messages__

Interrupteur `Sauvegarde chiffrée` :

- **Activé** : le bot capture en continu tous les messages (texte + médias) du canal/groupe et les chiffre en **AES-256-GCM** avant stockage cloud
- **Désactivé** : aucune nouvelle capture (les anciens messages restent archivés)

Compteur **Messages archivés** affiché en cyan.

**Important** : pour les canaux, le bot doit être **administrateur** pour lire les messages. Pour les groupes, sa présence simple suffit.

__7. Réimporter les messages__

Bouton `Réimporter` (icône avion en papier) : relance une capture des messages récents (jusqu'aux limites de l'API Telegram). Utile si :

- Tu viens d'activer la sauvegarde et veux récupérer l'historique récent
- Des messages semblent manquer
- Tu as modifié les permissions du bot

__8. Supprimer les archives__

Bouton rouge `Supprimer` (corbeille) : efface **définitivement** toutes les archives chiffrées de ce canal/groupe. Action irréversible, une confirmation est demandée.

Tu peux ensuite réactiver la sauvegarde pour repartir de zéro.

__9. Liste des administrateurs__

Section **Administrateurs** en bas du détail. Affiche chaque admin :

- Avatar + nom + @username
- Badge `Créateur` (couronne dorée) pour le propriétaire
- Badge `Admin` pour les autres admins
- Mention `bot` pour les comptes de bot

Permet de vérifier rapidement qui contrôle le canal.

__10. Bonnes pratiques__

- **Toujours ajouter le bot en admin** sur les canaux pour la sauvegarde complète
- **Activer la sauvegarde** uniquement sur les conversations sensibles (économise du stockage)
- **Surveiller le statut** : un canal `SUPPRIMÉ` signifie que le bot a été retiré
- **Rafraîchir régulièrement** pour synchroniser le nombre de membres
- **Supprimer les archives obsolètes** des canaux que tu ne suis plus

__11. Sécurité__

- Tous les messages archivés sont chiffrés **AES-256-GCM** avec une clé serveur
- Aucune donnée n'est lisible sans la clé `AES_ENCRYPTION_KEY`
- Les médias (images, vidéos) sont stockés dans un bucket Supabase **privé**
- Seul l'admin connecté peut consulter ou supprimer les archives
$PMV$,
updated_at = now()
WHERE id = 'fbe8fa49-ddcc-408e-81ad-416098f90a98';

-- ===== 20260619210008_68350bcf-96ee-4f92-a3bc-342a4d84af2e.sql =====
UPDATE public.blog_posts SET
excerpt = 'Guide complet pour envoyer des annonces Telegram à tous tes utilisateurs : composer avec médias et boutons, gérer les brouillons et consulter l''historique des envois.',
content = $PMV$__1. À quoi sert la section Annonces__

Cette section permet d'envoyer un **message groupé** (broadcast) à tous les utilisateurs ayant démarré ton bot Telegram. Trois onglets :

- **Composer** : rédige et envoie une nouvelle annonce
- **Brouillons** : modèles sauvegardés pour réutilisation
- **Historique** : envois passés avec statistiques

Accessible depuis **Admin > Outils > Bot Telegram > Annonces**.

__2. Onglet Composer — Médias__

Bloc `Médias (optionnel — 0/9)` : jusqu'à **9 médias** par annonce (photos / vidéos / documents). Deux sources :

- **Depuis l'appareil** : upload direct depuis ton téléphone/ordinateur
- **Bibliothèque** : réutilise un `file_id` Telegram déjà envoyé (beaucoup plus rapide, pas de re-upload)

Le compteur `9 restants` se met à jour. Croix pour retirer un média.

__3. Onglet Composer — Message__

Champ texte obligatoire. **HTML Telegram supporté** :

- `<b>gras</b>`
- `<i>italique</i>`
- `<u>souligné</u>`
- `<code>monospace</code>`
- `<a href="https://…">lien</a>`

Pas de Markdown ici, uniquement les balises HTML listées.

__4. Onglet Composer — Boutons__

Bloc `Boutons (0/6)` + bouton `+ Ajouter`. Jusqu'à **6 boutons inline** par annonce :

- **Texte** : libellé affiché
- **URL** : lien cible (https:// ou lien Mini App)

Les boutons s'affichent sous le message dans Telegram.

__5. Sauvegarder un brouillon__

En bas du composeur :

- Champ `Nom du modèle…`
- Bouton `Sauvegarder`

Conserve le message + médias + boutons sous un nom pour le réutiliser plus tard. Idéal pour des annonces récurrentes (promo, rappel, etc.).

__6. Bot émetteur__

Sélecteur `Bot émetteur` :

- **Bot principal** : envoie depuis le bot principal
- **Bot de secours** : envoie depuis le bot de secours (utile si le principal est limité ou bloqué)

Le badge `Bot principal` / `Bot de secours` apparaît dans l'historique.

__7. Envoyer l'annonce__

Bouton bleu en bas de la page `Composer`. L'envoi se fait **en arrière-plan** par batches pour respecter les limites Telegram (≈30 messages/sec). Tu peux quitter la page, l'envoi continue.

Une notification confirme le démarrage du job de broadcast.

__8. Onglet Brouillons__

Liste de tous les modèles sauvegardés avec :

- Nom du brouillon
- Aperçu du début du message
- Bouton `Charger` → recharge le contenu dans le composeur
- Bouton corbeille rouge → supprime le brouillon

__9. Onglet Historique__

Liste de toutes les annonces envoyées (les plus récentes en haut) :

- ✅ Indicateur de succès + date d'envoi
- Badge **Bot principal / Bot de secours**
- Aperçu du message
- Stats : ✓ **réussis** / ✗ **échecs** / total destinataires
- Compteur médias (🖼 1) et liens (🔗 1) si présents

Bouton `Actualiser` en haut à droite pour recharger.

__10. Comprendre les échecs__

Un envoi peut échouer si :

- L'utilisateur a **bloqué** le bot
- Le compte Telegram est **supprimé** ou désactivé
- Erreur temporaire Telegram (réessayé automatiquement)

Le compteur ✗ rouge te donne le nombre exact. Les utilisateurs bloquants sont marqués dans la base et exclus des prochains envois.

__11. Bonnes pratiques__

- **Test avant broadcast** : envoie d'abord à toi-même avec un message simple
- **Limite la fréquence** : 1-2 annonces par semaine max pour éviter les blocages
- **Média léger** : <5 MB pour un envoi rapide
- **HTML propre** : vérifie qu'aucune balise n'est ouverte sans fermeture
- **Réutilise les `file_id`** via la Bibliothèque pour les médias récurrents
- **Brouillons** : prépare tes annonces récurrentes (promo, mise à jour) une fois pour toutes
- **Surveille l'historique** : un taux d'échec >10% signifie souvent un problème de contenu (liens cassés, HTML invalide)
$PMV$,
updated_at = now()
WHERE id = '0e7c0200-f6c4-447e-b383-7267c98addc7';

-- ===== 20260620115022_95466b17-392d-4316-87b1-c36646da04f4.sql =====
UPDATE public.blog_posts SET content = $md$# Guide complet — Boutique / Paramètres / Modes d'envoi

Ce guide explique pas à pas comment configurer la section **Admin → Boutique → Paramètres → Modes d'envoi** : créer, modifier, réorganiser et lier les méthodes d'expédition de ta boutique, et personnaliser le formulaire que le client remplit au moment du paiement.

---

## __1. À quoi sert la section Modes d'envoi__

Les modes d'envoi sont les options d'expédition proposées au client lors du passage de commande (par exemple **Lettre suivie**, **Colissimo**, **Chronopost**). Chaque méthode possède :

- un **titre** (affiché au client)
- une **description** (détails facultatifs)
- un **prix** en euros (ajouté au total)
- un **délai de livraison** indicatif
- un **formulaire client** personnalisable (adresse, code postal, instructions, etc.)
- un **statut actif/désactivé**
- un **ordre d'affichage**

Une fois créées, ces méthodes peuvent être **liées à un menu de la boutique** (voir le guide Menus / Catégories) pour ne proposer que les modes pertinents selon le type de produit.

---

## __2. Ajouter un mode d'envoi__

1. Clique sur le bouton **`+ Ajouter une méthode d'envoi`** en haut de la liste.
2. Une fenêtre s'ouvre. Remplis les champs :
   - **Titre** *(obligatoire)* — ex. `Colissimo suivi`
   - **Description** — ex. `Livraison à domicile avec signature`
   - **Prix (€)** — ex. `6.90` (`0` pour la gratuité)
   - **Délai de livraison** — ex. `2-3 jours ouvrés`
3. Configure le **formulaire client** (voir section 3).
4. Clique sur **`Créer`** pour enregistrer.

> Le bouton **`Créer`** reste désactivé tant que le titre est vide.

---

## __3. Configurer le formulaire client__

Le bloc **Formulaire client** définit les informations demandées au client lors de la commande quand il choisit cette méthode d'envoi.

### Ajouter un champ
- Clique sur **`+ Champ`** en haut à droite du bloc Formulaire client.
- Une nouvelle ligne apparaît avec :
  - **Titre du champ** — ex. `Adresse complète`
  - **Placeholder** — texte indicatif affiché en grisé, ex. `12 rue des Lilas, 75011 Paris`
  - **Type** — `Texte`, `Email`, `Téléphone`, `Nombre`, ou `Zone de texte`
  - **Requis** — interrupteur pour rendre le champ obligatoire

### Supprimer un champ
- Clique sur l'icône **poubelle** rouge à droite du champ. La suppression est immédiate (effective à l'enregistrement).

### Bonnes pratiques de formulaire
- **Nom complet** → type `Texte`, requis
- **Adresse** → type `Zone de texte`, requis
- **Code postal** → type `Texte` ou `Nombre`, requis
- **Téléphone** → type `Téléphone`, requis pour les transporteurs avec suivi
- **Instructions de livraison** → type `Zone de texte`, optionnel

---

## __4. Modifier un mode d'envoi__

- Clique sur l'icône **crayon** à droite de la méthode.
- La même fenêtre s'ouvre avec les valeurs préremplies.
- Modifie ce que tu veux et clique sur **`Enregistrer`**.

---

## __5. Activer / désactiver un mode d'envoi__

- Utilise l'**interrupteur** (switch) à droite de la méthode.
- Une méthode **désactivée** :
  - apparaît grisée dans l'admin avec le badge `Désactivé`
  - n'est **plus proposée au client** lors de la commande
  - reste conservée (tu peux la réactiver à tout moment)

Pratique pour suspendre temporairement une méthode sans la supprimer (rupture de stock chez le transporteur, période de fêtes, etc.).

---

## __6. Réorganiser les modes d'envoi__

L'ordre dans la liste admin est l'ordre proposé au client.

- Saisis la **poignée `⋮⋮`** à gauche de la méthode.
- Glisse-dépose vers le haut ou le bas.
- Fonctionne aussi en **tactile** sur mobile/tablette.
- L'ordre est sauvegardé automatiquement (toast `Ordre mis à jour`).

> Conseil : place en premier la méthode la plus populaire ou la moins chère.

---

## __7. Supprimer un mode d'envoi__

- Clique sur l'icône **poubelle** rouge à droite.
- Une **confirmation** est demandée.
- La suppression est définitive : les commandes passées conservent leurs données, mais la méthode disparaît du catalogue.

> Si tu hésites, **désactive** plutôt que de supprimer.

---

## __8. Lier un mode d'envoi à un menu__

Par défaut, **toutes** les méthodes actives sont proposées au client. Pour restreindre les modes d'envoi selon le type de produit :

1. Va dans **Admin → Boutique → Produits → Menus**.
2. Sur le menu concerné, clique sur l'icône **camion** (`Truck`).
3. Coche uniquement les modes d'envoi compatibles avec ce menu.
4. Enregistre.

Exemple : un menu **Produits frais** lié uniquement à `Chronopost 24h`, un menu **Accessoires** lié à `Lettre suivie` et `Colissimo`.

---

## __9. Bonnes pratiques__

- **3 à 5 modes max** : trop d'options paralyse le client.
- **Titres courts et clairs** : `Colissimo 48h` plutôt que `Livraison à domicile Colissimo en 48 heures avec signature`.
- **Délai réaliste** : indique un délai légèrement supérieur au délai réel pour éviter les réclamations.
- **Formulaire minimal** : ne demande que ce dont tu as besoin pour expédier — chaque champ supplémentaire diminue le taux de conversion.
- **Toujours un mode par défaut actif** : sinon le client ne peut pas commander.

---

## __10. Dépannage__

- **Le client ne voit pas la méthode** → vérifie qu'elle est **active** et, si tu utilises les liens menu, qu'elle est bien cochée pour le menu du produit.
- **Le formulaire ne s'affiche pas** → assure-toi qu'au moins un champ est défini.
- **Le glisser-déposer ne fonctionne pas** → utilise bien la poignée `⋮⋮` (pas le titre).
- **Erreur "Titre requis"** → le champ titre est vide, c'est le seul champ obligatoire.
- **Le prix n'est pas ajouté au total** → vérifie que le prix est bien saisi en euros avec un point (`6.90`, pas `6,90`).
$md$, updated_at = now()
WHERE id = 'e6e8a0f9-2171-4601-98de-99e37d7161a6';

-- ===== 20260620125215_889ef268-c235-40bb-bffd-c332f679c056.sql =====
UPDATE public.blog_posts
SET
  excerpt = $$Ce guide vous accompagne pour configurer le wallet Bitcoin de votre boutique PMv2 : génération de la seed, sauvegarde, suivi du solde, adresses dérivées, transactions et retraits.$$,
  content = $md$Pour y accéder : ouvrez votre **Profil**, entrez dans le **Panel Admin**, ouvrez le widget **Boutique**, puis **Paramètres**, ensuite **Modes de paiement**, et enfin sélectionnez **Bitcoin**.

**__1. À quoi sert le Wallet Bitcoin__**

Le wallet Bitcoin permet à votre boutique d'encaisser automatiquement les paiements en BTC de vos clients. Chaque commande génère une **adresse de réception unique** dérivée depuis votre seed (HD wallet BIP84). Vous restez le seul détenteur des fonds : la seed est chiffrée côté serveur et n'est jamais exposée en clair.

**__2. Générer un nouveau wallet__**

Si aucun wallet n'existe encore, cliquez sur **Générer un wallet**. Le système crée :
- une **phrase de récupération (seed)** de 12 mots BIP39,
- une **clé privée** maître,
- une **adresse Bitcoin** principale (format `bc1...`, SegWit natif).

⚠️ **Sauvegardez immédiatement la seed et la clé privée** affichées à l'écran : elles ne seront **plus jamais ré-affichées** sans confirmation. Notez-les sur papier, hors-ligne, dans un endroit sûr. Sans elles, vous perdrez définitivement l'accès aux fonds en cas de problème serveur.

**__3. Vérifier que le wallet est actif__**

Une fois généré, l'encart **Wallet actif** (pastille verte) affiche :
- l'**adresse Bitcoin** principale,
- la **clé publique** correspondante.

Les deux disposent d'une icône **Copier** pour les coller facilement ailleurs.

**__4. Consulter le solde__**

Le bloc **💰 Solde du wallet** affiche :
- le solde total en **BTC** (somme de toutes les adresses dérivées),
- la conversion en **EUR** au taux actuel,
- le taux **1 BTC = X €** et le nombre d'**adresses scannées**.

Cliquez sur l'icône **🔄** pour forcer un rafraîchissement immédiat.

**__5. Retirer des BTC__**

Cliquez sur **Retirer des BTC** pour envoyer une partie ou la totalité du solde vers une adresse externe. Renseignez :
- l'**adresse de destination** (vérifiez deux fois, une transaction Bitcoin est **irréversible**),
- le **montant** en BTC,
- le **fee rate** (sat/vB) — plus il est élevé, plus la transaction est confirmée vite.

Confirmez avec votre **mot de passe admin**. La transaction est diffusée sur le réseau et apparaîtra dans l'historique.

**__6. Afficher la seed et la clé privée__**

Le bouton **Afficher la seed & clé privée** permet de re-consulter vos secrets après authentification. Utilisez-le uniquement :
- pour vérifier votre sauvegarde,
- pour importer le wallet dans un logiciel externe (Electrum, Sparrow, etc.).

Ne partagez **jamais** ces informations. Toute personne possédant la seed peut vider le wallet.

**__7. Lister les adresses dérivées__**

Cliquez sur **Lister les adresses dérivées** pour voir toutes les adresses générées par le wallet :
- onglet **Réception** : adresses utilisées pour encaisser les paiements clients,
- onglet **Change** : adresses internes utilisées lors de retraits.

Chaque ligne affiche l'**index de dérivation**, le **chemin BIP32** (`m/84'/0'/0'/0/i`) et l'**adresse**.

**__8. Voir les transactions blockchain__**

Le bouton **Voir les transactions blockchain** affiche l'historique on-chain du wallet :
- entrées (paiements reçus),
- sorties (retraits effectués),
- nombre de confirmations,
- lien direct vers l'explorateur (mempool.space).

**__9. Supprimer le wallet__**

Le bouton rouge **Supprimer le wallet** efface définitivement la configuration côté serveur. À n'utiliser **que** si :
- vous avez sauvegardé la seed,
- vous avez vidé le solde (ou acceptez de le perdre),
- vous voulez régénérer un wallet propre.

Une double confirmation est demandée.

**__10. Bonnes pratiques__**

- Sauvegardez la seed sur **papier**, dans deux endroits distincts.
- Ne stockez **jamais** la seed en numérique (cloud, photo, email).
- Faites des **retraits réguliers** vers un wallet hardware (Ledger, Trezor) pour ne pas laisser de gros montants sur le serveur.
- Vérifiez régulièrement que les paiements clients arrivent bien (onglet **Transactions**).
- Activez le mode BTC dans **Modes de paiement** pour qu'il soit proposé au checkout.

**__11. Dépannage__**

- **Solde à 0 alors qu'un client a payé** : attendez 1 confirmation réseau (~10 min), puis cliquez sur 🔄.
- **Adresse refusée par un wallet externe** : vérifiez que vous copiez bien l'adresse complète `bc1...`.
- **Retrait bloqué** : vérifiez le fee rate (trop bas = transaction non confirmée) et le solde disponible.
- **Seed perdue** : aucun recours possible — c'est pourquoi la sauvegarde initiale est critique.
$md$,
  updated_at = now()
WHERE id = '0c56c041-6d13-472e-abd6-271cde9ad84f';

-- ===== 20260620125336_b66a0c0e-bb8c-411e-b22a-8f4a58999a90.sql =====
UPDATE public.blog_posts
SET
  excerpt = $$Ce guide vous accompagne pour configurer le wallet Ethereum de votre boutique PMv2 : génération de la seed, sauvegarde, suivi du solde, adresses dérivées, transactions et retraits.$$,
  content = $md$Pour y accéder : ouvrez votre **Profil**, entrez dans le **Panel Admin**, ouvrez le widget **Boutique**, puis **Paramètres**, ensuite **Modes de paiement**, et enfin sélectionnez **Ethereum**.

**__1. À quoi sert le Wallet Ethereum__**

Le wallet Ethereum permet à votre boutique d'encaisser automatiquement les paiements en ETH de vos clients. Chaque commande génère une **adresse de réception unique** dérivée depuis votre seed (HD wallet BIP44, chemin `m/44'/60'/0'/0/i`). Vous restez le seul détenteur des fonds : la seed est chiffrée côté serveur et n'est jamais exposée en clair.

**__2. Générer un nouveau wallet__**

Si aucun wallet n'existe encore, cliquez sur **Générer un wallet**. Le système crée :
- une **phrase de récupération (seed)** de 12 mots BIP39,
- une **clé privée** maître,
- une **adresse Ethereum** principale (format `0x...`).

⚠️ **Sauvegardez immédiatement la seed et la clé privée** affichées à l'écran : elles ne seront **plus jamais ré-affichées** sans confirmation. Notez-les sur papier, hors-ligne, dans un endroit sûr. Sans elles, vous perdrez définitivement l'accès aux fonds en cas de problème serveur.

**__3. Vérifier que le wallet est actif__**

Une fois généré, l'encart **Wallet actif** (pastille verte) affiche :
- l'**adresse Ethereum** principale,
- la **clé publique** correspondante.

Les deux disposent d'une icône **Copier** pour les coller facilement ailleurs.

**__4. Consulter le solde__**

Le bloc **💰 Solde du wallet** affiche :
- le solde total en **ETH** (somme de toutes les adresses dérivées),
- la conversion en **EUR** au taux actuel,
- le taux **1 ETH = X €** et le nombre d'**adresses scannées**.

Cliquez sur l'icône **🔄** pour forcer un rafraîchissement immédiat.

**__5. Retirer des ETH__**

Cliquez sur **Retirer des ETH** pour envoyer une partie ou la totalité du solde vers une adresse externe. Renseignez :
- l'**adresse de destination** (vérifiez deux fois, une transaction Ethereum est **irréversible**),
- le **montant** en ETH,
- le **gas price** (gwei) — plus il est élevé, plus la transaction est confirmée vite.

Confirmez avec votre **mot de passe admin**. La transaction est diffusée sur le réseau et apparaîtra dans l'historique.

**__6. Afficher la seed et la clé privée__**

Le bouton **Afficher la seed & clé privée** permet de re-consulter vos secrets après authentification. Utilisez-le uniquement :
- pour vérifier votre sauvegarde,
- pour importer le wallet dans un logiciel externe (MetaMask, Rabby, etc.).

Ne partagez **jamais** ces informations. Toute personne possédant la seed peut vider le wallet.

**__7. Lister les adresses dérivées__**

Cliquez sur **Lister les adresses dérivées** pour voir toutes les adresses générées par le wallet. Chaque ligne affiche l'**index de dérivation**, le **chemin BIP44** (`m/44'/60'/0'/0/i`) et l'**adresse** `0x...`.

**__8. Voir les transactions blockchain__**

Le bouton **Voir les transactions blockchain** affiche l'historique on-chain du wallet :
- entrées (paiements reçus),
- sorties (retraits effectués),
- nombre de confirmations,
- lien direct vers l'explorateur (Etherscan).

**__9. Supprimer le wallet__**

Le bouton rouge **Supprimer le wallet** efface définitivement la configuration côté serveur. À n'utiliser **que** si :
- vous avez sauvegardé la seed,
- vous avez vidé le solde (ou acceptez de le perdre),
- vous voulez régénérer un wallet propre.

Une double confirmation est demandée.

**__10. Bonnes pratiques__**

- Sauvegardez la seed sur **papier**, dans deux endroits distincts.
- Ne stockez **jamais** la seed en numérique (cloud, photo, email).
- Faites des **retraits réguliers** vers un wallet hardware (Ledger, Trezor) pour ne pas laisser de gros montants sur le serveur.
- Surveillez les **frais de gas** : effectuez les retraits aux heures creuses pour réduire les coûts.
- Activez le mode ETH dans **Modes de paiement** pour qu'il soit proposé au checkout.

**__11. Dépannage__**

- **Solde à 0 alors qu'un client a payé** : attendez quelques confirmations réseau (~1-2 min), puis cliquez sur 🔄.
- **Adresse refusée par un wallet externe** : vérifiez que vous copiez bien l'adresse complète `0x...` (42 caractères).
- **Retrait bloqué (pending)** : gas price trop bas — augmentez-le ou attendez une baisse du réseau.
- **Seed perdue** : aucun recours possible — c'est pourquoi la sauvegarde initiale est critique.
$md$,
  updated_at = now()
WHERE id = '1b165d9b-ef63-4801-9110-057e0c249924';

-- ===== 20260621025823_a1dde5d9-9520-493c-9022-346e896b642c.sql =====
ALTER TABLE public.site_settings ADD COLUMN IF NOT EXISTS pwa_install_prompt_enabled boolean NOT NULL DEFAULT false;

-- ===== 20260621043201_2cc6bd4b-b753-451c-9ced-ad05cb753194.sql =====

-- Add per-Telegram-profile referral system
ALTER TABLE public.telegram_interactions
  ADD COLUMN IF NOT EXISTS referral_code text,
  ADD COLUMN IF NOT EXISTS referred_by_chat_id bigint,
  ADD COLUMN IF NOT EXISTS tg_referred_at timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS telegram_interactions_referral_code_key
  ON public.telegram_interactions (referral_code)
  WHERE referral_code IS NOT NULL;

CREATE INDEX IF NOT EXISTS telegram_interactions_referred_by_chat_id_idx
  ON public.telegram_interactions (referred_by_chat_id);

CREATE OR REPLACE FUNCTION public.set_telegram_referral_code_default()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.referral_code IS NULL OR NEW.referral_code = '' THEN
    NEW.referral_code := 'tg' || substr(
      md5(COALESCE(NEW.chat_id::text, gen_random_uuid()::text) || random()::text || clock_timestamp()::text),
      1, 8
    );
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_set_telegram_referral_code ON public.telegram_interactions;
CREATE TRIGGER trg_set_telegram_referral_code
BEFORE INSERT ON public.telegram_interactions
FOR EACH ROW
EXECUTE FUNCTION public.set_telegram_referral_code_default();

-- Backfill existing rows
UPDATE public.telegram_interactions
SET referral_code = 'tg' || substr(md5(chat_id::text || random()::text || clock_timestamp()::text), 1, 8)
WHERE referral_code IS NULL;

-- ===== 20260621124036_07b7a2ca-6bf1-4d30-9d5a-6e813756c1f0.sql =====
CREATE TABLE public.referral_tiers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  label text NOT NULL,
  min_referrals integer NOT NULL DEFAULT 0,
  icon text NOT NULL DEFAULT 'Trophy',
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.referral_tiers TO anon, authenticated;
GRANT ALL ON public.referral_tiers TO service_role;

ALTER TABLE public.referral_tiers ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can view referral tiers"
ON public.referral_tiers FOR SELECT
USING (true);

CREATE TRIGGER trg_referral_tiers_updated_at
BEFORE UPDATE ON public.referral_tiers
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE INDEX idx_referral_tiers_sort ON public.referral_tiers (sort_order);

-- ===== 20260621124949_06a04dd4-d07d-40b1-bd8f-a585c266ca88.sql =====
UPDATE public.referral_tiers
SET label = CASE min_referrals
  WHEN 0 THEN 'Graine'
  WHEN 1 THEN 'Pousse'
  WHEN 5 THEN 'Floraison'
  WHEN 10 THEN 'Résine'
  WHEN 25 THEN 'Trichome'
  WHEN 50 THEN 'Terpène'
  WHEN 100 THEN 'Moonrock'
  WHEN 250 THEN 'Concentré'
  WHEN 500 THEN 'Hash'
  WHEN 1000 THEN 'Légende'
  ELSE label
END,
updated_at = now()
WHERE min_referrals IN (0,1,5,10,25,50,100,250,500,1000);

-- ===== 20260621130240_191ffb96-5f13-4027-a3fd-a0ac476fdf69.sql =====

ALTER TABLE public.app_users
  ADD COLUMN IF NOT EXISTS points_balance integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS referral_points_claimed integer NOT NULL DEFAULT 0;

ALTER TABLE public.referral_tiers
  ADD COLUMN IF NOT EXISTS points_reward integer NOT NULL DEFAULT 0;

-- ===== 20260623023314_9e0f03f9-893d-46b7-a2b4-a87c0d37391d.sql =====

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS bitrefill_product_id text,
  ADD COLUMN IF NOT EXISTS bitrefill_package_id text,
  ADD COLUMN IF NOT EXISTS bitrefill_currency text,
  ADD COLUMN IF NOT EXISTS bitrefill_country text,
  ADD COLUMN IF NOT EXISTS bitrefill_meta jsonb;

CREATE INDEX IF NOT EXISTS idx_products_bitrefill_product_id
  ON public.products (bitrefill_product_id)
  WHERE bitrefill_product_id IS NOT NULL;

ALTER TABLE public.order_items
  ADD COLUMN IF NOT EXISTS bitrefill_invoice_id text,
  ADD COLUMN IF NOT EXISTS bitrefill_order_id text,
  ADD COLUMN IF NOT EXISTS bitrefill_status text,
  ADD COLUMN IF NOT EXISTS bitrefill_delivery jsonb;

CREATE TABLE IF NOT EXISTS public.bitrefill_invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_item_id uuid REFERENCES public.order_items(id) ON DELETE SET NULL,
  invoice_id text UNIQUE,
  order_id text,
  status text NOT NULL DEFAULT 'pending',
  amount_eur numeric,
  raw jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT ALL ON public.bitrefill_invoices TO service_role;

ALTER TABLE public.bitrefill_invoices ENABLE ROW LEVEL SECURITY;

CREATE POLICY "bitrefill_invoices_deny_all"
  ON public.bitrefill_invoices
  AS RESTRICTIVE
  FOR ALL
  TO public
  USING (false)
  WITH CHECK (false);

CREATE TRIGGER bitrefill_invoices_updated_at
  BEFORE UPDATE ON public.bitrefill_invoices
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();

-- ===== 20260623040311_4f7b19f0-fe67-448c-a885-81fb28e787ba.sql =====
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS archived_at timestamp with time zone;
ALTER TABLE public.support_tickets ADD COLUMN IF NOT EXISTS archived_at timestamp with time zone;
CREATE INDEX IF NOT EXISTS idx_orders_archived_at ON public.orders(archived_at);
CREATE INDEX IF NOT EXISTS idx_support_tickets_archived_at ON public.support_tickets(archived_at);

-- ===== 20260623143257_34f2218b-b15d-4f50-8eb5-95f504d36b9a.sql =====

-- 1. Add Kinguin columns to products
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS kinguin_product_id text,
  ADD COLUMN IF NOT EXISTS kinguin_meta jsonb;

CREATE INDEX IF NOT EXISTS idx_products_kinguin_product_id
  ON public.products (kinguin_product_id) WHERE kinguin_product_id IS NOT NULL;

-- 2. Add Kinguin fulfillment tracking to order_items
ALTER TABLE public.order_items
  ADD COLUMN IF NOT EXISTS kinguin_order_id text,
  ADD COLUMN IF NOT EXISTS kinguin_status text,
  ADD COLUMN IF NOT EXISTS kinguin_delivery jsonb;

-- 3. Kinguin orders log table (mirror of bitrefill_invoices)
CREATE TABLE IF NOT EXISTS public.kinguin_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_item_id uuid REFERENCES public.order_items(id) ON DELETE SET NULL,
  kinguin_order_id text UNIQUE,
  status text NOT NULL DEFAULT 'pending',
  amount_eur numeric,
  raw jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT ALL ON public.kinguin_orders TO service_role;

ALTER TABLE public.kinguin_orders ENABLE ROW LEVEL SECURITY;

CREATE POLICY "kinguin_orders_deny_all" ON public.kinguin_orders
  AS RESTRICTIVE
  FOR ALL
  USING (false) WITH CHECK (false);

CREATE TRIGGER kinguin_orders_updated_at
  BEFORE UPDATE ON public.kinguin_orders
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ===== 20260624110452_dfaa23b6-d1fb-4884-970a-7d3eb8dc99d1.sql =====
ALTER TABLE public.product_variants
  ADD COLUMN IF NOT EXISTS kinguin_product_id text,
  ADD COLUMN IF NOT EXISTS kinguin_margin_percent numeric,
  ADD COLUMN IF NOT EXISTS kinguin_meta jsonb;

CREATE INDEX IF NOT EXISTS idx_product_variants_kinguin_product_id
  ON public.product_variants (kinguin_product_id)
  WHERE kinguin_product_id IS NOT NULL;

-- ===== 20260624202420_f7de7421-e062-4d83-bc3a-a2940d8134b8.sql =====
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS show_on_home boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;

-- ===== 20260624205609_0d35c673-5c85-460a-8470-2b13d8da0097.sql =====

-- CBD'EAU integration: add columns mirroring Kinguin pattern
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS cbdeau_product_id text,
  ADD COLUMN IF NOT EXISTS cbdeau_reference text,
  ADD COLUMN IF NOT EXISTS cbdeau_meta jsonb;

CREATE INDEX IF NOT EXISTS idx_products_cbdeau_ref
  ON public.products(cbdeau_reference)
  WHERE cbdeau_reference IS NOT NULL;

ALTER TABLE public.product_variants
  ADD COLUMN IF NOT EXISTS cbdeau_product_id text,
  ADD COLUMN IF NOT EXISTS cbdeau_reference text,
  ADD COLUMN IF NOT EXISTS cbdeau_margin_percent numeric,
  ADD COLUMN IF NOT EXISTS cbdeau_meta jsonb;

CREATE INDEX IF NOT EXISTS idx_product_variants_cbdeau_ref
  ON public.product_variants(cbdeau_reference)
  WHERE cbdeau_reference IS NOT NULL;

-- ===== 20260625013002_c5d933fe-a3ba-4f38-95b3-375e10594c53.sql =====

ALTER TABLE public.user_session_history
  ADD COLUMN IF NOT EXISTS visitor_uid text,
  ADD COLUMN IF NOT EXISTS fp_canvas_hash text,
  ADD COLUMN IF NOT EXISTS fp_webgl_hash text,
  ADD COLUMN IF NOT EXISTS fp_audio_hash text,
  ADD COLUMN IF NOT EXISTS fp_combined_hash text;

CREATE INDEX IF NOT EXISTS user_session_history_visitor_uid_idx
  ON public.user_session_history (visitor_uid);

CREATE INDEX IF NOT EXISTS user_session_history_fp_combined_idx
  ON public.user_session_history (fp_combined_hash);

-- ===== 20260625032538_2626cf8d-6aa1-4715-969b-faef591954c4.sql =====
-- Table de stockage des tokens d'API tiers chiffrés en AES-GCM
CREATE TABLE public.api_credentials (
  provider TEXT PRIMARY KEY,
  token_encrypted TEXT NOT NULL,
  last_imported_from_env BOOLEAN NOT NULL DEFAULT false,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by UUID
);

-- Aucun GRANT à anon/authenticated : table sensible accessible uniquement via service_role
GRANT ALL ON public.api_credentials TO service_role;

ALTER TABLE public.api_credentials ENABLE ROW LEVEL SECURITY;

-- Policy RESTRICTIVE : interdit toute lecture/écriture via PostgREST (anon, authenticated)
CREATE POLICY "deny_all_client_access"
  ON public.api_credentials
  AS RESTRICTIVE
  FOR ALL
  TO anon, authenticated
  USING (false)
  WITH CHECK (false);

-- Trigger updated_at
CREATE TRIGGER api_credentials_set_updated_at
  BEFORE UPDATE ON public.api_credentials
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();

-- ===== 20260625180215_83c978c9-f920-4c20-a94a-8a1ee0bc7632.sql =====
CREATE EXTENSION IF NOT EXISTS pgcrypto;

ALTER TABLE public.user_session_history
  ADD COLUMN IF NOT EXISTS device_hash text;

UPDATE public.user_session_history
SET device_hash = encode(
  digest(coalesce(fp_combined_hash, '') || ':' || coalesce(ua_hash, ''), 'sha256'),
  'hex'
)
WHERE device_hash IS NULL
  AND fp_combined_hash IS NOT NULL
  AND ua_hash IS NOT NULL;

CREATE INDEX IF NOT EXISTS user_session_history_device_hash_idx
  ON public.user_session_history (device_hash);

-- ===== 20260625221226_06284321-6b44-484f-82ef-37a01c192fb7.sql =====

-- gift_items: catalog of redeemable products
CREATE TABLE public.gift_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  variant_id UUID REFERENCES public.product_variants(id) ON DELETE CASCADE,
  points_cost INTEGER NOT NULL CHECK (points_cost >= 0),
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX gift_items_unique_combo ON public.gift_items (product_id, COALESCE(variant_id, '00000000-0000-0000-0000-000000000000'::uuid));
CREATE INDEX gift_items_points_idx ON public.gift_items (points_cost);

GRANT ALL ON public.gift_items TO service_role;
ALTER TABLE public.gift_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny_all_gift_items" ON public.gift_items AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

CREATE TRIGGER trg_gift_items_updated_at BEFORE UPDATE ON public.gift_items
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- gift_redemptions: history of point exchanges
CREATE TABLE public.gift_redemptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.app_users(id) ON DELETE CASCADE,
  gift_item_id UUID REFERENCES public.gift_items(id) ON DELETE SET NULL,
  product_id UUID,
  variant_id UUID,
  product_name TEXT,
  variant_label TEXT,
  points_spent INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  admin_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX gift_redemptions_user_idx ON public.gift_redemptions (user_id, created_at DESC);
CREATE INDEX gift_redemptions_status_idx ON public.gift_redemptions (status);

GRANT ALL ON public.gift_redemptions TO service_role;
ALTER TABLE public.gift_redemptions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny_all_gift_redemptions" ON public.gift_redemptions AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

CREATE TRIGGER trg_gift_redemptions_updated_at BEFORE UPDATE ON public.gift_redemptions
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ===== 20260625230921_d23aa36f-0c14-4eeb-8f37-fa603cfa8ee7.sql =====

-- Track gift cart claims and claim lifecycle
ALTER TABLE public.cart_items
  ADD COLUMN IF NOT EXISTS gift_redemption_id uuid REFERENCES public.gift_redemptions(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_cart_items_gift_redemption ON public.cart_items(gift_redemption_id) WHERE gift_redemption_id IS NOT NULL;

ALTER TABLE public.gift_redemptions
  ADD COLUMN IF NOT EXISTS claimed_at timestamptz;

-- ===== 20260626151618_28f7a927-5216-4244-91b5-a889ea1375bf.sql =====

CREATE TABLE public.points_rewards_config (
  rule_key TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  points INTEGER NOT NULL DEFAULT 0,
  enabled BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT SELECT ON public.points_rewards_config TO anon, authenticated;
GRANT ALL ON public.points_rewards_config TO service_role;
ALTER TABLE public.points_rewards_config ENABLE ROW LEVEL SECURITY;
CREATE POLICY "config readable by all" ON public.points_rewards_config FOR SELECT USING (true);

CREATE TRIGGER points_rewards_config_updated_at
BEFORE UPDATE ON public.points_rewards_config
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TABLE public.points_rewards_pending (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.app_users(id) ON DELETE CASCADE,
  rule_key TEXT NOT NULL,
  points INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  claimed_at TIMESTAMPTZ,
  UNIQUE (user_id, rule_key)
);

GRANT ALL ON public.points_rewards_pending TO service_role;
ALTER TABLE public.points_rewards_pending ENABLE ROW LEVEL SECURITY;

CREATE INDEX idx_points_rewards_pending_user ON public.points_rewards_pending(user_id) WHERE claimed_at IS NULL;

-- Default rule: signup
INSERT INTO public.points_rewards_config (rule_key, label, points, enabled)
VALUES ('signup', 'Nouvelle inscription', 100, true)
ON CONFLICT (rule_key) DO NOTHING;

-- Retroactive: grant signup reward to existing users
INSERT INTO public.points_rewards_pending (user_id, rule_key, points)
SELECT u.id, 'signup', 100
FROM public.app_users u
ON CONFLICT (user_id, rule_key) DO NOTHING;

-- ===== 20260626152733_efce6e1b-46f5-4265-af2d-611f0ba1123f.sql =====
-- 1) Enable RLS (defense in depth — edge functions use service_role and bypass RLS).
ALTER TABLE public.points_rewards_pending ENABLE ROW LEVEL SECURITY;

-- Deny-all policy: no direct client access. Edge functions (service_role) bypass RLS.
DROP POLICY IF EXISTS "deny all client access" ON public.points_rewards_pending;
CREATE POLICY "deny all client access"
ON public.points_rewards_pending
AS RESTRICTIVE
FOR ALL
TO anon, authenticated
USING (false)
WITH CHECK (false);

-- 2) Prevent duplicate one-shot rewards per user (e.g. signup must be unique).
-- Use a partial unique index so future repeatable rules (e.g. daily login)
-- can opt out by storing a non-NULL discriminator in created_at bucket if needed.
DROP INDEX IF EXISTS public.points_rewards_pending_user_rule_unique;
CREATE UNIQUE INDEX points_rewards_pending_user_rule_unique
ON public.points_rewards_pending (user_id, rule_key)
WHERE rule_key IN ('signup');

-- ===== 20260626153444_3038b6e1-4fae-4fc5-bd18-c8e94ff7586b.sql =====

-- 1) Add idempotency reference column to pending rewards
ALTER TABLE public.points_rewards_pending
  ADD COLUMN IF NOT EXISTS reference text;

-- Unique partial index: prevent duplicate reward per (rule_key, reference)
CREATE UNIQUE INDEX IF NOT EXISTS points_rewards_pending_rule_ref_uniq
  ON public.points_rewards_pending (rule_key, reference)
  WHERE reference IS NOT NULL;

-- 2) Seed default rule for order completion (300 pts)
INSERT INTO public.points_rewards_config (rule_key, label, points, enabled)
VALUES ('order_completed', 'Commande validée (payée ou livrée)', 300, true)
ON CONFLICT (rule_key) DO NOTHING;

-- 3) Trigger function: award points when order reaches payee/livree
CREATE OR REPLACE FUNCTION public.award_points_on_order_completion()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rule public.points_rewards_config%ROWTYPE;
BEGIN
  IF NEW.user_id IS NULL THEN RETURN NEW; END IF;
  IF NEW.status NOT IN ('payee','livree') THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND OLD.status IN ('payee','livree') THEN RETURN NEW; END IF;
  IF COALESCE(NEW.total, 0) <= 0 THEN RETURN NEW; END IF;
  IF NEW.payment_method = 'gift' THEN RETURN NEW; END IF;

  SELECT * INTO v_rule FROM public.points_rewards_config
    WHERE rule_key = 'order_completed' AND enabled = true;
  IF NOT FOUND OR COALESCE(v_rule.points, 0) <= 0 THEN RETURN NEW; END IF;

  INSERT INTO public.points_rewards_pending (user_id, rule_key, points, reference)
  VALUES (NEW.user_id, 'order_completed', v_rule.points, 'order:' || NEW.id::text)
  ON CONFLICT (rule_key, reference) WHERE reference IS NOT NULL DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_award_points_on_order_insert ON public.orders;
CREATE TRIGGER trg_award_points_on_order_insert
  AFTER INSERT ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.award_points_on_order_completion();

DROP TRIGGER IF EXISTS trg_award_points_on_order_update ON public.orders;
CREATE TRIGGER trg_award_points_on_order_update
  AFTER UPDATE OF status ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.award_points_on_order_completion();

-- ===== 20260626153453_8094c3b4-5918-4aa4-882a-239b8b3c20e3.sql =====

REVOKE EXECUTE ON FUNCTION public.award_points_on_order_completion() FROM PUBLIC, anon, authenticated;

-- ===== 20260626154219_dec28395-6b68-41de-b266-f1840e48102b.sql =====
ALTER TABLE public.points_rewards_pending DROP CONSTRAINT IF EXISTS points_rewards_pending_user_id_rule_key_key;

-- ===== 20260626154700_e1013ea8-d077-4945-9868-a337384f0772.sql =====

ALTER TABLE public.points_rewards_config
  ADD COLUMN IF NOT EXISTS tiers jsonb NOT NULL DEFAULT '[]'::jsonb;

CREATE OR REPLACE FUNCTION public.award_points_on_order_completion()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_rule public.points_rewards_config%ROWTYPE;
  v_points integer;
  v_tier jsonb;
  v_best integer := NULL;
BEGIN
  IF NEW.user_id IS NULL THEN RETURN NEW; END IF;
  IF NEW.status NOT IN ('payee','livree') THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND OLD.status IN ('payee','livree') THEN RETURN NEW; END IF;
  IF COALESCE(NEW.total, 0) <= 0 THEN RETURN NEW; END IF;
  IF NEW.payment_method = 'gift' THEN RETURN NEW; END IF;

  SELECT * INTO v_rule FROM public.points_rewards_config
    WHERE rule_key = 'order_completed' AND enabled = true;
  IF NOT FOUND THEN RETURN NEW; END IF;

  -- Find highest tier where order total >= min_total
  IF v_rule.tiers IS NOT NULL AND jsonb_array_length(v_rule.tiers) > 0 THEN
    FOR v_tier IN SELECT * FROM jsonb_array_elements(v_rule.tiers)
    LOOP
      IF NEW.total >= COALESCE((v_tier->>'min_total')::numeric, 0) THEN
        v_best := GREATEST(COALESCE(v_best, 0), COALESCE((v_tier->>'points')::integer, 0));
      END IF;
    END LOOP;
    v_points := v_best;
  END IF;

  IF v_points IS NULL THEN
    v_points := COALESCE(v_rule.points, 0);
  END IF;

  IF v_points <= 0 THEN RETURN NEW; END IF;

  INSERT INTO public.points_rewards_pending (user_id, rule_key, points, reference)
  VALUES (NEW.user_id, 'order_completed', v_points, 'order:' || NEW.id::text)
  ON CONFLICT (rule_key, reference) WHERE reference IS NOT NULL DO NOTHING;

  RETURN NEW;
END;
$function$;

-- ===== 20260626164122_4905b24d-18b2-44f5-9486-d903af8f4d93.sql =====

CREATE OR REPLACE FUNCTION public.revoke_points_on_order_cancel()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ref text := 'order:' || NEW.id::text;
  v_row public.points_rewards_pending%ROWTYPE;
  v_current numeric;
BEGIN
  IF NEW.status <> 'annulee' THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'annulee' THEN RETURN NEW; END IF;

  FOR v_row IN
    SELECT * FROM public.points_rewards_pending
    WHERE rule_key = 'order_completed' AND reference = v_ref
  LOOP
    IF v_row.claimed_at IS NOT NULL THEN
      -- Already credited: debit back (clamped to >= 0)
      LOOP
        SELECT points_balance INTO v_current FROM public.app_users WHERE id = v_row.user_id;
        EXIT WHEN NOT FOUND;
        UPDATE public.app_users
          SET points_balance = GREATEST(0, COALESCE(v_current,0) - v_row.points)
          WHERE id = v_row.user_id AND points_balance = v_current;
        EXIT WHEN FOUND;
      END LOOP;
    END IF;
    DELETE FROM public.points_rewards_pending WHERE id = v_row.id;
  END LOOP;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_revoke_points_on_order_cancel ON public.orders;
CREATE TRIGGER trg_revoke_points_on_order_cancel
AFTER UPDATE OF status ON public.orders
FOR EACH ROW EXECUTE FUNCTION public.revoke_points_on_order_cancel();

-- ===== 20260626164141_d3710752-68ee-468d-b17d-1b2c9d6e844e.sql =====

REVOKE EXECUTE ON FUNCTION public.revoke_points_on_order_cancel() FROM PUBLIC, anon, authenticated;

-- ===== 20260626174212_6026904b-28d2-44ca-a3e9-b297894a7500.sql =====

CREATE OR REPLACE FUNCTION public.expire_stale_pending_invoices()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cutoff timestamptz := now() - interval '2 hours';
  v_order_ids uuid[];
BEGIN
  -- BTC
  WITH upd AS (
    UPDATE public.invoices
       SET status = 'cancelled'
     WHERE status IN ('pending','detected')
       AND created_at < v_cutoff
    RETURNING pending_order_id
  )
  SELECT array_agg(pending_order_id) FILTER (WHERE pending_order_id IS NOT NULL)
    INTO v_order_ids FROM upd;
  IF v_order_ids IS NOT NULL THEN
    UPDATE public.orders SET status='annulee'
     WHERE id = ANY(v_order_ids) AND status = 'en_attente';
  END IF;

  -- LTC
  WITH upd AS (
    UPDATE public.ltc_invoices
       SET status = 'cancelled'
     WHERE status IN ('pending','detected')
       AND created_at < v_cutoff
    RETURNING pending_order_id
  )
  SELECT array_agg(pending_order_id) FILTER (WHERE pending_order_id IS NOT NULL)
    INTO v_order_ids FROM upd;
  IF v_order_ids IS NOT NULL THEN
    UPDATE public.orders SET status='annulee'
     WHERE id = ANY(v_order_ids) AND status = 'en_attente';
  END IF;

  -- ETH
  WITH upd AS (
    UPDATE public.eth_invoices
       SET status = 'cancelled'
     WHERE status IN ('pending','detected')
       AND created_at < v_cutoff
    RETURNING pending_order_id
  )
  SELECT array_agg(pending_order_id) FILTER (WHERE pending_order_id IS NOT NULL)
    INTO v_order_ids FROM upd;
  IF v_order_ids IS NOT NULL THEN
    UPDATE public.orders SET status='annulee'
     WHERE id = ANY(v_order_ids) AND status = 'en_attente';
  END IF;
END;
$$;

-- Unschedule previous job if exists
DO $$
DECLARE jid bigint;
BEGIN
  SELECT jobid INTO jid FROM cron.job WHERE jobname = 'expire-stale-pending-invoices';
  IF jid IS NOT NULL THEN PERFORM cron.unschedule(jid); END IF;
END $$;

SELECT cron.schedule(
  'expire-stale-pending-invoices',
  '*/5 * * * *',
  $$SELECT public.expire_stale_pending_invoices();$$
);

-- Run once immediately to clean up existing stale invoices
SELECT public.expire_stale_pending_invoices();

-- ===== 20260626174228_31065f8b-caa3-484b-990a-c149be3ef5ca.sql =====

REVOKE ALL ON FUNCTION public.expire_stale_pending_invoices() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.expire_stale_pending_invoices() TO service_role, postgres;

-- ===== 20260626182012_2738ff95-5964-45a8-9db6-bd8e09cc6fe0.sql =====
UPDATE public.user_session_history
SET fp_canvas_hash = NULL,
    fp_webgl_hash = NULL,
    fp_audio_hash = NULL,
    fp_combined_hash = NULL,
    device_hash = NULL,
    visitor_uid = NULL;

-- ===== 20260626184131_bb490914-b955-416f-8241-a8f83722969e.sql =====
ALTER TABLE public.ticket_messages ADD COLUMN IF NOT EXISTS edited_at timestamptz;

-- ===== 20260626205017_da999ae6-3600-404f-a34c-4f685687e30f.sql =====

-- 1) Add paypal_ff to payment_methods catalog (disabled by default)
INSERT INTO public.payment_methods (code, label, is_enabled, sort_order)
VALUES ('paypal_ff', 'PayPal Friends & Family', false, 5)
ON CONFLICT (code) DO NOTHING;

-- 2) Settings table (single row)
CREATE TABLE IF NOT EXISTS public.paypal_ff_settings (
  id smallint PRIMARY KEY DEFAULT 1,
  paypal_email text,
  instructions text,
  is_active boolean NOT NULL DEFAULT false,
  min_amount numeric NOT NULL DEFAULT 5,
  max_amount numeric NOT NULL DEFAULT 10000,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT paypal_ff_settings_single_row CHECK (id = 1)
);

GRANT SELECT ON public.paypal_ff_settings TO authenticated;
GRANT ALL ON public.paypal_ff_settings TO service_role;

ALTER TABLE public.paypal_ff_settings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone authenticated can read paypal_ff settings"
ON public.paypal_ff_settings FOR SELECT TO authenticated USING (true);

INSERT INTO public.paypal_ff_settings (id, is_active) VALUES (1, false)
ON CONFLICT (id) DO NOTHING;

CREATE TRIGGER trg_paypal_ff_settings_updated_at
BEFORE UPDATE ON public.paypal_ff_settings
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- 3) Normalization helper
CREATE OR REPLACE FUNCTION public.normalize_paypal_ff_transaction_id(_transaction_id text)
RETURNS text
LANGUAGE sql IMMUTABLE
SET search_path = public
AS $$
  SELECT upper(regexp_replace(coalesce(_transaction_id, ''), '[^A-Za-z0-9]', '', 'g'))
$$;

-- 4) Global registry of consumed transaction IDs (replay protection forever)
CREATE TABLE IF NOT EXISTS public.paypal_ff_used_transaction_ids (
  normalized_transaction_id text PRIMARY KEY,
  original_transaction_id text NOT NULL,
  first_order_id uuid,
  first_user_id uuid,
  amount_eur numeric,
  source text NOT NULL DEFAULT 'unknown',
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT ALL ON public.paypal_ff_used_transaction_ids TO service_role;
ALTER TABLE public.paypal_ff_used_transaction_ids ENABLE ROW LEVEL SECURITY;
-- No policies: only service_role accesses this table (via backend functions).

-- 5) Per-attempt log (visible by admins via backend functions)
CREATE TABLE IF NOT EXISTS public.paypal_ff_payment_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid REFERENCES public.orders(id) ON DELETE SET NULL,
  user_id uuid NOT NULL,
  transaction_id text NOT NULL,
  normalized_transaction_id text NOT NULL,
  payer_email text,
  payer_name text,
  amount_eur numeric NOT NULL,
  status text NOT NULL DEFAULT 'approved', -- approved | rejected | duplicate | mismatch
  reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_paypal_ff_attempts_user ON public.paypal_ff_payment_attempts(user_id);
CREATE INDEX IF NOT EXISTS idx_paypal_ff_attempts_order ON public.paypal_ff_payment_attempts(order_id);
CREATE INDEX IF NOT EXISTS idx_paypal_ff_attempts_norm ON public.paypal_ff_payment_attempts(normalized_transaction_id);

GRANT ALL ON public.paypal_ff_payment_attempts TO service_role;
ALTER TABLE public.paypal_ff_payment_attempts ENABLE ROW LEVEL SECURITY;
-- No policies: only service_role (admin-shop / cart-api / paypal-ff edge fns).

-- 6) Reservation function (atomic insert into registry)
CREATE OR REPLACE FUNCTION public.reserve_paypal_ff_transaction_id(
  _transaction_id text,
  _order_id uuid DEFAULT NULL,
  _user_id uuid DEFAULT NULL,
  _amount_eur numeric DEFAULT NULL,
  _source text DEFAULT 'unknown'
)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_norm text;
BEGIN
  v_norm := public.normalize_paypal_ff_transaction_id(_transaction_id);
  IF v_norm = '' OR length(v_norm) < 8 THEN
    RETURN false;
  END IF;

  INSERT INTO public.paypal_ff_used_transaction_ids
    (normalized_transaction_id, original_transaction_id, first_order_id, first_user_id, amount_eur, source)
  VALUES (v_norm, _transaction_id, _order_id, _user_id, _amount_eur, coalesce(_source, 'unknown'))
  ON CONFLICT (normalized_transaction_id) DO NOTHING;

  RETURN FOUND;
END;
$$;

-- 7) Lookup helper
CREATE OR REPLACE FUNCTION public.is_paypal_ff_transaction_id_used(
  _transaction_id text,
  _exclude_order_id uuid DEFAULT NULL
)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  WITH tx AS (
    SELECT public.normalize_paypal_ff_transaction_id(_transaction_id) AS n
  )
  SELECT
    (SELECT n FROM tx) <> ''
    AND (
      EXISTS (
        SELECT 1 FROM public.paypal_ff_used_transaction_ids r, tx
        WHERE r.normalized_transaction_id = tx.n
          AND (_exclude_order_id IS NULL OR r.first_order_id IS DISTINCT FROM _exclude_order_id)
      )
      OR EXISTS (
        SELECT 1 FROM public.paypal_ff_payment_attempts a, tx
        WHERE a.normalized_transaction_id = tx.n
          AND a.status = 'approved'
          AND (_exclude_order_id IS NULL OR a.order_id IS DISTINCT FROM _exclude_order_id)
      )
    )
$$;

-- 8) Trigger on orders to hard-enforce uniqueness when a paypal_ff txid is stored
--    via order metadata. We store the txid in a dedicated column for traceability.
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS paypal_ff_transaction_id text,
  ADD COLUMN IF NOT EXISTS paypal_ff_payer_email text,
  ADD COLUMN IF NOT EXISTS paypal_ff_payer_name text,
  ADD COLUMN IF NOT EXISTS paypal_ff_verified_at timestamptz;

CREATE OR REPLACE FUNCTION public.enforce_unique_paypal_ff_txid_on_order()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_norm text;
  v_reserved boolean;
BEGIN
  IF NEW.paypal_ff_transaction_id IS NULL OR btrim(NEW.paypal_ff_transaction_id) = '' THEN
    RETURN NEW;
  END IF;

  v_norm := public.normalize_paypal_ff_transaction_id(NEW.paypal_ff_transaction_id);
  IF length(v_norm) < 8 THEN
    RAISE EXCEPTION 'PAYPAL_FF_TRANSACTION_INVALID_FORMAT' USING ERRCODE = '22023';
  END IF;
  NEW.paypal_ff_transaction_id := v_norm;

  IF TG_OP = 'INSERT' OR NEW.paypal_ff_transaction_id IS DISTINCT FROM OLD.paypal_ff_transaction_id THEN
    v_reserved := public.reserve_paypal_ff_transaction_id(
      v_norm, NEW.id, NEW.user_id, NEW.total, 'orders_trigger'
    );
    IF NOT v_reserved THEN
      RAISE EXCEPTION 'PAYPAL_FF_TRANSACTION_ALREADY_USED' USING ERRCODE = '23505';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_unique_paypal_ff_txid_on_order ON public.orders;
CREATE TRIGGER trg_enforce_unique_paypal_ff_txid_on_order
BEFORE INSERT OR UPDATE OF paypal_ff_transaction_id ON public.orders
FOR EACH ROW EXECUTE FUNCTION public.enforce_unique_paypal_ff_txid_on_order();

-- ===== 20260626205032_069d43d4-f87e-4624-b517-3390a9a70919.sql =====

REVOKE ALL ON FUNCTION public.reserve_paypal_ff_transaction_id(text, uuid, uuid, numeric, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.is_paypal_ff_transaction_id_used(text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.enforce_unique_paypal_ff_txid_on_order() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.normalize_paypal_ff_transaction_id(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_paypal_ff_transaction_id(text, uuid, uuid, numeric, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.is_paypal_ff_transaction_id_used(text, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.normalize_paypal_ff_transaction_id(text) TO service_role;

-- ===== 20260626213738_ea0e4bfc-6ee4-40ae-a448-b14e980e1c1f.sql =====

-- Track verification source on orders
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS paypal_ff_verified_via text;

-- Sandbox toggle on settings
ALTER TABLE public.paypal_ff_settings
  ADD COLUMN IF NOT EXISTS sandbox boolean NOT NULL DEFAULT false;

-- IPN log table
CREATE TABLE IF NOT EXISTS public.paypal_ipn_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  txn_id text,
  normalized_txn_id text,
  parent_txn_id text,
  payer_email text,
  receiver_email text,
  mc_gross numeric,
  mc_currency text,
  payment_status text,
  txn_type text,
  memo text,
  custom text,
  payment_date text,
  matched_order_id uuid,
  verification_result text NOT NULL,
  reason text,
  raw_payload jsonb,
  source_ip text,
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT ALL ON public.paypal_ipn_logs TO service_role;

ALTER TABLE public.paypal_ipn_logs ENABLE ROW LEVEL SECURITY;

-- Deny-all by default; access goes through edge functions with service role.
CREATE POLICY "ipn_logs_no_public_access"
  ON public.paypal_ipn_logs
  AS RESTRICTIVE
  FOR ALL
  TO authenticated, anon
  USING (false)
  WITH CHECK (false);

CREATE INDEX IF NOT EXISTS idx_paypal_ipn_logs_norm_txn ON public.paypal_ipn_logs (normalized_txn_id);
CREATE INDEX IF NOT EXISTS idx_paypal_ipn_logs_order ON public.paypal_ipn_logs (matched_order_id);
CREATE INDEX IF NOT EXISTS idx_paypal_ipn_logs_created ON public.paypal_ipn_logs (created_at DESC);

-- ===== 20260626214951_33596cc5-543d-421d-a8ff-651b532bed92.sql =====
ALTER TABLE public.paypal_ff_settings ADD COLUMN IF NOT EXISTS ipn_only boolean NOT NULL DEFAULT false;

-- ===== 20260627133112_2d40c3da-a922-405b-8274-319738baff21.sql =====
ALTER TABLE public.app_users ADD COLUMN IF NOT EXISTS ui_skin TEXT NOT NULL DEFAULT 'default';

-- ===== 20260627134357_9c710e0e-ab61-49d5-b44c-5b86e7942c2c.sql =====

-- 1) Table themes (catalogue installé)
CREATE TABLE IF NOT EXISTS public.themes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  name text NOT NULL,
  version text NOT NULL DEFAULT '1.0.0',
  kind text NOT NULL DEFAULT 'builtin' CHECK (kind IN ('builtin','remote')),
  description text,
  preview_url text,
  manifest jsonb NOT NULL DEFAULT '{}'::jsonb,
  enabled boolean NOT NULL DEFAULT true,
  source_url text,
  installed_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.themes TO anon;
GRANT SELECT ON public.themes TO authenticated;
GRANT ALL ON public.themes TO service_role;

ALTER TABLE public.themes ENABLE ROW LEVEL SECURITY;

-- Lecture publique des thèmes activés (catalogue côté user)
CREATE POLICY "themes_public_read_enabled" ON public.themes
  FOR SELECT TO anon, authenticated
  USING (enabled = true);

-- Trigger updated_at
CREATE TRIGGER themes_set_updated_at
  BEFORE UPDATE ON public.themes
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- 2) Colonne default_theme_slug sur site_settings
ALTER TABLE public.site_settings
  ADD COLUMN IF NOT EXISTS default_theme_slug text NOT NULL DEFAULT 'neon';

-- 3) Seed des builtins (idempotent)
INSERT INTO public.themes (slug, name, version, kind, description, manifest, enabled)
VALUES
  ('neon', 'Neon Cyber', '1.0.0', 'builtin',
   'Thème original PMv2 — néon cyan/violet, glassmorphism, mobile-first.',
   '{"extends":null,"layouts":{"home":"grid-2col","product":"stacked"}}'::jsonb,
   true),
  ('minimal', 'Apple Minimal', '1.0.0', 'builtin',
   'Interface épurée inspirée Apple — fond clair, typographie serif élégante, focus produit.',
   '{"extends":null,"layouts":{"home":"editorial","product":"side-by-side"}}'::jsonb,
   true)
ON CONFLICT (slug) DO UPDATE SET
  name = EXCLUDED.name,
  version = EXCLUDED.version,
  description = EXCLUDED.description,
  manifest = EXCLUDED.manifest,
  updated_at = now();

-- ===== 20260627180705_9e0ae749-a568-4412-b4dc-f90f1bc4e2ac.sql =====
UPDATE public.app_users SET ui_skin = 'neon' WHERE ui_skin IS DISTINCT FROM 'neon';
UPDATE public.site_settings SET default_theme_slug = 'neon' WHERE default_theme_slug IS DISTINCT FROM 'neon';

-- ===== 20260629132434_7e8b1071-81d5-479d-9724-f03a511317c4.sql =====

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS referral_cashback_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS referral_cashback_percent numeric(5,2) NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS public.referral_cashback_credits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL UNIQUE,
  referrer_user_id uuid NOT NULL,
  buyer_user_id uuid NOT NULL,
  amount_eur numeric(12,2) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.referral_cashback_credits TO authenticated;
GRANT ALL ON public.referral_cashback_credits TO service_role;

ALTER TABLE public.referral_cashback_credits ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Referrer can view own cashback credits"
  ON public.referral_cashback_credits FOR SELECT
  TO authenticated
  USING (referrer_user_id = auth.uid());

CREATE OR REPLACE FUNCTION public.award_referral_cashback_on_order()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_buyer public.app_users%ROWTYPE;
  v_referrer_user_id uuid;
  v_referrer_chat_id bigint;
  v_total numeric := 0;
BEGIN
  IF NEW.user_id IS NULL THEN RETURN NEW; END IF;
  IF NEW.status NOT IN ('payee','livree') THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND OLD.status IN ('payee','livree') THEN RETURN NEW; END IF;
  IF COALESCE(NEW.total, 0) <= 0 THEN RETURN NEW; END IF;
  IF NEW.payment_method = 'gift' THEN RETURN NEW; END IF;

  -- Idempotency
  IF EXISTS (SELECT 1 FROM public.referral_cashback_credits WHERE order_id = NEW.id) THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_buyer FROM public.app_users WHERE id = NEW.user_id;
  IF NOT FOUND OR v_buyer.telegram_id IS NULL THEN RETURN NEW; END IF;

  -- Find referrer via telegram_interactions
  SELECT referred_by_user_id, referred_by_chat_id
    INTO v_referrer_user_id, v_referrer_chat_id
    FROM public.telegram_interactions
   WHERE chat_id = v_buyer.telegram_id
   LIMIT 1;

  IF v_referrer_user_id IS NULL AND v_referrer_chat_id IS NOT NULL THEN
    SELECT id INTO v_referrer_user_id FROM public.app_users
      WHERE telegram_id = v_referrer_chat_id LIMIT 1;
  END IF;

  -- Only credit if referrer is a registered website user
  IF v_referrer_user_id IS NULL OR v_referrer_user_id = NEW.user_id THEN
    RETURN NEW;
  END IF;

  SELECT COALESCE(SUM(
           oi.price * oi.quantity * (p.referral_cashback_percent / 100.0)
         ), 0)
    INTO v_total
    FROM public.order_items oi
    JOIN public.products p ON p.id = oi.product_id
   WHERE oi.order_id = NEW.id
     AND p.referral_cashback_enabled = true
     AND p.referral_cashback_percent > 0
     AND (
       p.product_type ILIKE '%ENVOIE POSTAL%'
       OR p.product_type ILIKE '%SERVICES%'
     );

  IF v_total <= 0 THEN RETURN NEW; END IF;

  v_total := round(v_total, 2);

  INSERT INTO public.referral_cashback_credits
    (order_id, referrer_user_id, buyer_user_id, amount_eur)
  VALUES (NEW.id, v_referrer_user_id, NEW.user_id, v_total)
  ON CONFLICT (order_id) DO NOTHING;

  UPDATE public.app_users
     SET balance_eur = COALESCE(balance_eur, 0) + v_total
   WHERE id = v_referrer_user_id;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_award_referral_cashback ON public.orders;
CREATE TRIGGER trg_award_referral_cashback
  AFTER INSERT OR UPDATE OF status ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.award_referral_cashback_on_order();

-- ===== 20260629133000_7f08939d-4899-4b91-96e5-0858b3947fef.sql =====

-- 1) Defensive constraint: amount must be non-negative
ALTER TABLE public.referral_cashback_credits
  DROP CONSTRAINT IF EXISTS referral_cashback_credits_amount_nonneg;
ALTER TABLE public.referral_cashback_credits
  ADD CONSTRAINT referral_cashback_credits_amount_nonneg CHECK (amount_eur >= 0);

-- 2) Minimal grants (no anon, no write for authenticated; writes only via SECURITY DEFINER trigger)
GRANT SELECT ON public.referral_cashback_credits TO authenticated;
GRANT ALL ON public.referral_cashback_credits TO service_role;

-- 3) Force RLS so even the table owner role respects policies when queried via PostgREST
ALTER TABLE public.referral_cashback_credits FORCE ROW LEVEL SECURITY;

-- 4) Harden the cashback award function
CREATE OR REPLACE FUNCTION public.award_referral_cashback_on_order()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_buyer public.app_users%ROWTYPE;
  v_referrer_user_id uuid;
  v_referrer_chat_id bigint;
  v_total numeric := 0;
  v_rows integer := 0;
BEGIN
  -- Guard: must be a registered buyer
  IF NEW.user_id IS NULL THEN RETURN NEW; END IF;

  -- Guard: credit ONLY on the first transition to 'payee'.
  --   INSERT: status must be 'payee'.
  --   UPDATE: new status must be 'payee' AND previous status must never have been 'payee' or 'livree'.
  -- This blocks re-credits when an admin manually flips status back and forth.
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'payee' THEN RETURN NEW; END IF;
  ELSE
    IF NEW.status <> 'payee' THEN RETURN NEW; END IF;
    IF OLD.status IN ('payee','livree') THEN RETURN NEW; END IF;
  END IF;

  -- Guard: sanity on amount and payment method
  IF COALESCE(NEW.total, 0) <= 0 THEN RETURN NEW; END IF;
  IF NEW.payment_method = 'gift' THEN RETURN NEW; END IF;

  -- Guard: hard idempotency (unique constraint on order_id) — fast path
  IF EXISTS (SELECT 1 FROM public.referral_cashback_credits WHERE order_id = NEW.id) THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_buyer FROM public.app_users WHERE id = NEW.user_id;
  IF NOT FOUND OR v_buyer.telegram_id IS NULL THEN RETURN NEW; END IF;

  SELECT referred_by_user_id, referred_by_chat_id
    INTO v_referrer_user_id, v_referrer_chat_id
    FROM public.telegram_interactions
   WHERE chat_id = v_buyer.telegram_id
   LIMIT 1;

  IF v_referrer_user_id IS NULL AND v_referrer_chat_id IS NOT NULL THEN
    SELECT id INTO v_referrer_user_id FROM public.app_users
      WHERE telegram_id = v_referrer_chat_id LIMIT 1;
  END IF;

  -- Guard: referrer must be registered, and cannot be the buyer themselves
  IF v_referrer_user_id IS NULL OR v_referrer_user_id = NEW.user_id THEN
    RETURN NEW;
  END IF;

  SELECT COALESCE(SUM(
           oi.price * oi.quantity * (p.referral_cashback_percent / 100.0)
         ), 0)
    INTO v_total
    FROM public.order_items oi
    JOIN public.products p ON p.id = oi.product_id
   WHERE oi.order_id = NEW.id
     AND p.referral_cashback_enabled = true
     AND p.referral_cashback_percent > 0
     AND p.referral_cashback_percent <= 100  -- sanity cap
     AND (
       p.product_type ILIKE '%ENVOIE POSTAL%'
       OR p.product_type ILIKE '%SERVICES%'
     );

  IF v_total <= 0 THEN RETURN NEW; END IF;

  -- Defensive cap: never reward more than the order total
  IF v_total > NEW.total THEN
    v_total := NEW.total;
  END IF;

  v_total := round(v_total, 2);
  IF v_total <= 0 THEN RETURN NEW; END IF;

  -- Atomic idempotent insert: credit the balance ONLY if the row was actually inserted.
  -- The unique(order_id) constraint guarantees a single payout per order, even under
  -- concurrent updates / race conditions.
  INSERT INTO public.referral_cashback_credits
    (order_id, referrer_user_id, buyer_user_id, amount_eur)
  VALUES (NEW.id, v_referrer_user_id, NEW.user_id, v_total)
  ON CONFLICT (order_id) DO NOTHING;

  GET DIAGNOSTICS v_rows = ROW_COUNT;

  IF v_rows > 0 THEN
    UPDATE public.app_users
       SET balance_eur = COALESCE(balance_eur, 0) + v_total
     WHERE id = v_referrer_user_id;
  END IF;

  RETURN NEW;
END;
$$;

-- 5) Recreate trigger as AFTER, scoped to status changes on UPDATE
DROP TRIGGER IF EXISTS trg_award_referral_cashback ON public.orders;
CREATE TRIGGER trg_award_referral_cashback
AFTER INSERT OR UPDATE OF status ON public.orders
FOR EACH ROW
EXECUTE FUNCTION public.award_referral_cashback_on_order();

-- ===== 20260701072900_b158fb70-aa0b-4960-a97c-95418ab58255.sql =====
-- Correction ponctuelle d'une commande de la boutique d'origine.
-- Contenu retiré (données personnelles d'un client) : sans effet sur une nouvelle installation.
SELECT 1;

-- ===== 20260701074713_b7076ffe-7640-4778-9384-2c20aaf56cca.sql =====
CREATE OR REPLACE FUNCTION public.reserve_paypal_ff_transaction_id(
  _transaction_id text,
  _order_id uuid DEFAULT NULL,
  _user_id uuid DEFAULT NULL,
  _amount_eur numeric DEFAULT NULL,
  _source text DEFAULT 'unknown'
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_norm text;
  v_existing_order_id uuid;
BEGIN
  v_norm := public.normalize_paypal_ff_transaction_id(_transaction_id);
  IF v_norm = '' OR length(v_norm) < 8 THEN
    RETURN false;
  END IF;

  INSERT INTO public.paypal_ff_used_transaction_ids
    (normalized_transaction_id, original_transaction_id, first_order_id, first_user_id, amount_eur, source)
  VALUES (v_norm, _transaction_id, _order_id, _user_id, _amount_eur, coalesce(_source, 'unknown'))
  ON CONFLICT (normalized_transaction_id) DO NOTHING;

  IF FOUND THEN
    RETURN true;
  END IF;

  SELECT first_order_id
    INTO v_existing_order_id
  FROM public.paypal_ff_used_transaction_ids
  WHERE normalized_transaction_id = v_norm;

  -- Idempotence interne : l'IPN réserve l'ID puis le trigger orders le vérifie à nouveau.
  -- On accepte uniquement si l'ID appartient déjà à la même commande.
  IF _order_id IS NOT NULL AND v_existing_order_id IS NOT DISTINCT FROM _order_id THEN
    RETURN true;
  END IF;

  RETURN false;
END;
$$;

REVOKE ALL ON FUNCTION public.reserve_paypal_ff_transaction_id(text, uuid, uuid, numeric, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_paypal_ff_transaction_id(text, uuid, uuid, numeric, text) TO service_role;

-- ===== 20260701074758_b2f251e9-a17e-4af3-b6d9-cac54d15c6ec.sql =====
CREATE POLICY "No client access to paypal_ff_used_transaction_ids"
ON public.paypal_ff_used_transaction_ids
FOR ALL
TO anon, authenticated
USING (false)
WITH CHECK (false);

CREATE POLICY "No client access to paypal_ff_payment_attempts"
ON public.paypal_ff_payment_attempts
FOR ALL
TO anon, authenticated
USING (false)
WITH CHECK (false);

REVOKE ALL ON FUNCTION public.award_referral_cashback_on_order() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.award_referral_cashback_on_order() TO service_role;

-- ===== 20260701084447_c2ed4eda-f73e-4ac8-846f-d20e04a48d77.sql =====
CREATE OR REPLACE FUNCTION public.reserve_paypal_ff_transaction_id(
  _transaction_id text,
  _order_id uuid DEFAULT NULL::uuid,
  _user_id uuid DEFAULT NULL::uuid,
  _amount_eur numeric DEFAULT NULL::numeric,
  _source text DEFAULT 'unknown'::text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_norm text;
  v_existing_order_id uuid;
BEGIN
  v_norm := public.normalize_paypal_ff_transaction_id(_transaction_id);
  IF v_norm = '' OR length(v_norm) < 8 THEN
    RETURN false;
  END IF;

  INSERT INTO public.paypal_ff_used_transaction_ids
    (normalized_transaction_id, original_transaction_id, first_order_id, first_user_id, amount_eur, source)
  VALUES (v_norm, _transaction_id, _order_id, _user_id, _amount_eur, coalesce(_source, 'unknown'))
  ON CONFLICT (normalized_transaction_id) DO NOTHING;

  IF FOUND THEN
    RETURN true;
  END IF;

  SELECT first_order_id
    INTO v_existing_order_id
  FROM public.paypal_ff_used_transaction_ids
  WHERE normalized_transaction_id = v_norm
  FOR UPDATE;

  -- Idempotence stricte : une notification PayPal peut être rejouée.
  -- On accepte seulement si l'ID est déjà attaché à la même commande.
  IF _order_id IS NOT NULL AND v_existing_order_id IS NOT DISTINCT FROM _order_id THEN
    UPDATE public.paypal_ff_used_transaction_ids
       SET first_user_id = COALESCE(first_user_id, _user_id),
           amount_eur = COALESCE(amount_eur, _amount_eur),
           source = COALESCE(NULLIF(source, 'unknown'), coalesce(_source, 'unknown'))
     WHERE normalized_transaction_id = v_norm;
    RETURN true;
  END IF;

  -- Récupération sûre : ancienne réservation incomplète sans commande attachée.
  IF _order_id IS NOT NULL AND v_existing_order_id IS NULL THEN
    UPDATE public.paypal_ff_used_transaction_ids
       SET first_order_id = _order_id,
           first_user_id = COALESCE(first_user_id, _user_id),
           amount_eur = COALESCE(amount_eur, _amount_eur),
           source = coalesce(_source, source, 'unknown')
     WHERE normalized_transaction_id = v_norm
       AND first_order_id IS NULL;
    RETURN FOUND;
  END IF;

  RETURN false;
END;
$function$;

CREATE OR REPLACE FUNCTION public.enforce_unique_paypal_ff_txid_on_order()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_norm text;
  v_reserved boolean;
BEGIN
  IF NEW.paypal_ff_transaction_id IS NULL OR btrim(NEW.paypal_ff_transaction_id) = '' THEN
    RETURN NEW;
  END IF;

  v_norm := public.normalize_paypal_ff_transaction_id(NEW.paypal_ff_transaction_id);
  IF length(v_norm) < 8 THEN
    RAISE EXCEPTION 'PAYPAL_FF_TRANSACTION_INVALID_FORMAT' USING ERRCODE = '22023';
  END IF;
  NEW.paypal_ff_transaction_id := v_norm;

  IF TG_OP = 'INSERT' OR NEW.paypal_ff_transaction_id IS DISTINCT FROM OLD.paypal_ff_transaction_id THEN
    v_reserved := public.reserve_paypal_ff_transaction_id(
      v_norm,
      NEW.id,
      NEW.user_id,
      NEW.total,
      COALESCE('orders_trigger/' || NULLIF(NEW.paypal_ff_verified_via, ''), 'orders_trigger')
    );
    IF NOT v_reserved THEN
      RAISE EXCEPTION 'PAYPAL_FF_TRANSACTION_ALREADY_USED' USING ERRCODE = '23505';
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

-- ===== 20260703111927_8671b804-e673-4db0-b673-36669a995691.sql =====
ALTER TABLE public.site_settings ADD COLUMN IF NOT EXISTS home_layout text NOT NULL DEFAULT 'catalog' CHECK (home_layout IN ('catalog','home_page'));

-- ===== 20260703184656_e032f7bf-269c-418a-b530-4e7c494d9c61.sql =====
ALTER TABLE public.site_settings ADD COLUMN IF NOT EXISTS home_page_blocks jsonb;

-- ===== 20260704111805_612930d9-48a4-456e-91da-88c5c931c6a3.sql =====
ALTER TABLE public.site_settings ADD COLUMN IF NOT EXISTS home_announcements jsonb NOT NULL DEFAULT '[]'::jsonb;

-- ===== 20260704112427_7bd2705c-c48c-4e80-8530-6eafc5788bf3.sql =====
ALTER TABLE public.site_settings ADD COLUMN IF NOT EXISTS announcement_bg_color text; ALTER TABLE public.site_settings ADD COLUMN IF NOT EXISTS announcement_text_color text;

-- ===== 20260713102517_165ff5a5-e7ee-4ca7-a572-ff9ed593dcc2.sql =====
ALTER TABLE public.product_reviews ADD COLUMN IF NOT EXISTS images text[] NOT NULL DEFAULT '{}';

-- ===== 20260713104930_681c875f-785c-446d-8222-bd182c6eb167.sql =====
ALTER TABLE public.site_settings
  ADD COLUMN IF NOT EXISTS min_order_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS min_order_amount numeric(10,2) NOT NULL DEFAULT 0;

-- ===== 20260714112838_c6669034-39eb-4b83-b108-67bc5dcfbbd5.sql =====
UPDATE public.blog_posts SET content = $CONTENT$Ce guide vous accompagne pour configurer entièrement la **Home Page** de votre site PMv2 depuis le panel admin. La section **Home Page** vous permet de choisir quels **blocs** apparaissent sur la page d'accueil, dans quel **ordre**, avec combien d'éléments affichés, ainsi que de gérer la **bannière d'annonces** défilante sous le hero.

Pour y accéder : ouvrez votre **Profil**, entrez dans le **Panel Admin**, ouvrez le widget **Website**, puis la section **Site**, et enfin **Home Page**.


**__1. À quoi sert la section Home Page__**

Cette section contrôle la **composition** de la page d'accueil publique de votre site. Vous pouvez :

- **réorganiser** les blocs par glisser-déposer
- **activer / désactiver** chaque bloc individuellement
- **fixer le nombre d'éléments** affichés par bloc (1 à 50)
- **ajouter des annonces défilantes** sous le hero banner
- **personnaliser les couleurs** de la bannière d'annonces

Toutes les modifications sont **prévisualisées côté admin** et **appliquées à tous les visiteurs** dès la sauvegarde, avec cache local instantané.


**__2. Les 6 blocs disponibles__**

La Home Page est composée de 6 blocs modulables :

- **Catégories** accès rapide aux catégories de la boutique (par défaut : 8)
- **Best-sellers** produits épinglés en tête de gondole (par défaut : 12)
- **Nouveautés** derniers produits ajoutés au catalogue (par défaut : 12)
- **Avis clients** carrousel d'avis récents laissés par les utilisateurs (par défaut : 12)
- **Promotions** produits actuellement en promo (par défaut : 10)
- **Derniers articles** derniers articles publiés sur le blog (par défaut : 10)

Chaque bloc apparaît sous forme de **carte draggable** dans le panel avec son icône, son libellé, sa description et le nombre d'éléments configurés.


**__3. Réorganiser l'ordre des blocs__**

L'ordre affiché dans le panel = l'ordre affiché sur la page publique.

1. Attrapez la **poignée** (icône `⋮⋮` à gauche de la carte)
2. **Glissez** la carte vers le haut ou le bas
3. **Déposez-la** à la position souhaitée
4. Un contour néon indique la zone de dépôt active

Fonctionne au **clic-glisser** sur desktop et au **tap long + glisser** sur mobile / tablette.


**__4. Activer ou désactiver un bloc__**

À droite de chaque carte, un bouton `œil` permet de basculer la visibilité :

- **Œil ouvert** (bordure néon) le bloc est **visible** sur la page publique
- **Œil barré** (bordure grise) le bloc est **masqué**, sa carte apparaît en semi-transparence dans le panel

Un bloc désactivé reste dans l'ordre mais ne sera **pas affiché** aux visiteurs. Idéal pour préparer un bloc à l'avance sans le publier.


**__5. Modifier le nombre d'éléments affichés__**

Le bouton `crayon` de chaque carte ouvre une **popup** de configuration :

1. Cliquez sur l'icône `Pencil` à droite de la carte
2. Saisissez une valeur entre **1** et **50** dans le champ numérique
3. Ou cliquez sur un **preset rapide** : `6`, `12`, `18` ou `24`
4. La description de la carte se met à jour en temps réel (ex : `12 produits`)

Attention : afficher trop d'éléments par bloc rallonge le premier chargement de la page. Restez raisonnable (12 à 24) pour un maximum de fluidité.


**__6. La bannière d'annonces__**

Sous les blocs se trouve la section **Bannière d'annonces** qui gère les messages **défilants** affichés sous le hero banner de la page d'accueil.

Chaque annonce supporte un **formatage léger** de type markdown :

- `**texte**` pour du **gras**
- `*texte*` pour de l'*italique*
- `[libellé](https://exemple.com)` pour un lien cliquable

Utile pour annoncer une **promotion**, une **livraison offerte**, un **nouveau produit** ou rediriger vers un article de blog.


**__7. Personnaliser les couleurs de la bannière__**

Deux réglages contrôlent l'apparence du bandeau défilant :

- **Fond** couleur d'arrière-plan du bandeau
- **Texte** couleur du texte défilant

Pour chaque couleur, vous disposez de :

1. un **sélecteur natif** (carré coloré) pour choisir visuellement
2. un **champ HEX** (`#rrggbb`) pour saisir une valeur précise
3. une **palette de 12 presets** cliquables (fonds sombres, néons, alertes, etc.)
4. un **aperçu en direct** en bas du bloc qui montre le rendu final

Les couleurs par défaut sont `#0f172a` (fond) et `#e2e8f0` (texte).


**__8. Ajouter une annonce__**

1. Cliquez sur le bouton `+ Ajouter une annonce` en bas de la section
2. Une nouvelle carte vide apparaît avec un champ texte
3. Saisissez votre message (500 caractères maximum, compteur affiché à droite)
4. Le message est **actif par défaut** (œil ouvert)

Vous pouvez ajouter jusqu'à **30 annonces**. Elles défilent en boucle dans l'ordre.


**__9. Masquer ou supprimer une annonce__**

Chaque carte d'annonce dispose de deux boutons :

- **Œil** activer / désactiver le message sans le supprimer (utile pour les campagnes récurrentes)
- **Corbeille** supprimer définitivement le message

Une annonce désactivée est ignorée par le carrousel défilant mais reste éditable dans le panel.


**__10. Sauvegarder la configuration__**

Une fois toutes vos modifications terminées :

1. Cliquez sur le bouton bleu `Enregistrer la configuration` en bas de la page
2. Un toast `Configuration enregistrée` confirme la sauvegarde
3. Les nouveaux réglages sont **publiés immédiatement** pour tous vos visiteurs
4. Le cache local `site_settings_cache` est mis à jour pour un rechargement instantané

Sans sauvegarde, toutes vos modifications sont perdues au rechargement de la page.


**__11. Bonnes pratiques__**

Pour une Home Page performante et engageante :

- Placez vos blocs les plus **stratégiques** en haut (Catégories, Best-sellers)
- **Désactivez** temporairement un bloc plutôt que de le supprimer si vous prévoyez de le remettre
- Limitez les annonces défilantes à **3 ou 4 messages** actifs pour rester lisibles
- Testez le **contraste** fond / texte de la bannière (WCAG AA minimum recommandé)
- Utilisez des **liens courts** dans les annonces (les URLs longues cassent le défilé)
- Pour un lancement, activez le bloc **Nouveautés** avec une limite élevée (18-24)

La Home Page est votre **vitrine principale** : soignez son ordre, son rythme et ses messages pour maximiser la conversion.$CONTENT$,
updated_at = now()
WHERE id = '2797814a-7a7f-4eaf-b666-6892640d6901';

-- ===== 20260714114813_3a9c50b1-8b34-4a08-a648-bc9c1576c8bb.sql =====
UPDATE public.blog_posts SET content = $guide$La section **Montant minimum de commande** vous permet d'imposer un **sous-total minimum** au panier avant qu'un utilisateur puisse valider et payer sa commande. Utile pour rentabiliser la préparation, la logistique et les frais fixes.

Pour y accéder : ouvrez votre **Profil**, entrez dans le **Panel Admin**, ouvrez le widget **Boutique**, puis **Modes de paiement**, et enfin le bouton `Configurer le montant minimum de commande` en haut de la page.


**__1. À quoi sert le minimum d'achat__**

Le minimum d'achat **bloque la validation du panier** tant que le sous-total est **inférieur** au montant configuré.

- s'applique à **toute la boutique** (tous les produits, toutes les catégories)
- vérifié **côté client** (bouton de paiement désactivé) et **côté serveur** (edge functions de paiement)
- ne s'applique **pas** au rechargement de solde ni aux tickets meet-up
- basé sur le **sous-total produits** (hors frais de livraison éventuels)

Idéal pour éviter les micro-commandes non rentables ou fixer un panier moyen minimum.


**__2. Ouvrir la popup de configuration__**

Depuis le panel `Modes de paiement`, cliquez sur le bouton vert néon en haut :

`⚙ Configurer le montant minimum de commande`

Une popup s'ouvre avec deux réglages : un **interrupteur d'activation** et un **champ montant**.


**__3. Activer le minimum d'achat__**

En haut de la popup se trouve l'option :

- **Activer le minimum d'achat** — `Applicable à toute la boutique`

Basculez l'interrupteur pour **activer** (néon) ou **désactiver** (gris) la règle.

Lorsque désactivé, le champ montant reste éditable mais la contrainte n'est **pas appliquée** aux visiteurs — vous pouvez ainsi préparer la valeur avant un lancement.


**__4. Définir le montant minimum__**

Le champ **Montant minimum (€)** accepte une valeur numérique décimale.

1. Saisissez la valeur en euros (ex : `50`, `100`, `29.90`)
2. La valeur doit être **strictement supérieure à 0 €** pour être enregistrée
3. Si vous saisissez `0` ou une valeur invalide, un toast d'erreur `Saisissez un montant minimum supérieur à 0 €` bloque la sauvegarde

Vous pouvez enregistrer un montant même lorsque l'interrupteur est désactivé.


**__5. Enregistrer la configuration__**

Une fois vos réglages saisis :

1. Cliquez sur le bouton bleu `Enregistrer` en bas de la popup
2. Un toast de confirmation valide la sauvegarde
3. Les nouveaux réglages sont **publiés immédiatement** pour tous les visiteurs
4. Le bouton `Annuler` referme la popup **sans sauvegarder**

Sans clic sur `Enregistrer`, toutes vos modifications sont perdues à la fermeture.


**__6. Comportement côté utilisateur__**

Lorsque la règle est active et que le sous-total du panier est **inférieur** au montant configuré :

- un **encart d'avertissement** apparaît en bas du panier : `Minimum d'achat : XX.XX €`
- le bouton **Valider / Payer** est **désactivé** (grisé, non cliquable)
- l'utilisateur doit **ajouter des produits** jusqu'à atteindre le seuil pour continuer
- une fois le seuil atteint, l'avertissement disparaît et le paiement redevient possible

La règle est également revalidée **au moment du paiement** côté serveur pour empêcher tout contournement.


**__7. Cas d'usage recommandés__**

Quelques scénarios typiques :

- **Boutique premium** : seuil élevé (`100 €` à `200 €`) pour cibler les gros paniers
- **Rentabilité logistique** : seuil aligné sur vos coûts fixes de préparation (ex : `30 €`)
- **Lancement produit** : temporairement désactivé pour maximiser la conversion
- **Période de fêtes** : abaissé pour stimuler les commandes d'appoint

Adaptez la valeur à votre positionnement et à vos marges.


**__8. Bonnes pratiques__**

Pour un minimum d'achat efficace sans frustrer vos clients :

- **Communiquez** clairement le seuil dans une **annonce défilante** de la Home Page
- Fixez un montant **cohérent** avec le prix moyen de vos produits (2 à 3 fois le prix unitaire moyen)
- **Testez** différents seuils sur quelques semaines et suivez le **taux d'abandon panier**
- Utilisez la **désactivation temporaire** pendant les promotions plutôt que de repasser le montant à zéro
- Combinez avec un **coupon de livraison offerte** au-delà du seuil pour renforcer l'incitation
- **Prévenez** vos utilisateurs récurrents avant tout relèvement significatif du minimum

Le minimum d'achat est un levier simple mais puissant : ajustez-le finement pour équilibrer **volume de commandes** et **panier moyen**.$guide$, updated_at = now() WHERE id = '03323b0c-ba5c-4317-8673-677e21b6b865';

-- ===== 20260714154537_448511ad-5f7b-4191-a5c2-59674b050c72.sql =====
ALTER TABLE public.products DROP COLUMN IF EXISTS show_on_home;

-- ===== 20260714172213_a1dc3c48-ab12-4532-af8e-ca6c1da670e3.sql =====
ALTER TABLE public.categories
  ADD COLUMN IF NOT EXISTS image_url text,
  ADD COLUMN IF NOT EXISTS icon text,
  ADD COLUMN IF NOT EXISTS description text;

-- ===== 20260724205028_59b065b5-dc7c-49c6-9de3-d0788354f16a.sql =====
CREATE TABLE IF NOT EXISTS public.theme_palettes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  is_default boolean NOT NULL DEFAULT false,
  is_builtin boolean NOT NULL DEFAULT false,
  background text NOT NULL,
  foreground text NOT NULL,
  primary_color text NOT NULL,
  primary_foreground text NOT NULL,
  secondary text NOT NULL,
  accent text NOT NULL,
  muted text NOT NULL,
  muted_foreground text NOT NULL,
  border text NOT NULL,
  glow_violet text NOT NULL,
  glow_blue text NOT NULL,
  gradient_from text NOT NULL,
  gradient_to text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS theme_palettes_name_ci_idx
  ON public.theme_palettes (lower(name));

CREATE UNIQUE INDEX IF NOT EXISTS theme_palettes_one_default_idx
  ON public.theme_palettes (is_default) WHERE is_default;

GRANT SELECT ON public.theme_palettes TO anon, authenticated;
GRANT ALL ON public.theme_palettes TO service_role;

ALTER TABLE public.theme_palettes ENABLE ROW LEVEL SECURITY;

CREATE POLICY "public_read_theme_palettes"
  ON public.theme_palettes FOR SELECT
  USING (true);

CREATE POLICY "deny_write_theme_palettes"
  ON public.theme_palettes AS RESTRICTIVE FOR INSERT
  TO anon, authenticated WITH CHECK (false);

CREATE POLICY "deny_update_theme_palettes"
  ON public.theme_palettes AS RESTRICTIVE FOR UPDATE
  TO anon, authenticated USING (false) WITH CHECK (false);

CREATE POLICY "deny_delete_theme_palettes"
  ON public.theme_palettes AS RESTRICTIVE FOR DELETE
  TO anon, authenticated USING (false);

INSERT INTO public.theme_palettes (
  name, is_default, is_builtin,
  background, foreground, primary_color, primary_foreground,
  secondary, accent, muted, muted_foreground, border,
  glow_violet, glow_blue, gradient_from, gradient_to
)
SELECT
  'Cyan & Violet', true, true,
  COALESCE(t.background, '210 25% 8%'),
  COALESCE(t.foreground, '0 0% 95%'),
  COALESCE(t.primary_color, '265 85% 65%'),
  COALESCE(t.primary_foreground, '0 0% 100%'),
  COALESCE(t.secondary, '210 20% 16%'),
  COALESCE(t.accent, '280 70% 60%'),
  COALESCE(t.muted, '210 15% 20%'),
  COALESCE(t.muted_foreground, '210 10% 55%'),
  COALESCE(t.border, '265 30% 22%'),
  COALESCE(t.glow_violet, '265 90% 70%'),
  COALESCE(t.glow_blue, '220 85% 60%'),
  COALESCE(t.gradient_from, '265 85% 65%'),
  COALESCE(t.gradient_to, '220 85% 60%')
FROM (SELECT * FROM public.theme_settings WHERE id = 1) t
ON CONFLICT DO NOTHING;

INSERT INTO public.theme_palettes (
  name, is_default, is_builtin,
  background, foreground, primary_color, primary_foreground,
  secondary, accent, muted, muted_foreground, border,
  glow_violet, glow_blue, gradient_from, gradient_to
)
SELECT 'Cyan & Violet', true, true,
  '210 25% 8%','0 0% 95%','265 85% 65%','0 0% 100%',
  '210 20% 16%','280 70% 60%','210 15% 20%','210 10% 55%','265 30% 22%',
  '265 90% 70%','220 85% 60%','265 85% 65%','220 85% 60%'
WHERE NOT EXISTS (SELECT 1 FROM public.theme_palettes);

INSERT INTO public.theme_palettes (
  name, is_builtin,
  background, foreground, primary_color, primary_foreground,
  secondary, accent, muted, muted_foreground, border,
  glow_violet, glow_blue, gradient_from, gradient_to
) VALUES
  ('Néon Cyber', true,
   '210 25% 8%','0 0% 95%','280 100% 60%','0 0% 100%',
   '210 20% 16%','190 100% 55%','210 15% 20%','210 10% 55%','280 60% 30%',
   '280 100% 65%','190 100% 55%','280 100% 60%','190 100% 55%'),
  ('Magie Noire', true,
   '0 0% 4%','0 5% 92%','0 75% 45%','0 0% 100%',
   '210 20% 16%','285 60% 40%','0 10% 14%','210 10% 55%','0 40% 18%',
   '285 70% 50%','0 80% 50%','0 80% 45%','285 60% 35%'),
  ('Océan Profond', true,
   '215 50% 8%','0 0% 95%','200 100% 50%','0 0% 100%',
   '210 20% 16%','180 90% 50%','210 15% 20%','210 10% 55%','200 50% 25%',
   '220 100% 60%','180 100% 55%','200 100% 50%','180 90% 55%')
ON CONFLICT DO NOTHING;

CREATE TRIGGER update_theme_palettes_updated_at
  BEFORE UPDATE ON public.theme_palettes
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ===== 20260724205737_ffc417d9-f034-43e7-94af-75bbad3bfc02.sql =====

ALTER TABLE public.theme_palettes
  ADD COLUMN IF NOT EXISTS card text NOT NULL DEFAULT '210 20% 12%',
  ADD COLUMN IF NOT EXISTS card_foreground text NOT NULL DEFAULT '0 0% 95%',
  ADD COLUMN IF NOT EXISTS popover text NOT NULL DEFAULT '210 20% 12%',
  ADD COLUMN IF NOT EXISTS popover_foreground text NOT NULL DEFAULT '0 0% 95%',
  ADD COLUMN IF NOT EXISTS destructive text NOT NULL DEFAULT '0 84% 60%',
  ADD COLUMN IF NOT EXISTS destructive_foreground text NOT NULL DEFAULT '0 0% 98%';

ALTER TABLE public.theme_settings
  ADD COLUMN IF NOT EXISTS card text,
  ADD COLUMN IF NOT EXISTS card_foreground text,
  ADD COLUMN IF NOT EXISTS popover text,
  ADD COLUMN IF NOT EXISTS popover_foreground text,
  ADD COLUMN IF NOT EXISTS destructive text,
  ADD COLUMN IF NOT EXISTS destructive_foreground text;

-- Ajuste les palettes intégrées existantes pour rester cohérentes
UPDATE public.theme_palettes SET
  card = '220 40% 8%', card_foreground = '180 100% 90%',
  popover = '220 40% 8%', popover_foreground = '180 100% 90%',
  destructive = '350 90% 55%', destructive_foreground = '0 0% 98%'
WHERE is_builtin = true AND name ILIKE '%néon cyber%';

UPDATE public.theme_palettes SET
  card = '270 30% 10%', card_foreground = '280 30% 92%',
  popover = '270 30% 10%', popover_foreground = '280 30% 92%',
  destructive = '340 85% 55%', destructive_foreground = '0 0% 98%'
WHERE is_builtin = true AND name ILIKE '%magie noire%';

UPDATE public.theme_palettes SET
  card = '210 55% 12%', card_foreground = '190 60% 92%',
  popover = '210 55% 12%', popover_foreground = '190 60% 92%',
  destructive = '10 80% 55%', destructive_foreground = '0 0% 98%'
WHERE is_builtin = true AND name ILIKE '%océan%';

-- ===== 20260724213017_9f193ca3-ae6a-4f9b-853d-b476ea016a23.sql =====
CREATE TABLE public.custom_pages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  title text NOT NULL,
  description text,
  blocks jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_published boolean NOT NULL DEFAULT false,
  show_in_nav boolean NOT NULL DEFAULT false,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.custom_pages TO anon;
GRANT SELECT ON public.custom_pages TO authenticated;
GRANT ALL ON public.custom_pages TO service_role;

ALTER TABLE public.custom_pages ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Published pages are publicly readable"
ON public.custom_pages FOR SELECT
USING (is_published = true);

CREATE TRIGGER update_custom_pages_updated_at
BEFORE UPDATE ON public.custom_pages
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ===== 20260724223404_47eba6ae-139e-4dcc-a781-41bb5a02a007.sql =====
CREATE TABLE public.nav_menus (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  items jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_default boolean NOT NULL DEFAULT false,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.nav_menus TO anon;
GRANT SELECT ON public.nav_menus TO authenticated;
GRANT ALL ON public.nav_menus TO service_role;

ALTER TABLE public.nav_menus ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Nav menus are publicly readable"
ON public.nav_menus FOR SELECT
USING (true);

CREATE UNIQUE INDEX nav_menus_single_default ON public.nav_menus (is_default) WHERE is_default;

CREATE TRIGGER update_nav_menus_updated_at
BEFORE UPDATE ON public.nav_menus
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

INSERT INTO public.nav_menus (name, is_default, sort_order, items) VALUES (
  'Menu principal', true, 0,
  '[
    {"id":"menu","label":"Home","icon":"Home","kind":"tab","target":"menu"},
    {"id":"reviews","label":"Avis","icon":"Star","kind":"tab","target":"reviews"},
    {"id":"chat","label":"Tchat","icon":"MessageCircle","kind":"route","target":"/chat"},
    {"id":"faq","label":"Infos","icon":"HelpCircle","kind":"route","target":"/infos"},
    {"id":"contact","label":"Profil","icon":"User","kind":"tab","target":"contact"}
  ]'::jsonb
);

-- ===== 20260725000121_ea38d4fd-dd0f-4ceb-a7d8-f6fa1d3c68cc.sql =====
-- 1) Secret partagé pour les automatisations serveur (cron -> edge functions)
CREATE TABLE IF NOT EXISTS public.automation_secrets (
  id integer PRIMARY KEY DEFAULT 1,
  token text NOT NULL DEFAULT encode(gen_random_bytes(32), 'hex'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT automation_secrets_singleton CHECK (id = 1)
);

GRANT ALL ON public.automation_secrets TO service_role;
ALTER TABLE public.automation_secrets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "No client access to automation_secrets" ON public.automation_secrets;
CREATE POLICY "No client access to automation_secrets"
  ON public.automation_secrets
  AS RESTRICTIVE
  FOR ALL
  TO anon, authenticated
  USING (false)
  WITH CHECK (false);

INSERT INTO public.automation_secrets (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- 2) Réécrit les jobs cron Discord pour transmettre le secret dynamiquement
DO $do$
DECLARE
  j record;
  fn text;
  newcmd text;
BEGIN
  IF to_regclass('cron.job') IS NULL THEN
    RETURN;
  END IF;

  FOR j IN SELECT jobid, jobname, command FROM cron.job WHERE command LIKE '%functions/v1/discord-%'
  LOOP
    fn := substring(j.command from 'functions/v1/([a-zA-Z0-9_-]+)');
    IF fn IS NULL THEN CONTINUE; END IF;

    newcmd := format(
      $q$SELECT net.http_post(
        url := 'https://fjnlealojdadgtldlzyy.supabase.co/functions/v1/%s',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'x-automation-secret', (SELECT token FROM public.automation_secrets WHERE id = 1)
        ),
        body := '{}'::jsonb
      );$q$, fn);

    PERFORM cron.alter_job(j.jobid, command := newcmd);
  END LOOP;
END
$do$;

-- 3) PayPal FF : plus de lecture directe par les clients
DROP POLICY IF EXISTS "Anyone authenticated can read paypal_ff settings" ON public.paypal_ff_settings;
REVOKE ALL ON public.paypal_ff_settings FROM anon, authenticated;
GRANT ALL ON public.paypal_ff_settings TO service_role;

-- ===== 20260725190547_fe7eff8d-c5e8-4bcc-b1f7-3f08bf7fd02b.sql =====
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

-- ===== 20260725230457_ce719785-38f9-47fb-9159-e21e0c874095.sql =====
ALTER TABLE public.reseller_sources
  ADD COLUMN IF NOT EXISTS payout_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS payout_addresses jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS payout_addresses_synced_at timestamptz,
  ADD COLUMN IF NOT EXISTS payout_max_eur numeric NOT NULL DEFAULT 500;

CREATE TABLE IF NOT EXISTS public.reseller_payouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL,
  source_id uuid REFERENCES public.reseller_sources(id) ON DELETE SET NULL,
  source_label text,
  amount_eur numeric NOT NULL DEFAULT 0,
  items jsonb NOT NULL DEFAULT '[]'::jsonb,
  currency text,
  destination_address text,
  crypto_amount numeric,
  fee_eur numeric,
  txid text,
  status text NOT NULL DEFAULT 'pending',
  error text,
  attempts integer NOT NULL DEFAULT 0,
  sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS reseller_payouts_order_source_uniq
  ON public.reseller_payouts (order_id, source_id);
CREATE INDEX IF NOT EXISTS reseller_payouts_status_idx
  ON public.reseller_payouts (status, created_at DESC);

GRANT ALL ON public.reseller_payouts TO service_role;

ALTER TABLE public.reseller_payouts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_client_access" ON public.reseller_payouts
  AS RESTRICTIVE TO anon, authenticated
  USING (false) WITH CHECK (false);

CREATE TRIGGER reseller_payouts_set_updated_at
  BEFORE UPDATE ON public.reseller_payouts
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE OR REPLACE FUNCTION public.queue_reseller_payouts_on_delivery()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  r record;
BEGIN
  IF NEW.status <> 'livree' THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'livree' THEN RETURN NEW; END IF;

  FOR r IN
    SELECT s.id AS source_id,
           s.label AS source_label,
           round(SUM(
             (oi.price * oi.quantity)
             / (1 + (COALESCE((p.reseller_meta->>'markup_percent')::numeric, s.default_markup_percent, 0) / 100.0))
           )::numeric, 2) AS amount_eur,
           jsonb_agg(jsonb_build_object(
             'order_item_id', oi.id,
             'product_id', p.id,
             'product_name', COALESCE(p.reseller_meta->>'supplier_name', oi.product_name),
             'variant_label', oi.variant_label,
             'quantity', oi.quantity,
             'sale_price', oi.price
           )) AS items
      FROM public.order_items oi
      JOIN public.products p ON p.id = oi.product_id
      JOIN public.reseller_sources s ON s.id = p.reseller_source_id
     WHERE oi.order_id = NEW.id
       AND s.is_active = true
       AND s.payout_enabled = true
       AND (p.product_type ILIKE '%ENVOIE POSTAL%' OR p.product_type ILIKE '%SERVICES%')
     GROUP BY s.id, s.label
  LOOP
    IF r.amount_eur > 0 THEN
      INSERT INTO public.reseller_payouts (order_id, source_id, source_label, amount_eur, items, status)
      VALUES (NEW.id, r.source_id, r.source_label, r.amount_eur, r.items, 'pending')
      ON CONFLICT (order_id, source_id) DO NOTHING;
    END IF;
  END LOOP;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS queue_reseller_payouts ON public.orders;
CREATE TRIGGER queue_reseller_payouts
  AFTER INSERT OR UPDATE OF status ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.queue_reseller_payouts_on_delivery();

-- ===== 20260725230508_9727bf54-3840-49de-8822-3f3ed05aa0ae.sql =====
REVOKE EXECUTE ON FUNCTION public.queue_reseller_payouts_on_delivery() FROM PUBLIC, anon, authenticated;

-- ===== 20260726000336_39bffb66-32ec-4b26-b29a-ee5b7f5c8efb.sql =====
CREATE TABLE IF NOT EXISTS public.reseller_sales (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  api_key_id uuid REFERENCES public.reseller_api_keys(id) ON DELETE SET NULL,
  api_key_label text,
  remote_order_ref text,
  buyer_shop text,
  amount_eur numeric NOT NULL DEFAULT 0,
  currency text,
  crypto_amount numeric,
  destination_address text,
  txid text,
  items jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'received',
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);
GRANT ALL ON public.reseller_sales TO service_role;
ALTER TABLE public.reseller_sales ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny_all_client_access" ON public.reseller_sales AS RESTRICTIVE TO anon, authenticated USING (false) WITH CHECK (false);
CREATE UNIQUE INDEX IF NOT EXISTS reseller_sales_key_order_uniq ON public.reseller_sales (api_key_id, remote_order_ref) WHERE remote_order_ref IS NOT NULL;
CREATE INDEX IF NOT EXISTS reseller_sales_created_idx ON public.reseller_sales (created_at DESC);
CREATE TRIGGER reseller_sales_set_updated_at BEFORE UPDATE ON public.reseller_sales FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ===== 20260726003927_e25e3aa1-9d86-44ab-8539-ed7f0610b15e.sql =====
ALTER TABLE public.reseller_sales
  ADD COLUMN IF NOT EXISTS shipping_info jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS fulfillment_status text;

CREATE TABLE IF NOT EXISTS public.reseller_order_forwards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL,
  source_id uuid REFERENCES public.reseller_sources(id) ON DELETE SET NULL,
  source_label text,
  items jsonb NOT NULL DEFAULT '[]'::jsonb,
  shipping_included boolean NOT NULL DEFAULT false,
  amount_eur numeric NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'sent',
  error text,
  sent_by uuid,
  sent_at timestamp with time zone,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS reseller_order_forwards_uniq
  ON public.reseller_order_forwards (order_id, coalesce(source_id::text, source_label));

GRANT ALL ON public.reseller_order_forwards TO service_role;

ALTER TABLE public.reseller_order_forwards ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_client_access" ON public.reseller_order_forwards
  AS RESTRICTIVE TO anon, authenticated
  USING (false) WITH CHECK (false);

CREATE TRIGGER reseller_order_forwards_set_updated_at
  BEFORE UPDATE ON public.reseller_order_forwards
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ===== 20260726011945_4a2960b1-11bd-4d88-9f7e-c3f045b07c3e.sql =====
ALTER TABLE public.reseller_sales
  ADD COLUMN IF NOT EXISTS tracking_number text,
  ADD COLUMN IF NOT EXISTS tracking_message text,
  ADD COLUMN IF NOT EXISTS tracking_sent_at timestamptz;

ALTER TABLE public.reseller_order_forwards
  ADD COLUMN IF NOT EXISTS tracking_number text,
  ADD COLUMN IF NOT EXISTS tracking_message text,
  ADD COLUMN IF NOT EXISTS tracking_received_at timestamptz,
  ADD COLUMN IF NOT EXISTS ticket_sent_at timestamptz;

-- ===== 20260726105637_50b08fe7-92ee-4d42-a04c-d78f4ecda5a0.sql =====
ALTER TABLE public.order_items
  ADD COLUMN IF NOT EXISTS reseller_source_id uuid,
  ADD COLUMN IF NOT EXISTS reseller_source_label text,
  ADD COLUMN IF NOT EXISTS reseller_unit_cost_eur numeric,
  ADD COLUMN IF NOT EXISTS reseller_markup_percent numeric,
  ADD COLUMN IF NOT EXISTS reseller_supplier_name text;

CREATE INDEX IF NOT EXISTS idx_order_items_reseller_source_label
  ON public.order_items (reseller_source_label);

UPDATE public.order_items oi
SET reseller_source_id = COALESCE(oi.reseller_source_id, p.reseller_source_id),
    reseller_source_label = COALESCE(
      oi.reseller_source_label,
      s.label,
      p.reseller_meta->>'supplier_label'
    ),
    reseller_unit_cost_eur = COALESCE(
      oi.reseller_unit_cost_eur,
      NULLIF(p.reseller_meta->>'reseller_price','')::numeric
    ),
    reseller_markup_percent = COALESCE(
      oi.reseller_markup_percent,
      NULLIF(p.reseller_meta->>'markup_percent','')::numeric,
      s.default_markup_percent
    ),
    reseller_supplier_name = COALESCE(
      oi.reseller_supplier_name,
      p.reseller_meta->>'supplier_name'
    )
FROM public.products p
LEFT JOIN public.reseller_sources s ON s.id = p.reseller_source_id
WHERE p.id = oi.product_id
  AND (
    p.reseller_source_id IS NOT NULL
    OR p.reseller_meta ? 'supplier_label'
    OR p.reseller_meta ? 'reseller_price'
  );

-- ===== 20260726122259_4bb08845-8d38-4dae-8c17-2a013526af34.sql =====
ALTER TABLE public.reseller_sales
  ADD COLUMN IF NOT EXISTS callback_url text,
  ADD COLUMN IF NOT EXISTS callback_secret text,
  ADD COLUMN IF NOT EXISTS tracking_pushed_at timestamptz,
  ADD COLUMN IF NOT EXISTS tracking_push_error text;

ALTER TABLE public.reseller_order_forwards
  ADD COLUMN IF NOT EXISTS callback_secret text,
  ADD COLUMN IF NOT EXISTS auto_ticket boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS ticket_tracking_hash text;

-- ===== 20260726172634_a136ed96-5e9d-4e71-8591-0f70e281e0ce.sql =====
CREATE TABLE IF NOT EXISTS public.reseller_archives (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scope text NOT NULL CHECK (scope IN ('sale', 'purchase')),
  ref text NOT NULL,
  archived_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (scope, ref)
);

GRANT ALL ON public.reseller_archives TO service_role;

ALTER TABLE public.reseller_archives ENABLE ROW LEVEL SECURITY;

CREATE POLICY "reseller_archives_deny_all"
ON public.reseller_archives
AS RESTRICTIVE
FOR ALL
TO anon, authenticated
USING (false)
WITH CHECK (false);

-- ===== 20260729213905_6bbbb8c6-a2d5-4d97-8261-67eef0f07992.sql =====
DROP POLICY IF EXISTS "Referrer can view own cashback credits" ON public.referral_cashback_credits;

ALTER TABLE public.referral_cashback_credits ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.referral_cashback_credits FROM anon, authenticated;
GRANT ALL ON public.referral_cashback_credits TO service_role;

CREATE POLICY "Deny all direct access to referral cashback credits"
ON public.referral_cashback_credits
AS RESTRICTIVE
FOR ALL
TO anon, authenticated
USING (false)
WITH CHECK (false);

-- ===== 20260729213919_40b3fa4a-8082-4575-b1a7-7e39522352f6.sql =====
DROP POLICY IF EXISTS "Deny all direct access to referral cashback credits" ON public.referral_cashback_credits;

CREATE POLICY "Deny all direct access to referral cashback credits"
ON public.referral_cashback_credits
FOR ALL
TO anon, authenticated
USING (false)
WITH CHECK (false);

-- ===== 20260731205633_776ac416-7b3c-4269-8d43-79b22e5f2cb9.sql =====
CREATE TABLE public.ticket_participants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL REFERENCES public.support_tickets(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  role text NOT NULL DEFAULT 'support',
  added_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (ticket_id, user_id)
);

CREATE INDEX idx_ticket_participants_ticket_id ON public.ticket_participants(ticket_id);
CREATE INDEX idx_ticket_participants_user_id ON public.ticket_participants(user_id);

GRANT ALL ON public.ticket_participants TO service_role;

ALTER TABLE public.ticket_participants ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_ticket_participants" ON public.ticket_participants
  AS RESTRICTIVE TO anon, authenticated
  USING (false) WITH CHECK (false);

-- ===== 20260801102602_45d789f1-5995-4846-9bf2-d18133fec5ee.sql =====
ALTER TABLE public.telegram_admin_notifications ADD COLUMN IF NOT EXISTS default_template text NOT NULL DEFAULT '';
ALTER TABLE public.telegram_user_notifications ADD COLUMN IF NOT EXISTS default_template text NOT NULL DEFAULT '';

INSERT INTO public.telegram_admin_notifications (event_key, label, description, message_template, default_template, is_enabled) VALUES
('order_created','Nouvelle commande','Notification envoyée à l''admin lorsqu''un utilisateur passe une nouvelle commande.',
'🛒 <b><u>NOUVELLE COMMANDE</u></b>
👤 Utilisateur : <b>{username}</b>

📦 Articles : {items_count}
💶 Total : <b>{total} €</b>

🆔 Commande : <code>{order_id}</code>

Une nouvelle commandes est disponible sur votre application. connectez-vous pour accéder à au panel administrateur !',
'🛒 <b><u>NOUVELLE COMMANDE</u></b>
👤 Utilisateur : <b>{username}</b>

📦 Articles : {items_count}
💶 Total : <b>{total} €</b>

🆔 Commande : <code>{order_id}</code>

Une nouvelle commandes est disponible sur votre application. connectez-vous pour accéder à au panel administrateur !', true),
('user_registered','Nouvelle inscription','Notification envoyée à l''admin lorsqu''un nouvel utilisateur crée un compte sur le site.',
'🎉 <b><u>INSCRIPTION</u></b>
👤 Utilisateur : <b>{username}</b>

Un nouvelle utilisateur c’est inscrit sur votre application. connectez-vous pour accéder à au panel administrateur',
'🎉 <b><u>INSCRIPTION</u></b>
👤 Utilisateur : <b>{username}</b>

Un nouvelle utilisateur c’est inscrit sur votre application. connectez-vous pour accéder à au panel administrateur', true),
('ticket_user_reply','Réponse utilisateur sur ticket','Notifie l''admin Telegram lorsqu''un utilisateur envoie une réponse dans un ticket support.',
'🎫 <b><u>TICKET SUPPORT</u></b>
👤 Utilisateur : <b>{username}</b>

Un utilisateur a répondu à dans un ticket. Connectez-vous pour voir la réponse.',
'🎫 <b><u>TICKET SUPPORT</u></b>
👤 Utilisateur : <b>{username}</b>

Un utilisateur a répondu à dans un ticket. Connectez-vous pour voir la réponse.', true),
('review_created','Nouvel avis produit','Notification envoyée à l''admin lorsqu''un utilisateur laisse un avis sur un produit.',
'⭐ <b><u>NOUVELLE REVIEW</u></b>
👤 Utilisateur : <b>{username}</b>
🌟 Note : <b>{rating}/5</b>

Une nouvelle avis est disponible sur votre application. connectez-vous pour accéder à au panel administrateur !',
'⭐ <b><u>NOUVELLE REVIEW</u></b>
👤 Utilisateur : <b>{username}</b>
🌟 Note : <b>{rating}/5</b>

Une nouvelle avis est disponible sur votre application. connectez-vous pour accéder à au panel administrateur !', true)
ON CONFLICT (event_key) DO UPDATE SET default_template = EXCLUDED.default_template;

INSERT INTO public.telegram_user_notifications (event_key, label, description, message_template, default_template, is_enabled) VALUES
('order_status_changed','Changement de statut de commande','Envoyé quand le statut d''une commande change (ex: payée, livrée, annulée)',
'📦 <b><u>COMMANDE MISE A JOUR</u></b>

Votre commande <code>{order_id_short}</code> est passée au statut : <b>{new_status}</b>

Un administrateur à changer le status de votre commande. Connectez-vous pour voir votre commande !',
'📦 <b><u>COMMANDE MISE A JOUR</u></b>

Votre commande <code>{order_id_short}</code> est passée au statut : <b>{new_status}</b>

Un administrateur à changer le status de votre commande. Connectez-vous pour voir votre commande !', true),
('wallet_credited','Rechargement wallet crédité','Envoyé quand un rechargement de wallet est confirmé et crédité',
'💰 <b><u>RECHARGEMENT WALLET</u></b>

Votre compte a été crédité de <b>{amount} €</b>. Nouveau solde : <b>{new_balance} €</b>

Un administrateur à effectuer le rechargement de votre wallet. Connectez-vous pour voir votre nouveau solde !',
'💰 <b><u>RECHARGEMENT WALLET</u></b>

Votre compte a été crédité de <b>{amount} €</b>. Nouveau solde : <b>{new_balance} €</b>

Un administrateur à effectuer le rechargement de votre wallet. Connectez-vous pour voir votre nouveau solde !', true),
('ticket_admin_reply','Réponse admin sur un ticket','Envoyé quand un administrateur répond à un ticket de support',
'🎫 <b><u>TICKET SUPPORT</u></b>

Un administrateur a répondu à votre ticket. Connectez-vous pour voir la réponse !',
'🎫 <b><u>TICKET SUPPORT</u></b>

Un administrateur a répondu à votre ticket. Connectez-vous pour voir la réponse !', true)
ON CONFLICT (event_key) DO UPDATE SET default_template = EXCLUDED.default_template;

-- ===== 20260801103209_7601cbd7-9123-493e-8bcc-2a26e68b3fde.sql =====
ALTER TABLE public.telegram_admin_notifications
  ADD COLUMN IF NOT EXISTS buttons jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS default_buttons jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE public.telegram_user_notifications
  ADD COLUMN IF NOT EXISTS buttons jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS default_buttons jsonb NOT NULL DEFAULT '[]'::jsonb;

UPDATE public.telegram_admin_notifications SET
  default_buttons = '[{"text":"📦 Voir la commande","url":"/?admin=orders&order={order_id}","type":"miniapp","row":0}]'::jsonb,
  buttons = CASE WHEN buttons = '[]'::jsonb THEN '[{"text":"📦 Voir la commande","url":"/?admin=orders&order={order_id}","type":"miniapp","row":0}]'::jsonb ELSE buttons END
WHERE event_key = 'order_created';

UPDATE public.telegram_admin_notifications SET
  default_buttons = '[{"text":"👥 Voir les utilisateurs","url":"/?admin=users","type":"miniapp","row":0}]'::jsonb,
  buttons = CASE WHEN buttons = '[]'::jsonb THEN '[{"text":"👥 Voir les utilisateurs","url":"/?admin=users","type":"miniapp","row":0}]'::jsonb ELSE buttons END
WHERE event_key = 'user_registered';

UPDATE public.telegram_admin_notifications SET
  default_buttons = '[{"text":"⭐ Voir les avis","url":"/?admin=reviews&product={product_id}","type":"miniapp","row":0}]'::jsonb,
  buttons = CASE WHEN buttons = '[]'::jsonb THEN '[{"text":"⭐ Voir les avis","url":"/?admin=reviews&product={product_id}","type":"miniapp","row":0}]'::jsonb ELSE buttons END
WHERE event_key = 'review_created';

UPDATE public.telegram_admin_notifications SET
  default_buttons = '[{"text":"🎫 Ouvrir le ticket","url":"/?admin=tickets&ticket={order_id}","type":"miniapp","row":0}]'::jsonb,
  buttons = CASE WHEN buttons = '[]'::jsonb THEN '[{"text":"🎫 Ouvrir le ticket","url":"/?admin=tickets&ticket={order_id}","type":"miniapp","row":0}]'::jsonb ELSE buttons END
WHERE event_key = 'ticket_user_reply';

UPDATE public.telegram_user_notifications SET
  default_buttons = '[{"text":"📦 Voir ma commande","url":"/?tab=contact&orders=1","type":"miniapp","row":0}]'::jsonb,
  buttons = CASE WHEN buttons = '[]'::jsonb THEN '[{"text":"📦 Voir ma commande","url":"/?tab=contact&orders=1","type":"miniapp","row":0}]'::jsonb ELSE buttons END
WHERE event_key = 'order_status_changed';

UPDATE public.telegram_user_notifications SET
  default_buttons = '[{"text":"👤 Voir mon profil","url":"/?tab=contact","type":"miniapp","row":0}]'::jsonb,
  buttons = CASE WHEN buttons = '[]'::jsonb THEN '[{"text":"👤 Voir mon profil","url":"/?tab=contact","type":"miniapp","row":0}]'::jsonb ELSE buttons END
WHERE event_key = 'wallet_credited';

UPDATE public.telegram_user_notifications SET
  default_buttons = '[{"text":"🎫 Voir le ticket","url":"/?tab=contact&orders=1&ticket={order_id}","type":"miniapp","row":0}]'::jsonb,
  buttons = CASE WHEN buttons = '[]'::jsonb THEN '[{"text":"🎫 Voir le ticket","url":"/?tab=contact&orders=1&ticket={order_id}","type":"miniapp","row":0}]'::jsonb ELSE buttons END
WHERE event_key = 'ticket_admin_reply';

-- ===== 20260803171639_97ac120c-56fe-41b3-bfa7-c5c817ce6549.sql =====
UPDATE blog_posts SET
excerpt = 'La section API Reseller vous permet d''ouvrir votre catalogue à une boutique partenaire : vous générez une clé revendeur, choisissez la remise fournisseur et les catégories accessibles, puis transmettez votre endpoint. Le partenaire importe vos produits et chaque vente vous revient automatiquement.',
content = $CT$Pour y accéder : ouvrez votre **Profil**, entrez dans le **Panel Admin**, ouvrez le widget **Boutique**, puis **Paramètres**, et enfin **API Reseller**.


**__1. À quoi sert l'API Reseller__**

L'API Reseller transforme votre boutique en **fournisseur** pour d'autres boutiques du même écosystème.

- vous créez une **clé revendeur** unique par boutique partenaire
- le partenaire **importe votre catalogue** (produits, images, déclinaisons, prix)
- il revend à ses propres tarifs et **vous transmet la commande** automatiquement
- vous gérez le **suivi colis**, il vous **règle en crypto** (BTC, LTC, ETH)

Chaque clé est indépendante : remise, catégories autorisées et activation se règlent boutique par boutique.


**__2. Communiquer votre endpoint__**

En haut de la page, un encart affiche l'**endpoint à communiquer à la boutique revendeuse**.

- si le secret `NAME_DOMAINE` est configuré, l'URL est affichée sur **votre domaine** (URL de marque)
- sinon, l'URL technique du backend est affichée
- le bouton `copier` place l'adresse dans le presse-papier

Transmettez cette URL **et** la clé revendeur au partenaire : ce sont les deux seuls éléments dont il a besoin.


**__3. Créer une clé revendeur__**

Le bloc `Nouvelle clé revendeur` contient quatre réglages :

1. **Nom du revendeur** — libellé interne obligatoire (ex : `Boutique Partenaire 74`)
2. **Remise revendeur (%)** — de `0` à `95`
3. **Catégories autorisées** — cliquez sur les catégories à ouvrir
4. **Notes** — champ libre optionnel (contact, conditions, rappel)

Cliquez ensuite sur `Générer la clé`.


**__4. Comprendre la remise revendeur__**

La remise définit le **prix fournisseur** que vous facturez au partenaire :

`Prix fournisseur = Prix public − remise %`

- avec un produit à `100 €` et une remise de `20 %`, le partenaire vous paie `80 €`
- le partenaire applique ensuite **sa propre marge** sur son site
- la remise s'applique à **toutes les déclinaisons** du catalogue autorisé
- elle reste **modifiable à tout moment** depuis la fiche de la clé

Une remise trop faible décourage le partenaire, trop forte rogne votre marge : `15 %` à `30 %` est la fourchette la plus courante.


**__5. Restreindre les catégories__**

Sous **Catégories autorisées**, chaque catégorie sélectionnée s'affiche en néon.

- **aucune sélection** = **tout le catalogue** est accessible
- une ou plusieurs sélections = le partenaire ne voit **que** ces catégories
- les produits hors périmètre sont **invisibles** à l'import comme à la commande

Pratique pour réserver certaines gammes à votre boutique ou tester un partenariat sur une seule catégorie.


**__6. Récupérer la clé générée__**

Après génération, un encart ambre affiche la clé complète.

1. Cliquez sur le bouton `copier` à droite du code
2. Transmettez-la au partenaire par un canal **privé et chiffré**
3. Cliquez sur `J'ai copié la clé` pour refermer l'encart

La clé n'est **jamais réaffichée** : seul son préfixe reste visible dans la liste. En cas de perte, révoquez-la et générez-en une nouvelle.


**__7. Gérer les clés existantes__**

Chaque clé apparaît dans une carte listant son nom, son préfixe et son état.

- **Badge `Active` / `Révoquée`** — état courant de la clé
- **Interrupteur** — coupe ou rétablit l'accès instantanément
- **Champ Remise (%)** — modifiez la valeur puis cliquez hors du champ pour enregistrer
- **Périmètre** — `Tout le catalogue` ou nombre de catégories ouvertes
- **Dernière utilisation** — date du dernier appel API, ou `Jamais utilisée`
- **Bouton `Révoquer` / `Réactiver`** — équivalent de l'interrupteur
- **Bouton `Supprimer`** — efface définitivement la clé après confirmation

Révoquer bloque immédiatement tout nouvel appel, sans supprimer l'historique des ventes.


**__8. Suivre l'activité du partenaire__**

Une fois la clé active, l'activité se consulte dans le panel **Service clients**, catégorie **Reseller** :

- **Ventes** — commandes reçues de vos partenaires, ajout du **suivi colis** et d'un **message de détails**
- **Achats** — commandes que vous avez transmises à vos propres fournisseurs
- **Transactions** — historique des règlements crypto entre boutiques

Le suivi saisi côté **Ventes** est transmis automatiquement au partenaire, puis relayé à son client final dans le **ticket support** de la commande.


**__9. Sécurité de l'API__**

Plusieurs garde-fous protègent vos échanges inter-boutiques :

- authentification par **clé secrète hachée** (jamais stockée en clair)
- **rate limiting** par clé et par IP sur chaque appel
- **nettoyage anti-XSS** de tous les champs transmis entre boutiques
- protections **anti-SSRF** sur les callbacks de suivi
- toute requête sans clé valide est **rejetée** avant lecture du catalogue

Ne partagez jamais une clé publiquement et créez **une clé distincte par partenaire** pour pouvoir en révoquer une sans impacter les autres.


**__10. Bonnes pratiques__**

Pour un partenariat revendeur sain et durable :

- **Une clé par boutique** — jamais de clé partagée entre plusieurs partenaires
- **Nommez clairement** vos clés et utilisez les notes pour consigner les conditions
- **Démarrez restreint** : une ou deux catégories, puis élargissez selon les résultats
- **Vérifiez la remise** avant transmission : elle conditionne directement votre marge
- **Surveillez `Dernière utilisation`** pour repérer les clés dormantes à révoquer
- **Renseignez le suivi rapidement** côté Ventes : le client final du partenaire l'attend dans son ticket
- **Révoquez plutôt que supprimer** en cas de doute : l'historique des ventes reste consultable

L'API Reseller démultiplie votre distribution sans effort marketing : soignez la remise, la réactivité sur le suivi et la sélection des partenaires.$CT$,
updated_at = now()
WHERE slug = 'guide-api-reseller-ajouter-un-reseller';

-- ===== 20260803172355_62d11dbf-01bd-4258-80a3-eb87fe1445b8.sql =====
UPDATE public.blog_posts SET
excerpt = 'La page Outils → Clé API Revendeur permet de relier une boutique fournisseur à la vôtre : vous renseignez son endpoint et sa clé revendeur, définissez votre marge de revente, testez la connexion, puis activez le paiement automatique en crypto de vos achats.',
content = $md$Pour y accéder : ouvrez votre **Profil**, entrez dans le **Panel Admin**, ouvrez le widget **Outils**, puis **Clé API Revendeur**.


**__1. À quoi sert cette page__**

Cette page est le **côté acheteur** de l''API Reseller : elle relie votre boutique aux boutiques **fournisseurs** dont vous revendez le catalogue.

- vous enregistrez une **boutique fournisseur** (endpoint + clé revendeur)
- vous importez ensuite son catalogue depuis **Boutique → Produits → Import revendeur**
- chaque vente est **transmise automatiquement** au fournisseur
- vous le **réglez en crypto** (BTC, LTC, ETH), manuellement ou automatiquement

À l''inverse, la page **Boutique → Paramètres → API Reseller** sert quand c''est **vous** le fournisseur.


**__2. Ce que le fournisseur doit vous donner__**

Deux informations, et deux seulement :

1. **L''endpoint API** — ex : `https://votre-fournisseur.fr/functions/v1/reseller-api`
2. **La clé revendeur** — elle commence par `rsk_live_…`

Le fournisseur les trouve dans son panel : **Boutique → Paramètres → API Reseller**. Si son secret `NAME_DOMAINE` est configuré, l''endpoint sera sur **son propre domaine** : c''est normal, la découverte automatique s''en charge.


**__3. Ajouter une boutique fournisseur__**

Le bloc `Ajouter une boutique fournisseur` contient quatre champs :

1. **Nom du fournisseur** — libellé interne obligatoire (ex : `DANNACA`)
2. **Endpoint API du fournisseur** — l''URL communiquée par le partenaire
3. **Clé API revendeur** — la clé `rsk_live_…`, stockée **chiffrée** et jamais réaffichée
4. **Marge par défaut (%)** — votre marge de revente, `30` par défaut

Cliquez sur `Enregistrer` : la boutique apparaît immédiatement dans la liste en dessous, avec le **préfixe de sa clé** affiché en badge.


**__4. Comprendre la marge par défaut__**

La marge est appliquée automatiquement à **tous les produits importés** de ce fournisseur :

`Prix de vente = Prix fournisseur + marge %`

- un produit acheté `80 €` avec une marge de `30 %` sera proposé `104 €`
- elle s''applique à **toutes les déclinaisons** du produit
- elle est **modifiable à tout moment** depuis la fiche du fournisseur (champ `Marge par défaut (%)`, enregistré dès que vous sortez du champ)
- elle reste **ajustable produit par produit** via le **slider de marge** dans l''éditeur de produit

Modifier la marge par défaut n''écrase pas les prix déjà importés : relancez `Sync prix` depuis l''import revendeur pour les recalculer.


**__5. Tester la connexion__**

Le bouton `Tester la connexion` vérifie la validité du couple endpoint + clé.

- **succès** — un message vert affiche le **nom de la boutique** fournisseur et la **remise** qu''elle vous accorde
- **échec** — un message rouge indique la cause : clé invalide, clé révoquée, endpoint injoignable

Testez toujours **avant** d''importer un catalogue : un import lancé sur une clé invalide ne remontera aucun produit.


**__6. Paiement auto du fournisseur__**

L''interrupteur **Paiement auto du fournisseur** déclenche l''envoi crypto du **prix d''achat** dès qu''une commande passe en « livrée ».

- à l''activation, les **adresses crypto** du fournisseur sont récupérées automatiquement
- les adresses détectées s''affichent en badges : `BTC`, `LTC`, `ETH`
- le bouton `Synchroniser les adresses crypto` les rafraîchit à tout moment
- **Plafond auto par paiement (€)** — au-delà de ce montant, le paiement **attend une validation manuelle**

Laissez l''interrupteur **désactivé** si vous préférez régler chaque commande à la main depuis **Service clients → Reseller → Achats** avec le bouton `Payer le revendeur`.


**__7. Suivre les paiements fournisseurs__**

La section **Paiements fournisseurs**, en bas de page, liste chaque règlement envoyé.

Chaque ligne affiche le fournisseur, le montant en euros, la commande concernée, la date, la crypto utilisée, l''adresse de destination, le `txid` et les frais réseau estimés.

Les statuts possibles :

- **En attente** — paiement mis en file, pas encore envoyé
- **En cours** — transaction en cours de diffusion
- **Envoyé** — transaction confirmée avec son `txid`
- **Validation requise** — montant au-dessus du plafond, à valider manuellement
- **Échec** — solde insuffisant, adresse absente ou erreur réseau
- **Annulé** — paiement abandonné manuellement

Le bouton `Actualiser` recharge la liste ; un paiement en échec peut être **relancé** ou **annulé**.


**__8. Supprimer un fournisseur__**

L''icône **corbeille** rouge supprime la boutique fournisseur après confirmation.

- la clé chiffrée est **effacée définitivement**
- les **produits déjà importés restent** dans votre boutique, mais ne se synchronisent plus
- l''historique des **achats et paiements** reste consultable

Pour couper temporairement une source, préférez retirer les produits de la vente plutôt que supprimer le fournisseur.


**__9. Et ensuite : importer le catalogue__**

Une fois la connexion validée, le flux complet est le suivant :

1. **Boutique → Produits → Import revendeur** : choisissez le fournisseur et importez les produits souhaités
2. `Sync prix` met à jour les tarifs d''achat, `Sync déclinaisons` rattrape les variantes manquantes
3. Un client commande → la vente est **transmise au fournisseur** automatiquement
4. Le fournisseur saisit le **suivi colis** → il est relayé au client dans son **ticket support**
5. Vous **réglez le fournisseur** en crypto, manuellement ou automatiquement

Tout se suit dans **Service clients → Reseller** : `Ventes`, `Achats`, `Transactions`.


**__10. Bonnes pratiques__**

- **Testez la connexion** systématiquement après avoir ajouté ou modifié une clé
- **Ne partagez jamais** la clé reçue : elle engage votre compte chez le fournisseur
- **Gardez un plafond raisonnable** sur le paiement auto pour éviter tout envoi crypto involontaire
- **Vérifiez votre solde wallet** avant d''activer le paiement automatique
- **Contrôlez la marge** avant mise en vente : le badge `BÉNÉFICE` de l''éditeur produit affiche le gain réel en euros
- **Relancez `Sync prix`** régulièrement : un fournisseur peut modifier ses tarifs
- **Demandez une nouvelle clé** au fournisseur en cas de doute plutôt que de continuer avec une clé exposée

Bien configurée, une boutique fournisseur vous ouvre un catalogue entier sans stock ni avance de trésorerie : soignez la marge, la réactivité sur le suivi et le règlement rapide de vos fournisseurs.$md$,
updated_at = now()
WHERE id = '0e032add-f923-44ea-9e62-58a243b25583';

-- ===== 20260803173152_0bdaa0b7-32fc-43f9-a0d1-e9eea67d82aa.sql =====
UPDATE public.blog_posts SET
title = 'Guide - API RESELLER - Importer des produits à votre boutique',
excerpt = 'La page Boutique → Produits → API / Import Reseller permet de charger le catalogue d''une boutique fournisseur, d''appliquer votre marge, d''importer les produits avec toutes leurs déclinaisons, puis de garder prix et variantes synchronisés.',
content = 'Pour y accéder : ouvrez votre **Profil**, entrez dans le **Panel Admin**, ouvrez le widget **Boutique**, puis **Produits** et enfin le bouton **API / Import Reseller**.


**__1. À quoi sert cette page__**

C''est l''écran d''**import de catalogue** : il récupère les produits d''une boutique **fournisseur** déjà reliée et les crée dans votre boutique avec **votre marge**.

- vous chargez le **catalogue distant** d''un fournisseur
- vous appliquez une **marge de revente** et une **catégorie cible**
- vous importez les produits **un par un**, avec **toutes leurs déclinaisons**
- vous gardez ensuite les **prix** et les **variantes** synchronisés

Prérequis : le fournisseur doit déjà être enregistré dans **Outils → Clé API Revendeur** (endpoint + clé `rsk_live_…`). Sans fournisseur, la page affiche simplement le message d''invitation à en ajouter un.


**__2. Charger le catalogue__**

En haut, l''onglet **Fournisseur** contient le sélecteur **Fournisseur** : choisissez la boutique source, puis cliquez sur `Charger le catalogue`.

- un toast confirme le nombre de produits récupérés (ex : `18 produits récupérés`)
- la ligne **Remise fournisseur accordée : X %** rappelle la remise que le partenaire vous consent sur son prix public
- si rien ne remonte : testez la connexion depuis **Outils → Clé API Revendeur**, la clé est peut-être révoquée

Le catalogue est chargé **en entier** (pagination automatique) : les boutiques à gros volume remontent tous leurs produits et toutes leurs variantes.


**__3. Régler la marge et la catégorie cible__**

Deux réglages apparaissent dès que le catalogue est chargé :

1. **Ta marge (%)** — pré-remplie avec la marge par défaut du fournisseur (`30` typiquement). Elle s''applique à **tous les tarifs** du produit importé.
2. **Catégorie cible** — où ranger les produits dans votre boutique : `Aucune`, une **catégorie fournisseur** (recréée chez vous), ou une de **vos catégories** existantes.

Le calcul affiché sur chaque carte est transparent :

`Revente = Achat + marge %`

Un produit à `80 €` d''achat avec `30 %` de marge s''affiche `Revente 104.00 €`. Modifiez la marge **avant** d''importer : elle est figée au moment de l''import (elle reste ajustable ensuite via le **slider de marge** dans l''éditeur de produit).


**__4. Filtrer et trier le catalogue__**

Le compteur `X produits sur Y` est accompagné du bouton icône **filtres** (curseurs) à droite. Il ouvre la popup **Filtres & tri** :

- **Recherche** — par nom de produit
- **Catégorie** — filtre sur les catégories du fournisseur
- **Import** — `tous`, `Non importés`, `Déjà importés`
- **Tri** — `Ordre du fournisseur`, `Nouveautés d''abord`, `Plus anciens d''abord`, `Prix : moins cher`, `Prix : plus cher`

Un point lumineux sur le bouton signale qu''un filtre est actif ; la croix à côté réinitialise tout d''un clic. Le bouton `Voir X produits` referme la popup.

Astuce : le filtre **Non importés** est le plus efficace pour reprendre un import en cours sur un gros catalogue.


**__5. Inspecter un produit avant de l''importer__**

Chaque carte affiche la vignette, le nom, les prix (`Public`, `Achat`, `Revente`) et un badge du nombre de **variantes**. Deux boutons icônes permettent de vérifier avant d''importer :

- **étiquettes** → popup **Variantes** : chaque déclinaison (`Key Lime`, `Cola`…) avec ses paliers de quantité (`1x`, `2x`, `5x`, `10x`) et pour chacun `Public`, `Achat` et éventuellement `Promo`
- **i** → popup **Infos** : description, images et détails du produit distant

Le **prix promo fournisseur**, quand il existe, est retenu comme **coût d''achat réel** : votre bénéfice affiché est donc juste.


**__6. Importer un produit__**

Le bouton `Importer` crée le produit dans votre boutique :

- nom, description, images et **toutes les déclinaisons** sont recopiés
- chaque tarif de chaque variante reçoit **votre marge**
- le produit est rattaché à la **catégorie cible** choisie
- un lien fournisseur est enregistré : c''est lui qui permettra la synchro et la transmission des ventes

Un toast confirme : `« Produit » importé à 104.00 €`. Le compteur de l''onglet **Importés** s''incrémente immédiatement.

L''import est **produit par produit** : c''est volontaire, pour garder la main sur ce que vous mettez en vente.


**__7. L''onglet Importés__**

L''onglet **Importés (n)** liste tout ce qui vient d''une API fournisseur. Chaque carte rappelle le **nom du fournisseur** et la **marge appliquée**, avec les mêmes boutons variantes et infos.

Trois actions en tête de liste :

- `Sync prix` — récupère les tarifs à jour chez le fournisseur et recalcule vos prix de vente avec la marge enregistrée
- `Sync déclinaisons` — rattrape les **variantes manquantes** et signale celles qui n''existent plus chez le fournisseur
- `Actualiser` — recharge simplement la liste

L''icône **lien barré** rouge **détache** le produit du fournisseur et le supprime de la boutique, après confirmation.


**__8. Garder son catalogue à jour__**

Un fournisseur fait vivre son catalogue : nouveaux paliers, promos, retraits.

- lancez `Sync prix` **régulièrement** : un prix d''achat qui monte sans resynchro mange votre marge
- lancez `Sync déclinaisons` après chaque **ajout de variantes** annoncé par le partenaire
- rechargez le catalogue et filtrez sur **Non importés** pour repérer les **nouveautés**
- vérifiez le badge `BÉNÉFICE` dans l''éditeur produit : il affiche le gain réel en euros

Une déclinaison supprimée chez le fournisseur reste chez vous : retirez-la manuellement pour éviter de vendre un produit indisponible.


**__9. Ce qui se passe après une vente__**

Un produit importé n''est pas une simple copie : il reste **relié** à la boutique source.

1. le client commande → la vente est **transmise automatiquement** au fournisseur
2. le fournisseur saisit le **suivi colis** → il est relayé au client dans son **ticket support**
3. vous **réglez le fournisseur** en crypto (BTC, LTC, ETH), manuellement ou automatiquement

Tout se suit dans **Service clients → Reseller** : `Ventes`, `Achats`, `Transactions`.


**__10. Bonnes pratiques__**

- **Réglez la marge avant d''importer**, pas après : vous éviterez une resynchro complète
- **Utilisez une catégorie cible** dès le premier import pour ne pas mélanger vos gammes
- **Ouvrez la popup variantes** avant d''importer un produit à nombreux paliers : c''est là qu''on repère les promos
- **Importez par lots courts** et vérifiez le rendu en boutique avant de continuer
- **Programmez un `Sync prix`** hebdomadaire minimum
- **Ne détachez un produit** qu''une fois les commandes en cours livrées
- **Gardez du solde** sur vos wallets crypto pour régler vos fournisseurs sans retard

Bien exploité, l''import revendeur vous donne un catalogue complet sans stock ni trésorerie immobilisée : la clé, c''est la rigueur sur la marge et la synchronisation.',
updated_at = now()
WHERE id = '7eeca28f-57b0-4ead-bf11-9213809076bc';

-- ===== 20260803173630_48eb6c07-638f-4ec7-a4af-a6df24c88f6b.sql =====
UPDATE public.blog_posts SET
excerpt = 'Un produit importé depuis une API revendeur s''édite comme les autres, avec en plus le slider de marge, les badges ACHAT et BÉNÉFICE sur chaque tarif, et un type de produit imposé par le fournisseur.',
content = 'Pour y accéder : ouvrez votre **Profil**, entrez dans le **Panel Admin**, ouvrez le widget **Boutique**, puis **Produits**, et cliquez sur le produit importé à modifier.


**__1. Reconnaître un produit importé__**

Dans la liste des produits comme dans l''éditeur, un badge bleu **API · NOM_DU_FOURNISSEUR** (ex : `API · DANNACA`) signale un produit relié à une boutique revendeur.

Vous pouvez aussi filtrer la liste sur la source **API Revendeur**, puis affiner par **fournisseur**.

Un produit importé reste **relié** à sa source : ses prix d''achat sont resynchronisables et ses ventes sont transmises automatiquement au fournisseur.


**__2. Les badges de prix : ACHAT et BÉNÉFICE__**

Sous le champ **Prix (€)**, trois informations apparaissent :

- **API · Fournisseur** — la boutique d''origine
- **ACHAT 80.00 €** — votre **coût réel** (le prix promo fournisseur est retenu quand il existe)
- **BÉNÉF. +24.00 €** — le gain en euros au prix de vente actuellement saisi
- **marge d''origine 30 %** — la marge appliquée au moment de l''import

Le bénéfice se recalcule **en direct** dès que vous modifiez un prix : c''est le repère à surveiller avant d''enregistrer.


**__3. Le slider « Marge de revente »__**

Juste en dessous, le bloc **Marge de revente (tous les tarifs)** propose un curseur de `0` à `300 %`.

- il applique la marge sur le **prix principal** et sur **toutes les déclinaisons** en une seule action
- le pourcentage courant s''affiche à droite (`30 %`)
- la base de calcul est le **prix d''achat figé à l''ouverture** de la fiche : bouger le curseur plusieurs fois ne cumule jamais les marges

C''est l''outil à utiliser pour repositionner un produit entier ; l''ajustement fin se fait ensuite tarif par tarif.


**__4. Ajuster les tarifs manuellement__**

Après avoir posé une marge globale, vous pouvez écraser n''importe quel montant à la main.

Dans la section **Types & déclinaisons de prix**, chaque palier (`1x`, `2x`, `5x`, `10x`…) dispose de deux champs :

- **PRIX** — le tarif barré / de référence
- **PROMO** — le tarif réellement payé par le client

Sous chaque champ, les badges **ACHAT** et **BÉNÉF.** se mettent à jour instantanément, y compris la version barrée quand un prix promo est actif. Un bénéfice qui passe au rouge ou proche de zéro signale une vente à perte.


**__5. Gérer les déclinaisons importées__**

Les déclinaisons (`Key Lime + Tutti Fruitti`, `Cola + cotton candy`…) sont recopiées telles quelles depuis le fournisseur.

- les **flèches** à gauche réordonnent une déclinaison ou un palier
- l''icône **copier** duplique un groupe complet
- la **corbeille** supprime un palier ou une déclinaison
- `+ Ajouter une déclinaison` crée un palier supplémentaire propre à votre boutique

Attention : une déclinaison supprimée ou ajoutée manuellement peut être **réécrite** par `Sync déclinaisons` depuis l''import revendeur. Faites vos suppressions en connaissance de cause.


**__6. Le type de produit est imposé__**

Pour un produit revendeur, la section **Type(s) de produit** affiche la mention **— imposé par le fournisseur revendeur** et un badge verrouillé (ex : `🔒 ENVOIE POSTAL`).

- le type est **synchronisé** avec la boutique source
- il conditionne les **modes de livraison** proposés au client dans le panier
- il n''est pas modifiable : c''est le fournisseur qui expédie

Si le type ne vous convient pas, la discussion se fait avec le partenaire, pas dans l''éditeur.


**__7. Les autres réglages, identiques aux produits classiques__**

- **Titre** et **Description** — libres, vous pouvez réécrire le texte du fournisseur pour votre audience
- **Cashback parrainage** — crédite un % au parrain (produits POSTAL & SERVICES, parrain inscrit)
- **Produit actif** — le désactiver le rend invisible côté boutique sans le supprimer
- **Best-Seller** — le met en avant en tête de boutique
- **Images** — vous pouvez remplacer ou compléter les visuels récupérés

Un bandeau rouge **« Produit désactivé (invisible côté boutique) »** vous rappelle en permanence l''état inactif.


**__8. Enregistrer ou annuler__**

Les deux boutons `Annuler` et `Enregistrer` sont **fixés en bas de page** et toujours accessibles.

- `Enregistrer` applique les changements et vous **ramène exactement au produit modifié** dans la liste
- `Annuler` abandonne les modifications et repositionne également la liste sur ce produit

Aucune modification n''est envoyée au fournisseur : vous ne changez que **votre** vitrine et **vos** prix.


**__9. Attention aux resynchronisations__**

Depuis **Boutique → Produits → API / Import Reseller**, onglet **Importés** :

- `Sync prix` **recalcule vos prix de vente** avec la marge enregistrée et **écrase vos ajustements manuels**
- `Sync déclinaisons` rattrape les variantes manquantes chez vous

Si vous avez soigné des tarifs à la main, notez-les : relancez la synchro seulement quand le fournisseur a réellement bougé ses prix, puis repassez sur vos exceptions.


**__10. Bonnes pratiques__**

- **Posez d''abord la marge globale**, ajustez ensuite les paliers stratégiques
- **Surveillez le badge BÉNÉFICE** sur chaque palier : c''est la seule vérité en euros
- **N''alignez pas vos prix promo** en dessous du prix d''achat fournisseur
- **Réécrivez la description** : un texte propre convertit mieux qu''un copier-coller fournisseur
- **Désactivez plutôt que supprimer** un produit temporairement indisponible chez le partenaire
- **Documentez vos tarifs manuels** avant tout `Sync prix`
- **Vérifiez le type imposé** : il détermine les modes d''envoi disponibles au panier

Bien réglé, un produit revendeur se pilote comme un produit maison : la marge se maîtrise au curseur, le bénéfice se lit d''un coup d''œil.',
updated_at = now()
WHERE id = '0bae99ab-12ee-4f0a-a098-4e338e63babd';

-- ===== 20260803174149_b657f297-bb8e-4664-95b8-ceb9c7c5af71.sql =====
UPDATE public.blog_posts SET
title = 'Guide - API RESELLER - Services clients',
excerpt = 'La rubrique Service clients → Reseller regroupe trois pages : Achats (vos commandes chez vos fournisseurs), Ventes (ce que vos revendeurs vous achètent) et Transactions (les paiements crypto reçus et envoyés).',
content = 'Pour y accéder : ouvrez votre **Profil**, entrez dans le **Panel Admin**, ouvrez le widget **Service clients**, puis la catégorie **Reseller**.


**__1. Les trois pages en un coup d''œil__**

- **Achats** — les commandes de vos clients portant sur des produits **importés d''un fournisseur** : à transmettre, à suivre, à payer
- **Ventes** — les commandes que **vos revendeurs** passent chez vous via vos clés API : à expédier et à suivre
- **Transactions** — l''historique des **paiements crypto** reçus et envoyés entre boutiques

Les trois pages partagent la même ergonomie : **statistiques en tête**, **bouton filtres** (icône curseurs), **basculement archives** (icône carton) et **cartes dépliables** via la chevron.


**__2. ACHATS — Vous achetez chez un fournisseur__**

*Vous êtes le revendeur : un client a commandé chez vous un produit importé.*

**2.1 · Ce que la page affiche**

Deux statistiques en tête : **Coût fournisseurs** (ce que vous devez) et **Marge estimée** (votre gain sur ces commandes). Chaque carte reprend la commande client, le **fournisseur** concerné, les produits et déclinaisons, le montant à régler.

**2.2 · Transmettre la commande**

Tant que la commande n''est pas transmise, le bouton `Envoyer la commande au revendeur` apparaît en bas de la carte.

- la transmission est en principe **automatique** à l''achat du client
- en cas d''échec, la date et l''erreur s''affichent en rouge : relancez manuellement
- un toast confirme le nombre de produits envoyés

**2.3 · Récupérer et relayer le suivi**

Une fois transmise, la carte affiche le bloc de suivi :

- `Récupérer le suivi du revendeur` interroge le fournisseur et remonte le **numéro de suivi** et son **message privé** (visible admin uniquement)
- `Envoyer le suivi au client (ticket)` publie l''information dans le **ticket support** du client
- la date du dernier envoi est rappelée sous les boutons

Si le fournisseur modifie son suivi avant livraison, il est **retransmis automatiquement** au client.

**2.4 · Payer le fournisseur**

En bas de carte, `Payer le revendeur (montant)` ouvre la sélection de wallet :

- **BTC**, **LTC**, **ETH** — chaque ligne affiche le montant crypto estimé et les frais réseau
- une devise est grisée si votre **solde est insuffisant** ou si le fournisseur ne l''accepte pas
- si aucun wallet commun n''est disponible, un message rouge l''indique

Statuts possibles : `Paiement en cours…`, `Revendeur payé en BTC`, ou **« Commande livrée et revendeur payé »**.

**2.5 · Verrouillage**

Quand la commande est **livrée** (ou le ticket clos) **et** le fournisseur payé, les actions de suivi disparaissent : seul le statut final reste. C''est volontaire, pour éviter de renvoyer des informations inutiles au client.


**__3. VENTES — Un revendeur achète chez vous__**

*Vous êtes le fournisseur : une autre boutique vend vos produits.*

**3.1 · Ce que la page affiche**

Deux statistiques : **Ventes revendeurs** (nombre) et **Chiffre encaissé**. Chaque carte indique la **boutique acheteuse** (ou le libellé de la clé API utilisée), les produits, les déclinaisons et les champs de livraison transmis.

**3.2 · Renseigner le suivi**

Le bouton en bas de carte ouvre le formulaire de suivi :

1. **Numéro de suivi** — la référence transporteur
2. **Message de détails** — texte libre à destination du revendeur (transporteur, délai, remarque)

Au moins un des deux champs est requis. `Envoyer` transmet l''information au revendeur, qui pourra la relayer à son client dans son ticket support.

Vous pouvez **modifier le suivi** tant que la commande n''est pas finalisée : la mise à jour est repoussée automatiquement.

**3.3 · Verrouillage côté vendeur**

Dès que la commande est **livrée et payée** chez votre revendeur, le formulaire est verrouillé et un **badge de statut** vous en informe. Plus rien à faire : la vente est close.


**__4. TRANSACTIONS — Les paiements crypto__**

**4.1 · Ce que la page affiche**

Deux statistiques : **Reçu** et **Envoyé**, en euros. Chaque ligne est un mouvement crypto entre votre boutique et une boutique partenaire.

- **Encaissé** — un revendeur vous a réglé
- **En attente / En cours / Envoyé / Validation requise / Échec / Annulé** — le cycle d''un paiement sortant

**4.2 · Le détail d''un paiement**

La chevron déplie la ligne et affiche : la **crypto** utilisée, l''**adresse de destination**, le **txid**, les **frais réseau estimés**, le nombre de **tentatives** et le **message d''erreur** éventuel.

**4.3 · Relancer un paiement**

Un paiement en **échec** ou en **validation requise** (montant au-dessus de votre plafond auto) peut être **relancé** depuis sa fiche, avec choix de la devise comme dans la page Achats. Un paiement déjà envoyé pour cette commande est refusé : pas de double règlement possible.


**__5. Filtres, recherche et archives__**

Sur les trois pages :

- le bouton **filtres** ouvre la popup **Filtres & tri** : recherche libre (commande, produit, boutique, clé API), filtre par **partenaire** et par **statut**
- un point lumineux signale un filtre actif ; la croix réinitialise
- l''icône **carton** bascule entre les éléments **actifs** et **archivés**
- l''icône **archive** sur chaque carte range l''élément traité, avec **popup de confirmation** pour éviter les clics accidentels

Archiver ne supprime rien : tout reste consultable dans la vue Archives.


**__6. Bonnes pratiques__**

- **Traitez les Achats du plus ancien au plus récent** : le suivi client est ce qui génère le plus de tickets
- **Relayez le suivi dans le ticket** dès réception : le client n''a pas à réclamer
- **Payez vos fournisseurs rapidement** : c''est ce qui garantit votre priorité d''expédition
- **Côté Ventes, remplissez toujours le message de détails** : votre revendeur le transmet à son client
- **Vérifiez vos soldes wallets** avant de lancer une série de paiements
- **Contrôlez la page Transactions** après chaque envoi : un paiement en échec reste silencieux si vous ne le regardez pas
- **Archivez les commandes closes** pour garder une liste de travail lisible

Bien tenue, cette rubrique est le poste de pilotage de toute votre activité inter-boutiques : rien ne doit y rester en attente plus de 24 h.',
updated_at = now()
WHERE id = '8ca078c2-f7c5-4e32-ba5d-36fa17502822';

-- ===== 20260803175657_e9e07814-9dde-4f94-b703-32ab97b74d3e.sql =====
UPDATE public.blog_posts SET
excerpt = $ex$La Home Page est la page système du Page Builder : elle pilote l'ordre, l'affichage et le contenu des blocs de votre page d'accueil, ainsi que la bannière d'annonces défilantes.$ex$,
content = $ct$Pour y accéder : ouvrez votre **Profil**, entrez dans le **Panel Admin**, ouvrez le widget **Website**, puis l'onglet **Page Builder** et enfin la page **Home Page (system)**.

La Home Page est une page **système** : elle ne peut être ni supprimée ni renommée, mais tout son contenu est configurable. C'est la première page que voient vos visiteurs — elle mérite dix minutes de réglage soigné.


**__1. Comprendre la page__**

L'écran se divise en deux parties :

- en haut, la **liste des blocs** de la page d'accueil, réorganisables par glisser-déposer
- en bas, la **bannière d'annonces** (messages défilants sous le hero banner) avec ses couleurs

Rien n'est appliqué tant que vous n'avez pas cliqué sur **Enregistrer la configuration** en bas de page.


**__2. Les blocs disponibles__**

- **Catégories** — accès rapide aux catégories de la boutique
- **Best-sellers** — les produits marqués `Best-Seller` dans la fiche produit
- **Nouveautés** — les derniers produits ajoutés au catalogue
- **Promotions** — les produits possédant un prix promo actif
- **Avis clients** — carrousel des avis publiés et validés
- **Derniers articles** — les publications récentes du blog

Chaque bloc n'apparaît sur le site que s'il a du contenu : un bloc Promotions sans produit en promo reste invisible côté visiteur.


**__3. Réorganiser l'ordre des blocs__**

Saisissez la **poignée** (icône points à gauche) et faites glisser le bloc à la position voulue. L'ordre à l'écran est exactement l'ordre d'affichage sur la page d'accueil.

- fonctionne au **doigt sur mobile** comme à la souris
- le bloc déplacé s'éclaircit, la cible s'entoure d'un liseré lumineux
- pensez à **Enregistrer** : le glisser-déposer seul ne sauvegarde rien

*Conseil : placez en premier ce qui déclenche l'achat (Best-sellers ou Promotions), et laissez le blog en fin de page.*


**__4. Afficher ou masquer un bloc__**

L'icône **œil** à droite bascule le bloc entre **actif** et **masqué**. Un bloc masqué s'affiche en transparence dans la liste et disparaît totalement du site public.

Masquer vaut mieux que supprimer : vous récupérez le bloc et ses réglages d'un simple clic.


**__5. Éditer un bloc (icône crayon)__**

Le **crayon** déplie le panneau de réglages du bloc.

**5.1 · Nombre d'éléments affichés**

Champ numérique de **1 à 50**, avec les raccourcis **6 / 12 / 18 / 24**. Le résumé sous le titre du bloc rappelle en permanence la valeur choisie (ex. « Produits épinglés · 24 produits »).

**5.2 · Filtrer par catégorie**

- sur le bloc **Catégories** : sélectionnez les catégories à mettre en avant. Aucune sélection = **toutes** les catégories
- sur **Best-sellers**, **Nouveautés** et **Promotions** : restreignez l'affichage aux produits d'une ou plusieurs catégories

**5.3 · Choisir des produits précis**

Sur les blocs produits, le **sélecteur de produits** permet de composer une sélection manuelle. Important :

- une sélection manuelle est **prioritaire** sur le filtre catégories, qui devient alors grisé
- videz la sélection produits pour revenir au remplissage **automatique**

C'est l'outil idéal pour une mise en avant éditoriale (nouvelle collection, opération du week-end).


**__6. La bannière d'annonces__**

Les annonces sont les messages **défilants** affichés juste sous le hero banner.

**6.1 · Créer un message**

`Ajouter une annonce` crée un message vide (30 maximum). Chaque message accepte **500 caractères** et le formatage suivant :

- `**gras**`
- `*italique*`
- `[texte du lien](https://…)`

Exemple : `**Livraison offerte** dès 50€ ! [En savoir plus](https://…)`

**6.2 · Gérer les messages**

- l'icône **œil** active ou désactive un message sans le perdre
- l'icône **corbeille** le supprime définitivement
- un message **vide** est automatiquement retiré à l'enregistrement

**6.3 · Couleurs**

Deux réglages, **Fond** et **Texte** : pipette de couleur, saisie hexadécimale manuelle, ou palette de 12 teintes prêtes à l'emploi. L'**aperçu** juste en dessous montre le rendu réel avant enregistrement.

*Veillez au contraste : un texte clair sur fond sombre reste le plus lisible sur mobile.*


**__7. Enregistrer et vérifier__**

Le bouton **Enregistrer la configuration** sauvegarde blocs, annonces et couleurs en une seule fois. La configuration est aussi mise en cache localement : la page d'accueil se met à jour **immédiatement**, sans rechargement.

Après enregistrement, ouvrez la page d'accueil et vérifiez l'ordre, le nombre d'éléments et la lisibilité de la bannière sur mobile.


**__8. Réutiliser ces blocs ailleurs__**

Les mêmes blocs sont disponibles dans vos **pages personnalisées** du Page Builder : vous pouvez donc créer une page « Promos » ou « Nouveautés » qui reprend exactement la même mécanique de contenu, sans toucher à la Home Page.


**__9. Bonnes pratiques__**

- **Pas plus de 4 blocs actifs** : une page d'accueil courte convertit mieux qu'une page interminable
- **12 à 24 produits** par bloc : au-delà, le visiteur décroche
- **Une annonce à la fois** de préférence : trop de messages défilants tue le message
- **Mettez à jour la bannière** à chaque opération commerciale, et désactivez-la quand elle n'a plus rien à dire
- **Contrôlez le rendu mobile** après chaque modification : la majorité de votre trafic est sur téléphone
- **Utilisez la sélection manuelle de produits** pour les temps forts, et repassez en automatique ensuite

Bien réglée, la Home Page fait le tri à votre place : elle montre en trois écrans ce que vous avez de mieux à vendre.$ct$,
updated_at = now()
WHERE id = '47528916-66dc-48ee-9673-07d1dc24c257';

-- ===== 20260803175810_56b1bb12-2c0f-4416-98ef-ac4927f311e2.sql =====
UPDATE public.blog_posts SET
excerpt = $ex$La page Nav Menu du Page Builder pilote la barre de navigation flottante de votre site : boutons, icônes, liens, ordre, et gestion de plusieurs menus dont un défini par défaut.$ex$,
content = $ct$Pour y accéder : ouvrez votre **Profil**, entrez dans le **Panel Admin**, ouvrez le widget **Website**, puis l'onglet **Page Builder** et enfin la page **Nav Menu (system)**.

Le Nav Menu est la **barre flottante en bas de l'écran** que vos visiteurs voient sur toutes les pages utilisateur. C'est votre outil de navigation principal : chaque bouton y compte.


**__1. La liste des menus__**

L'écran d'accueil affiche tous vos menus. Chaque carte indique :

- le **nom** du menu
- le **nombre de boutons** qu'il contient
- un **aperçu des icônes** dans l'ordre réel d'affichage
- le badge **Par défaut** sur le menu actuellement utilisé par le site

Sous chaque carte : `Modifier`, l'icône **✓** (définir par défaut), l'icône **copie** (dupliquer) et l'icône **corbeille** (supprimer).

*Le menu par défaut ne peut pas être supprimé : définissez d'abord un autre menu comme défaut.*


**__2. Créer un nouveau menu__**

`Créer un nouveau menu` génère un menu nommé « Nouveau menu » **pré-rempli avec les 5 boutons standard** de la boutique :

- **Home** (onglet accueil produits)
- **Avis** (onglet avis)
- **Tchat** (page `/chat`)
- **Infos** (page `/infos`)
- **Profil** (onglet profil)

L'éditeur s'ouvre immédiatement. Vous partez donc toujours d'une base fonctionnelle, jamais d'une page blanche.


**__3. Dupliquer un menu__**

L'icône **copie** crée une copie complète du menu (nom, boutons, icônes, liens). C'est la bonne méthode pour **tester une variante** sans toucher au menu en production : dupliquez, modifiez la copie, puis définissez-la par défaut quand elle vous convient.


**__4. L'éditeur de menu__**

**4.1 · Nom du menu**

Champ libre en haut. Donnez des noms parlants : « Menu principal », « Menu promo Noël », « Menu sans tchat ».

**4.2 · Aperçu en direct**

Juste en dessous, l'**aperçu** reproduit la barre flottante réelle (forme pilule, halo néon) avec vos icônes dans l'ordre. Il se met à jour à chaque modification, avant même l'enregistrement.

**4.3 · La liste des boutons**

Chaque bouton est une carte comportant :

- **Libellé** — le nom du bouton
- **Icône** — une grille de plus de 35 icônes sélectionnables d'un clic
- **Type de lien** — Onglet accueil / Page du site / Lien externe
- **Destination** — variable selon le type choisi
- les flèches **↑ ↓** pour changer l'ordre, et la **corbeille** pour supprimer le bouton

`Ajouter un bouton` crée une nouvelle entrée. **8 boutons maximum** : au-delà, un message d'erreur s'affiche.


**__5. Les trois types de lien__**

**5.1 · Onglet accueil**

Bascule vers une section de la page d'accueil sans changer de page. Trois destinations possibles :

- **Accueil (produits)** — le catalogue
- **Avis** — la section avis clients
- **Profil** — l'espace utilisateur

**5.2 · Page du site**

Un chemin interne de votre site. Exemples : `/chat`, `/infos`, `/gifts`, `/referrals`, `/blog`, ou une page créée dans le Page Builder : `/p/mon-slug`.

**5.3 · Lien externe**

Une URL complète commençant par `https://` (Telegram, Discord, site partenaire). Elle s'ouvre hors de l'application.


**__6. Choisir les bonnes icônes__**

La grille propose des icônes classées par usage : navigation (Home, Compass, Grid), boutique (ShoppingCart, ShoppingBag, Tag, Package), communauté (MessageCircle, Users, Send), contenu (Newspaper, BookOpen, Image), compte (User, Wallet, Settings, LifeBuoy).

*Règle simple : une icône universellement comprise vaut mieux qu'une icône originale. Le visiteur ne lit pas les libellés sur mobile — il reconnaît les formes.*


**__7. Enregistrer__**

En bas de l'éditeur, deux boutons fixes :

- **Annuler** — ferme l'éditeur sans appliquer les changements
- **Enregistrer** — sauvegarde le menu et revient à la liste

Si le menu enregistré est le menu **par défaut**, la modification est visible **immédiatement** sur tout le site.


**__8. Définir le menu par défaut__**

L'icône **✓** sur une carte applique ce menu à l'ensemble des pages utilisateur. Un seul menu peut être par défaut à la fois : le badge se déplace automatiquement.

C'est ce mécanisme qui vous permet de **basculer instantanément** d'un menu à l'autre (période promo, ouverture d'un nouveau service, fermeture temporaire du tchat).


**__9. Bonnes pratiques__**

- **5 boutons est l'idéal**, 6 au maximum : au-delà, les icônes deviennent trop serrées sur un écran de téléphone
- **Gardez Home en premier et Profil en dernier** : c'est la convention que vos visiteurs connaissent
- **Placez au centre** ce que vous voulez pousser (tchat, promos, blog)
- **Dupliquez avant de modifier** un menu en production
- **Vérifiez chaque destination** après enregistrement : un chemin mal saisi mène à une page 404
- **Testez sur mobile réel** : l'aperçu est fidèle, mais rien ne remplace un vrai pouce sur un vrai écran
- **Conservez un menu de secours** (« Menu principal — sauvegarde ») pour revenir en un clic en cas de fausse manœuvre

Une barre de navigation courte, lisible et stable est l'un des leviers les plus rentables de votre boutique : c'est le seul élément visible sur 100 % des pages.$ct$,
updated_at = now()
WHERE id = 'bdb808f9-9a63-40bb-a927-34cba23bb3e3';

-- ===== 20260803175932_2c0b3146-fb2d-4037-a87a-bb20270138ee.sql =====
UPDATE public.blog_posts SET
excerpt = $ex$Le Page Builder permet de créer des pages complètes pour votre site : titres, textes, images, boutons, sections dynamiques de la boutique, hero banner et barre de navigation, le tout accessible via /p/votre-adresse.$ex$,
content = $ct$Pour y accéder : ouvrez votre **Profil**, entrez dans le **Panel Admin**, ouvrez le widget **Website**, puis l'onglet **Page Builder**.

Le Page Builder liste d'abord vos deux pages **Système** (Home Page et Nav Menu), puis toutes vos **pages personnalisées**. Chaque page publiée est accessible à l'adresse `/p/votre-slug`.


**__1. Créer une page__**

`Créer une nouvelle page` génère immédiatement une page « Nouvelle page » en **Brouillon** et ouvre l'éditeur plein écran.

Trois champs d'identité en haut de l'éditeur :

- **Titre de la page** — le nom affiché dans le panel et dans l'onglet du navigateur
- **Adresse (slug)** — la partie après `/p/` : lettres minuscules et tirets uniquement (`promo-ete`, `livraison`, `qui-sommes-nous`)
- **Description (SEO)** — le texte affiché dans les moteurs de recherche et les aperçus de partage

Le badge en haut à droite rappelle en permanence l'état : **Brouillon** ou **Publiée**.


**__2. Publier ou garder en brouillon__**

L'interrupteur **Page publiée** rend la page visible par les visiteurs. Tant qu'il est éteint, la page existe mais reste invisible du public : c'est le mode de travail recommandé pendant la construction.

Depuis la liste, l'icône **œil barré** bascule aussi l'état de publication en un clic.


**__3. Les blocs de contenu__**

Le contenu se construit par empilement de blocs. Six blocs de base :

- **Titre** (`H1`) — niveaux **H1 / H2 / H3**
- **Texte** (`T`) — zone de texte, **markdown supporté**
- **Image** — une ou plusieurs images
- **Bouton** — un ou plusieurs boutons d'action
- **Séparateur** — un trait de séparation
- **Espace** — un vide réglable de **8 à 120 px** au curseur

Chaque bloc dispose d'une poignée de tri, des flèches **↑ ↓** pour changer sa place, et d'une **corbeille**. Les blocs Titre, Texte, Image et Bouton offrent en plus un alignement **Gauche / Centre / Droite**.

**3.1 · Le bloc Image**

- collez une **URL** ou utilisez `Choisir depuis la bibliothèque` (votre bibliothèque média)
- ajoutez **plusieurs images** : elles s'affichent en **grille** côté visiteur, avec lecture en **carrousel plein écran** au clic
- réordonnez-les avec les flèches **← →** sur chaque vignette, supprimez-les avec la corbeille

**3.2 · Le bloc Bouton**

Un bloc peut contenir **plusieurs boutons**. Pour chacun : un **libellé** et une **URL** (lien interne comme `/p/contact` ou externe en `https://`). `Ajouter un bouton` empile les actions dans le même bloc.


**__4. Les blocs de la Home Page__**

La section **Blocs de la Home Page** ajoute à votre page les mêmes sections dynamiques que la page d'accueil :

**Catégories · Best-sellers · Nouveautés · Avis clients · Promotions · Derniers articles**

Chaque section dynamique se règle finement :

- **Nombre d'éléments affichés** — curseur de 1 à 50
- **Titre affiché** — un intitulé personnalisé (vide = titre par défaut)
- **Icône affichée** — au choix dans la grille d'icônes (vide = icône par défaut)
- **Catégories** — restreindre l'affichage à certaines catégories
- **Produits** — composer une sélection manuelle, **prioritaire** sur le filtre catégories (qui devient grisé)

C'est ce qui permet de créer une page « Promos du mois » ou « Nouvelle collection » entièrement autonome de la Home Page.


**__5. L'en-tête de page__**

Deux blocs spéciaux, toujours placés **en haut** de la page quoi qu'il arrive :

- **Hero Banner** — la même bannière visuelle que la page d'accueil
- **Annonces défilantes** — un bandeau de messages défilants, avec le même formatage `**gras**`, `*italique*` et `[lien](https://…)`

Leur position est verrouillée : inutile d'essayer de les déplacer, le builder les remonte automatiquement.


**__6. La Nav-Bar en bas de page__**

`Ajouter une Nav-Bar` fixe la barre de navigation flottante en bas de votre page. Elle est **toujours le dernier bloc** et reprend le menu défini par défaut dans **Nav Menu (system)**.

Sans ce bloc, le visiteur n'aura aucun moyen de navigation depuis votre page : pensez à l'ajouter sur toute page destinée au public.


**__7. L'aperçu__**

Le panneau **Aperçu**, en bas de l'éditeur, restitue le rendu réel de vos blocs au fur et à mesure. Il se met à jour instantanément, avant enregistrement.


**__8. Enregistrer__**

Les boutons **Annuler** et **Enregistrer** sont fixés en bas de l'écran :

- **Annuler** ferme l'éditeur sans appliquer les modifications
- **Enregistrer** sauvegarde la page et revient à la liste

Si le **slug** est déjà utilisé par une autre page, un message d'erreur vous le signale : choisissez-en un autre.


**__9. Gérer vos pages depuis la liste__**

Chaque carte affiche le titre, l'adresse `/p/slug`, le nombre de blocs et le badge **Publiée / Brouillon**, avec quatre actions :

- **Modifier** — rouvrir l'éditeur
- **œil barré** — publier / dépublier
- **flèche sortante** — ouvrir la page réelle dans un nouvel onglet
- **copie** — dupliquer la page entière (blocs compris), idéale pour créer une variante
- **corbeille** — supprimer définitivement, avec confirmation


**__10. Bonnes pratiques__**

- **Travaillez toujours en brouillon** et ne publiez qu'une fois l'aperçu satisfaisant
- **Un slug court et lisible** : `/p/livraison` vaut mieux que `/p/informations-livraison-2026`
- **Remplissez la description SEO** : c'est elle qui s'affiche sur Google et dans les partages
- **Un seul H1 par page**, puis des H2/H3 pour la structure
- **Ajoutez toujours la Nav-Bar** sur les pages publiques, sinon le visiteur est bloqué
- **Utilisez Espace et Séparateur** pour aérer : une page dense décourage la lecture mobile
- **Dupliquez une page réussie** plutôt que de repartir de zéro
- **Reliez vos pages** depuis le Nav Menu ou depuis un bloc Bouton : une page sans lien entrant n'est jamais vue

Bien utilisé, le Page Builder vous permet de créer landing pages, pages promo et pages d'information sans jamais toucher au code.$ct$,
updated_at = now()
WHERE id = '074d4cbf-5b99-43b4-bcf1-5be67f751b11';

-- ===== 20260804133243_c0951d5e-d6d8-4d73-bb68-31fc0c52e3a5.sql =====
ALTER TABLE public.categories
  ADD COLUMN IF NOT EXISTS exclusive_cart boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS reseller_hidden boolean NOT NULL DEFAULT false;

-- ===== 20260804221158_ae140e70-9f1f-410e-8888-a163ba9360f6.sql =====
CREATE TABLE public.mcp_api_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  key_prefix text NOT NULL,
  key_hash text NOT NULL UNIQUE,
  scopes text[] NOT NULL DEFAULT ARRAY['products:read','products:write']::text[],
  is_active boolean NOT NULL DEFAULT true,
  last_used_at timestamptz,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT ALL ON public.mcp_api_keys TO service_role;
ALTER TABLE public.mcp_api_keys ENABLE ROW LEVEL SECURITY;
CREATE POLICY "mcp_api_keys deny all" ON public.mcp_api_keys AS RESTRICTIVE FOR ALL USING (false) WITH CHECK (false);

-- ===== 20260804222746_9e880e1a-989a-44cd-9f67-cef71defabaa.sql =====
CREATE TABLE IF NOT EXISTS public.mcp_oauth_admins (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT ALL ON public.mcp_oauth_admins TO service_role;

ALTER TABLE public.mcp_oauth_admins ENABLE ROW LEVEL SECURITY;

CREATE POLICY "mcp_oauth_admins_deny_all"
ON public.mcp_oauth_admins
AS RESTRICTIVE
FOR ALL
USING (false)
WITH CHECK (false);

-- ===== 20260805124034_782d57a1-c9dc-4655-b492-52866c862fcb.sql =====
DROP TABLE IF EXISTS public.mcp_api_keys;

CREATE TABLE public.mcp_audit_log (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  actor_email TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT,
  ip TEXT,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);
CREATE INDEX mcp_audit_log_actor_time_idx ON public.mcp_audit_log (actor_email, created_at DESC);
GRANT ALL ON public.mcp_audit_log TO service_role;
ALTER TABLE public.mcp_audit_log ENABLE ROW LEVEL SECURITY;
CREATE POLICY "mcp_audit_log deny all" ON public.mcp_audit_log AS RESTRICTIVE FOR ALL USING (false) WITH CHECK (false);

-- ===== 20260805140235_58135953-93c4-4274-b379-3573218c5eeb.sql =====
CREATE TABLE IF NOT EXISTS public.mcp_tool_settings (
  tool_name text PRIMARY KEY,
  enabled boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.mcp_tool_settings TO service_role;
ALTER TABLE public.mcp_tool_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "mcp_tool_settings_deny_all" ON public.mcp_tool_settings AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

-- ===== 20260806144845_8647b2ce-9ff4-4293-858d-9993fbf9a822.sql =====
ALTER TABLE public.telegram_config
  ADD COLUMN IF NOT EXISTS support_bot_token_encrypted text,
  ADD COLUMN IF NOT EXISTS support_bot_username text,
  ADD COLUMN IF NOT EXISTS support_bot_name text,
  ADD COLUMN IF NOT EXISTS support_bot_enabled boolean NOT NULL DEFAULT false;

-- Profils "secrétariat" (comptes Telegram professionnels reliés au bot support)
CREATE TABLE IF NOT EXISTS public.telegram_secretary_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  telegram_id bigint UNIQUE,
  username text,
  display_name text NOT NULL,
  code text UNIQUE,
  is_active boolean NOT NULL DEFAULT true,
  is_default boolean NOT NULL DEFAULT false,
  auto_reply text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.telegram_support_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid REFERENCES public.telegram_secretary_profiles(id) ON DELETE SET NULL,
  contact_telegram_id bigint NOT NULL,
  contact_username text,
  contact_name text,
  chat_type text NOT NULL DEFAULT 'private',
  last_message_at timestamptz NOT NULL DEFAULT now(),
  last_message_preview text,
  unread_count integer NOT NULL DEFAULT 0,
  is_archived boolean NOT NULL DEFAULT false,
  is_blocked boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (contact_telegram_id)
);

CREATE TABLE IF NOT EXISTS public.telegram_support_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES public.telegram_support_conversations(id) ON DELETE CASCADE,
  telegram_message_id bigint,
  direction text NOT NULL CHECK (direction IN ('in','out')),
  body text,
  media_type text,
  media_file_id text,
  raw_update jsonb,
  is_read boolean NOT NULL DEFAULT false,
  is_deleted boolean NOT NULL DEFAULT false,
  edited_at timestamptz,
  sent_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_tg_support_msgs_conv ON public.telegram_support_messages (conversation_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tg_support_conv_last ON public.telegram_support_conversations (last_message_at DESC);

GRANT ALL ON public.telegram_secretary_profiles TO service_role;
GRANT ALL ON public.telegram_support_conversations TO service_role;
GRANT ALL ON public.telegram_support_messages TO service_role;

ALTER TABLE public.telegram_secretary_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.telegram_support_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.telegram_support_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "deny all secretary profiles" ON public.telegram_secretary_profiles;
CREATE POLICY "deny all secretary profiles" ON public.telegram_secretary_profiles AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
DROP POLICY IF EXISTS "deny all support conversations" ON public.telegram_support_conversations;
CREATE POLICY "deny all support conversations" ON public.telegram_support_conversations AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
DROP POLICY IF EXISTS "deny all support messages" ON public.telegram_support_messages;
CREATE POLICY "deny all support messages" ON public.telegram_support_messages AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

-- ===== 20260806173744_262c9065-3461-411c-90ad-0b5db43ae308.sql =====
ALTER TABLE public.telegram_secretary_profiles
  ADD COLUMN IF NOT EXISTS bot_token_encrypted text,
  ADD COLUMN IF NOT EXISTS bot_username text,
  ADD COLUMN IF NOT EXISTS bot_name text,
  ADD COLUMN IF NOT EXISTS bot_webhook_ok boolean NOT NULL DEFAULT false;

-- ===== 20260806175213_6bfaf505-715b-465a-8e72-be095d269f55.sql =====
ALTER TABLE public.telegram_support_conversations
  ADD COLUMN IF NOT EXISTS business_connection_id text,
  ADD COLUMN IF NOT EXISTS owner_telegram_id bigint;

-- ===== 20260806181054_4c29d0f3-4bc5-48a9-811e-df47a1052308.sql =====
ALTER TABLE public.telegram_support_messages
  ADD COLUMN IF NOT EXISTS reply_to_message_id BIGINT,
  ADD COLUMN IF NOT EXISTS reply_to_text TEXT,
  ADD COLUMN IF NOT EXISTS reply_to_author TEXT;

-- ===== 20260806184535_778b0bf5-539f-407f-bd36-c6a5a275dba5.sql =====
ALTER TABLE public.telegram_support_messages
  ADD COLUMN IF NOT EXISTS media_url text,
  ADD COLUMN IF NOT EXISTS media_mime text;

-- ===== 20260807213048_28a6be5d-6236-448f-9b3c-3af306b58012.sql =====
ALTER TABLE public.discord_member_events_config
  ADD COLUMN IF NOT EXISTS last_member_count integer;

-- ===== 20260808102731_b4af6246-6cba-4f9a-941f-0eeb360fb3e1.sql =====
-- Demo content disabled: fresh remixes must start with an empty catalogue/blog/FAQ.
-- INSERT INTO public.blog_posts (title, slug, content, excerpt, category_id, cover_image_url, author_name, is_published, published_at)
-- VALUES (
-- 'PMv2 - New Update 2.147.0',
-- 'pmv2-new-update-2-147-0',
-- 'Vous venez de passer sur la version **2.147.0** de PMv2. C’est la plus grosse mise à jour depuis la création de l’application : le cœur technique a été entièrement reconstruit, et une bonne partie de ce que vous utilisez tous les jours en profite directement. Voici l’essentiel, bloc par bloc, sans jargon.


-- **__1. Un site nettement plus rapide__**

-- Avant, votre navigateur téléchargeait l’application puis assemblait la page sous vos yeux. Maintenant, la page arrive **déjà construite depuis le serveur**.

-- Ce que vous gagnez :

-- - affichage quasi immédiat de l’accueil, des fiches produits et du blog ;
-- - fin des écrans vides et des contenus qui apparaissent par morceaux ;
-- - navigation instantanée entre les pages, même avec une connexion moyenne.


-- **__2. Vos images ne se retéléchargent plus__**

-- Les photos produits, bannières et visuels du blog sont désormais **gardés en mémoire par votre téléphone** pendant un an, et rechargés uniquement si la boutique les modifie réellement.

-- Résultat : beaucoup moins de données consommées, et une boutique qui s’ouvre vite même en 4G faible.


-- **__3. La boutique est enfin visible sur Google__**

-- Chaque page publique (accueil, produit, article de blog, avis, infos, CGU, pages personnalisées) possède maintenant **son propre titre, sa description et son aperçu de partage**.

-- Concrètement : quand vous partagez un lien sur Telegram, Discord ou WhatsApp, l’aperçu affiche le bon titre et la bonne image, au lieu d’un lien nu.


-- **__4. Les bots ne tombent plus au réveil__**

-- Toute la logique de l’application (connexion, panier, paiements, commandes, tickets, revendeurs, bots) tourne maintenant **au même endroit que le site**.

-- Ce que vous gagnez :

-- - plus de temps de démarrage à froid : le bot Telegram répond du premier coup ;
-- - les paiements crypto et PayPal sont traités sans latence d’attente ;
-- - une seule publication met tout à jour, plus rien ne peut être « oublié » en ligne.


-- **__5. Support client renforcé__**

-- Le nouveau **bot support Telegram en mode secrétariat** permet à l’équipe de répondre depuis un compte professionnel, avec photos, vidéos et documents, tout en gardant l’historique dans l’application.

-- Vos échanges restent **chiffrés** et les tickets peuvent réunir plusieurs intervenants sans jamais exposer l’identité du personnel support.


-- **__6. Panier et livraison plus intelligents__**

-- - Si votre panier mélange des produits venant de menus différents, l’application vous propose désormais **un mode d’envoi par groupe** au lieu de bloquer la commande.
-- - Les frais sont additionnés clairement avant paiement.
-- - Un montant **minimum d’achat** peut être exigé et s’affiche directement dans le panier.


-- **__7. Revendeurs : achats et ventes sous contrôle__**

-- Pour les boutiques connectées entre elles :

-- - import complet des déclinaisons et variantes de prix ;
-- - marge de revente réglable au curseur avec calcul du bénéfice en direct ;
-- - suivi de colis transmis du vendeur à l’acheteur, puis au client final via son ticket ;
-- - paiement du revendeur en BTC, ETH ou LTC, avec historique de transactions.


-- **__8. Un panel admin plus confortable__**

-- - Les en-têtes de page (statistiques, filtres, actions) restent fixes, seule la liste défile.
-- - Bouton flottant de retour en haut de page, qui se cache automatiquement quand le clavier est ouvert.
-- - Confirmation avant chaque archivage, pour éviter les clics accidentels.
-- - Constructeur de pages (**Page Builder**) et menu de navigation entièrement personnalisables.


-- **__9. Assistants IA connectés (optionnel)__**

-- Un serveur privé permet de connecter un assistant IA (ChatGPT, Claude…) à l’administration, avec **autorisation par e-mail**, activation outil par outil et journal complet des actions. Rien n’est accessible sans validation explicite de l’administrateur.


-- **__10. Sécurité et fiabilité__**

-- - Correction de la vérification Discord qui échouait sur certains comptes.
-- - Protection renforcée des échanges entre boutiques partenaires (aucune redirection non autorisée acceptée).
-- - Cagnotte de parrainage verrouillée côté serveur, commentaires de blog anonymisés.
-- - En cas d’incident serveur, une page d’erreur propre s’affiche au lieu d’un écran blanc.


-- **__En résumé__**

-- Vous ne verrez pas de bouleversement visuel : c’est volontaire. Ce que vous devez ressentir, c’est **un site plus rapide, plus léger en données, plus stable et mieux partageable**, avec un support et une gestion des commandes nettement plus fiables.

-- Merci de votre confiance — et bonne visite sur la nouvelle version.
-- ',
-- 'Tout ce que change la mise à jour 2.147.0 pour vous : site plus rapide, images en cache, partages soignés, bots plus fiables, support renforcé et panel admin repensé.',
-- '0aa6d887-7e82-41cf-90f8-4e4c0155b73c',
-- 'https://fjnlealojdadgtldlzyy.supabase.co/storage/v1/object/public/telegram-images/broadcast_1781557775904_0.jpeg',
-- 'Admin',
-- true,
-- now()
-- );

-- ===== 20260809190056_cd7adb1b-d3cf-4930-8f4a-1a90a155b748.sql =====
CREATE TABLE public.seo_settings (
  id integer PRIMARY KEY DEFAULT 1,
  site_title text NOT NULL DEFAULT '',
  title_template text NOT NULL DEFAULT '%page% — %site%',
  description text NOT NULL DEFAULT '',
  author text NOT NULL DEFAULT '',
  og_image text NOT NULL DEFAULT '',
  og_type text NOT NULL DEFAULT 'website',
  twitter_site text NOT NULL DEFAULT '',
  canonical_base text NOT NULL DEFAULT '',
  index_enabled boolean NOT NULL DEFAULT true,
  follow_enabled boolean NOT NULL DEFAULT true,
  noarchive boolean NOT NULL DEFAULT true,
  noimageindex boolean NOT NULL DEFAULT true,
  max_image_preview text NOT NULL DEFAULT 'large',
  max_snippet integer NOT NULL DEFAULT -1,
  verif_google text NOT NULL DEFAULT '',
  verif_bing text NOT NULL DEFAULT '',
  verif_yandex text NOT NULL DEFAULT '',
  verif_pinterest text NOT NULL DEFAULT '',
  jsonld_enabled boolean NOT NULL DEFAULT true,
  organization_name text NOT NULL DEFAULT '',
  organization_logo text NOT NULL DEFAULT '',
  sitemap_enabled boolean NOT NULL DEFAULT true,
  sitemap_include_blog boolean NOT NULL DEFAULT true,
  sitemap_include_pages boolean NOT NULL DEFAULT true,
  sitemap_include_products boolean NOT NULL DEFAULT false,
  robots_extra text NOT NULL DEFAULT '',
  stealth_mode boolean NOT NULL DEFAULT false,
  block_ai_bots boolean NOT NULL DEFAULT false,
  block_social_bots boolean NOT NULL DEFAULT false,
  stealth_exceptions text[] NOT NULL DEFAULT '{}',
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT seo_settings_single_row CHECK (id = 1)
);

GRANT ALL ON public.seo_settings TO service_role;

ALTER TABLE public.seo_settings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "seo_settings_service_role_only"
ON public.seo_settings
AS RESTRICTIVE
FOR ALL
USING (false)
WITH CHECK (false);

CREATE TRIGGER update_seo_settings_updated_at
BEFORE UPDATE ON public.seo_settings
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Amorçage NEUTRE : chaque boutique (remix) configure ses propres valeurs SEO
-- depuis Admin > Website > SEO. Aucune identité de marque n'est transportée ici :
-- les champs vides retombent automatiquement sur src/config/site-seo.ts (local).
INSERT INTO public.seo_settings (id)
VALUES (1)
ON CONFLICT (id) DO NOTHING;

-- ===== 20260810111955_d3984774-0a73-4fea-bd0e-8b6102fdec4c.sql =====
update public.blog_posts set content = $BODY$Vous venez de passer sur la version **2.154.0** de PMv2. Depuis la 2.147.0, il n’y a pas eu de grande refonte visible : ces mises à jour ont surtout servi à **réparer, alléger et fiabiliser** ce que vous utilisez tous les jours. Voici ce que ça change concrètement pour vous, bloc par bloc, sans jargon.


**__1. La bannière d’accueil se comporte enfin correctement__**

- Quand la boutique change son image ou sa vidéo d’accueil, vous voyez **immédiatement la nouvelle**. Avant, l’ancienne pouvait rester affichée plusieurs heures, parfois plusieurs jours.
- L’ancien visuel est effacé automatiquement de la mémoire de votre téléphone : plus de vieille bannière « collée » au retour sur le site.
- La photo et la vidéo s’affichent désormais **avec le même cadrage** : l’image n’est plus rognée ni zoomée.
- Et surtout : chaque boutique garde **sa propre bannière**. Une boutique ne peut plus afficher par erreur le visuel d’une autre.


**__2. Fin des écrans figés et des plantages__**

Sur certains téléphones et dans certaines applications intégrées, la boutique pouvait ralentir, se figer ou afficher une page blanche.

- La partie du site réservée à Telegram ne se charge plus **que si vous venez réellement de Telegram**. Ailleurs, elle ne gêne plus rien.
- Le site ne vous sert plus une ancienne version stockée en mémoire après une mise à jour.
- Si un incident survient malgré tout, vous voyez un écran lisible avec **« Réessayer »** et **« Accueil »** au lieu d’une erreur brute.


**__3. Une boutique plus rapide et plus légère en données__**

- Le panel d’administration et les thèmes alternatifs ne sont plus téléchargés par les visiteurs : ils ne servent qu’à l’équipe.
- Les scripts d’arrière-plan ne bloquent plus l’affichage de la page.
- Les photos de profil Telegram (tchat, avis, classement de parrainage) sont maintenant affichées **en direct depuis Telegram** au lieu d’être recopiées. Résultat : moins de données consommées, et un avatar toujours à jour quand vous le changez sur Telegram.


**__4. Le tchat de groupe réparé__**

- Répondre, modifier et supprimer un message **fonctionnent de nouveau**, sur mobile comme sur ordinateur.
- Quand une photo ou une vidéo est supprimée du tchat, le fichier est **réellement effacé**, et plus seulement le message. Plus aucun média supprimé ne reste accessible par lien direct.


**__5. Commandes, tickets et cadeaux : les petits pièges corrigés__**

- Vous ne pouvez plus ouvrir un ticket sur une **commande annulée** — vous pouvez toujours consulter celui qui existait déjà.
- Quand la boutique modifie le prix d’un produit, **votre cadeau associé est conservé** : il n’est plus supprimé par erreur.
- Le panier propose un **mode d’envoi par groupe** quand vos produits viennent de menus différents.


**__6. Navigation : on ne perd plus sa place__**

Quand vous ouvrez une commande, un ticket ou une fiche produit depuis une liste, puis revenez en arrière, vous retombez **exactement à l’endroit où vous étiez**. Fini le retour brutal en haut de la liste après un long défilement.


**__7. Visibilité sur le web pilotée par la boutique__**

La boutique dispose désormais d’un outil complet pour gérer son référencement : titre, description, image d’aperçu lors d’un partage de lien, plan du site.

Elle peut aussi activer un **mode discret** qui rend la boutique invisible des moteurs de recherche et des robots d’intelligence artificielle. Important : ce mode **ne bloque aucune fonctionnalité** — commandes, paiements, bots et support continuent de fonctionner normalement.


**__8. Des mises à jour livrées automatiquement__**

En coulisses, la diffusion des nouvelles versions vers les boutiques partenaires est devenue **entièrement automatique**. Pour vous, cela signifie une seule chose, mais elle compte : les corrections arrivent **plus vite et sans oubli**, sur toutes les boutiques en même temps.


**__En résumé__**

Cette série de mises à jour ne change pas l’allure du site — c’est voulu. Ce que vous devez ressentir : **moins de bugs, moins d’attente, moins de données consommées, et une boutique qui affiche toujours le bon contenu, le bon visuel et au bon endroit.**

Merci de votre confiance — et bonne visite.
$BODY$, updated_at = now() where slug = 'pmv2-new-update-2-154-0';

-- ===== 20260810120031_d1b8fe91-0e70-4974-b8ad-fc7197786be9.sql =====
-- 1) Generic confirm function
CREATE OR REPLACE FUNCTION public.confirm_crypto_invoice(
  _table text,
  p_invoice_id uuid,
  p_txid text,
  p_confirmations integer,
  p_amount_eur numeric
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_status text;
  v_user_id uuid;
  v_order_id uuid;
  v_amount numeric;
  v_new_balance numeric;
BEGIN
  IF _table NOT IN ('invoices','ltc_invoices','eth_invoices') THEN
    RETURN jsonb_build_object('result','invalid_table');
  END IF;

  EXECUTE format(
    'SELECT status, user_id, pending_order_id, amount_eur FROM public.%I WHERE id = $1 FOR UPDATE', _table
  ) INTO v_status, v_user_id, v_order_id, v_amount USING p_invoice_id;

  IF v_status IS NULL THEN
    RETURN jsonb_build_object('result','not_found');
  END IF;

  IF v_status = 'confirmed' THEN
    RETURN jsonb_build_object('result','already_confirmed','user_id',v_user_id,'pending_order_id',v_order_id,'amount_eur',v_amount);
  END IF;

  EXECUTE format(
    'UPDATE public.%I SET status=''confirmed'', txid=$2, confirmations=$3, confirmed_at=now(), amount_eur=$4 WHERE id=$1', _table
  ) USING p_invoice_id, p_txid, p_confirmations, p_amount_eur;

  IF v_order_id IS NOT NULL THEN
    UPDATE public.orders SET status='payee'
      WHERE id = v_order_id AND status IN ('en_attente','annulee');
    RETURN jsonb_build_object('result','order_paid','user_id',v_user_id,'pending_order_id',v_order_id,'amount_eur',p_amount_eur);
  ELSE
    UPDATE public.app_users SET balance_eur = COALESCE(balance_eur,0) + p_amount_eur
      WHERE id = v_user_id
      RETURNING balance_eur INTO v_new_balance;
    RETURN jsonb_build_object('result','wallet_credited','user_id',v_user_id,'amount_eur',p_amount_eur,'new_balance',v_new_balance);
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.confirm_crypto_invoice(text, uuid, text, integer, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_crypto_invoice(text, uuid, text, integer, numeric) TO service_role;

-- 2) Per-currency wrappers
CREATE OR REPLACE FUNCTION public.confirm_btc_invoice(p_invoice_id uuid, p_txid text, p_confirmations integer, p_amount_eur numeric)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT public.confirm_crypto_invoice('invoices', p_invoice_id, p_txid, p_confirmations, p_amount_eur)
$$;

CREATE OR REPLACE FUNCTION public.confirm_ltc_invoice(p_invoice_id uuid, p_txid text, p_confirmations integer, p_amount_eur numeric)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT public.confirm_crypto_invoice('ltc_invoices', p_invoice_id, p_txid, p_confirmations, p_amount_eur)
$$;

CREATE OR REPLACE FUNCTION public.confirm_eth_invoice(p_invoice_id uuid, p_txid text, p_confirmations integer, p_amount_eur numeric)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT public.confirm_crypto_invoice('eth_invoices', p_invoice_id, p_txid, p_confirmations, p_amount_eur)
$$;

REVOKE ALL ON FUNCTION public.confirm_btc_invoice(uuid, text, integer, numeric) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.confirm_ltc_invoice(uuid, text, integer, numeric) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.confirm_eth_invoice(uuid, text, integer, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_btc_invoice(uuid, text, integer, numeric) TO service_role;
GRANT EXECUTE ON FUNCTION public.confirm_ltc_invoice(uuid, text, integer, numeric) TO service_role;
GRANT EXECUTE ON FUNCTION public.confirm_eth_invoice(uuid, text, integer, numeric) TO service_role;

-- 3) 3h payment window
ALTER TABLE public.invoices ALTER COLUMN expires_at SET DEFAULT (now() + interval '3 hours');
ALTER TABLE public.ltc_invoices ALTER COLUMN expires_at SET DEFAULT (now() + interval '3 hours');
ALTER TABLE public.eth_invoices ALTER COLUMN expires_at SET DEFAULT (now() + interval '3 hours');

-- 4) Safer stale expiry
CREATE OR REPLACE FUNCTION public.expire_stale_pending_invoices()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_cutoff timestamptz := now() - interval '6 hours';
  v_order_ids uuid[];
BEGIN
  WITH upd AS (
    UPDATE public.invoices SET status='cancelled'
     WHERE status = 'pending' AND txid IS NULL AND created_at < v_cutoff
    RETURNING pending_order_id
  )
  SELECT array_agg(pending_order_id) FILTER (WHERE pending_order_id IS NOT NULL) INTO v_order_ids FROM upd;
  IF v_order_ids IS NOT NULL THEN
    UPDATE public.orders SET status='annulee' WHERE id = ANY(v_order_ids) AND status = 'en_attente';
  END IF;

  WITH upd AS (
    UPDATE public.ltc_invoices SET status='cancelled'
     WHERE status = 'pending' AND txid IS NULL AND created_at < v_cutoff
    RETURNING pending_order_id
  )
  SELECT array_agg(pending_order_id) FILTER (WHERE pending_order_id IS NOT NULL) INTO v_order_ids FROM upd;
  IF v_order_ids IS NOT NULL THEN
    UPDATE public.orders SET status='annulee' WHERE id = ANY(v_order_ids) AND status = 'en_attente';
  END IF;

  WITH upd AS (
    UPDATE public.eth_invoices SET status='cancelled'
     WHERE status = 'pending' AND txid IS NULL AND created_at < v_cutoff
    RETURNING pending_order_id
  )
  SELECT array_agg(pending_order_id) FILTER (WHERE pending_order_id IS NOT NULL) INTO v_order_ids FROM upd;
  IF v_order_ids IS NOT NULL THEN
    UPDATE public.orders SET status='annulee' WHERE id = ANY(v_order_ids) AND status = 'en_attente';
  END IF;
END;
$function$;

-- ===== 20260810143036_8e8ae153-a44c-4fa0-ac21-963ecff569c3.sql =====
UPDATE public.blog_posts
SET
  excerpt = 'Découvrez pourquoi PMv2 MARKET adopte un contrôle de licence, ce que cela change pour les boutiques aujourd’hui et comment cette évolution prépare un déploiement en un clic, sécurisé et constamment évolutif.',
  content = $ARTICLE$
**PMv2 MARKET entre dans une nouvelle étape de son développement.** Depuis la dernière mise à jour, l’application est protégée par un système de contrôle de licence conçu pour accompagner sa commercialisation, sécuriser sa distribution et préparer son évolution à long terme.

Cette évolution ne change pas la vocation de PMv2 MARKET : vous proposer une application complète, moderne et régulièrement améliorée pour gérer votre activité. Elle met en place un cadre plus solide afin que chaque installation soit autorisée, suivie et capable de recevoir les prochaines améliorations dans de bonnes conditions.


**__1. Pourquoi PMv2 MARKET adopte un contrôle de licence__**

PMv2 MARKET est un projet en constante évolution. Il comprend de nombreux outils, des mises à jour régulières, des améliorations de sécurité et des fonctionnalités destinées à simplifier la gestion d’une boutique en ligne.

Le contrôle de licence permet de mieux encadrer la mise à disposition de l’application. Il sert notamment à :

- accompagner la vente et l’activation des installations PMv2 MARKET ;
- s’assurer que chaque installation bénéficie d’un accès autorisé ;
- protéger le travail réalisé sur l’application et ses évolutions ;
- mieux organiser les mises à jour et le suivi des différentes installations ;
- construire une distribution plus fiable pour les futurs utilisateurs et partenaires.

Il ne s’agit pas de modifier votre boutique ni de limiter l’accès de vos clients au site. Cette protection concerne principalement la gestion de l’installation et son espace administrateur.


**__2. Ce que cela change concrètement aujourd’hui__**

Le système vérifie régulièrement l’état de la licence de l’installation. Tant que celle-ci est active, votre espace administrateur fonctionne normalement et vous pouvez continuer à gérer votre boutique comme avant.

En cas de licence suspendue ou arrivée à expiration, la protection s’applique uniquement à l’espace administrateur. Le site public, la boutique et la consultation des pages restent disponibles pour vos visiteurs et vos clients.

Cette séparation est importante :

- vos clients peuvent continuer à consulter la boutique ;
- les pages publiques restent accessibles ;
- l’activité visible côté visiteur n’est pas interrompue par une difficulté administrative ;
- l’espace de gestion est protégé jusqu’à la régularisation de la licence.

L’objectif est de protéger la distribution de l’application sans perturber inutilement l’expérience de vos utilisateurs.


**__3. Une protection pensée pour accompagner la croissance du projet__**

Le contrôle de licence ne doit pas être vu comme une simple restriction. Il constitue la base d’une organisation plus professionnelle autour de PMv2 MARKET.

Grâce à ce fonctionnement, nous pouvons mieux distinguer les installations autorisées, suivre leur état et faire évoluer le projet dans un cadre maîtrisé. Cette structure est également essentielle pour continuer à améliorer l’application sans perdre la cohérence entre les différentes boutiques qui l’utilisent.

Pour vous, cela signifie une application qui peut continuer à évoluer avec :

- des corrections plus régulières ;
- des améliorations de sécurité ;
- de nouvelles fonctions administratives ;
- des optimisations de performance ;
- une diffusion plus organisée des mises à jour.


**__4. Notre vision pour le futur : une installation en un clic__**

Le contrôle de licence est une première étape vers un objectif plus ambitieux : permettre à chaque utilisateur de déployer PMv2 MARKET sur son propre espace, de manière simple et rapide, idéalement en un seul clic.

À terme, nous souhaitons proposer une installation qui puisse être déployée directement sur l’hébergement choisi par l’utilisateur, tout en conservant un contrôle professionnel sur la distribution, l’activation et les mises à jour de l’application.

Cette approche doit permettre de réunir plusieurs avantages :

- une installation rapide, sans procédure complexe ;
- un environnement dédié à chaque boutique ;
- une meilleure maîtrise de l’hébergement ;
- une protection renforcée de la distribution du projet ;
- des mises à jour régulières sans devoir repartir de zéro ;
- une gestion claire des licences et des accès autorisés.

Le but n’est pas de figer l’application. Au contraire, nous voulons pouvoir proposer une solution installable facilement, mais qui reste vivante, suivie et capable de recevoir de nouvelles versions.


**__5. Une application déployée localement, mais toujours évolutive__**

L’un des enjeux majeurs de cette vision est de trouver le bon équilibre entre autonomie et évolution.

Chaque boutique pourrait disposer de son propre environnement, avec son hébergement et ses réglages, tout en continuant à bénéficier des améliorations officielles de PMv2 MARKET. Le contrôle de licence permet de préparer cette organisation et de garantir que les mises à jour sont distribuées dans un cadre cohérent.

Vous ne choisissez donc pas entre une application indépendante et une application suivie. L’objectif est de réunir les deux :

- une installation qui vous appartient dans son environnement de déploiement ;
- un produit qui continue de progresser grâce aux mises à jour ;
- un cadre de licence qui protège l’application et son évolution ;
- une gestion plus transparente des versions disponibles.


**__6. Ce que les utilisateurs peuvent attendre de cette évolution__**

Cette nouvelle étape prépare une expérience plus professionnelle pour les futurs utilisateurs de PMv2 MARKET. Elle doit nous permettre de mieux accompagner les installations, de mieux protéger le projet et de continuer à investir dans son développement.

À court terme, vous bénéficiez d’un espace administrateur encadré par une licence et d’une application publique qui continue de fonctionner normalement lorsque la licence rencontre un problème administratif.

À plus long terme, vous pourrez profiter d’un modèle de déploiement plus simple, plus autonome et plus flexible, tout en conservant l’accès aux évolutions régulières de PMv2 MARKET.


**__En résumé__**

Le contrôle de licence marque le début d’une nouvelle phase pour PMv2 MARKET. Il permet d’accompagner la vente de l’application, de protéger sa distribution et de préparer un futur déploiement en un clic.

Notre objectif est clair : proposer une application professionnelle, sécurisée et constamment évolutive, tout en offrant à chaque utilisateur un environnement de déploiement mieux maîtrisé.

**PMv2 MARKET ne se contente pas de fournir une boutique : le projet construit une solution complète, durable et capable d’évoluer avec les besoins de ses utilisateurs.**

Merci pour votre confiance et pour votre intérêt envers l’évolution de PMv2 MARKET.
$ARTICLE$,
  updated_at = now()
WHERE slug = 'pmv2-v2-market-licence';

-- ===== 20260810225740_bdc19cbe-d360-4d47-a57c-3456b315ffab.sql =====
ALTER TABLE public.app_users
  ADD COLUMN IF NOT EXISTS referred_by_user_id uuid,
  ADD COLUMN IF NOT EXISTS referred_by_chat_id bigint;

UPDATE public.app_users u
SET referred_by_user_id = COALESCE(u.referred_by_user_id, ti.referred_by_user_id),
    referred_by_chat_id = COALESCE(u.referred_by_chat_id, ti.referred_by_chat_id)
FROM public.telegram_interactions ti
WHERE u.telegram_id = ti.chat_id
  AND (ti.referred_by_user_id IS NOT NULL OR ti.referred_by_chat_id IS NOT NULL);

CREATE INDEX IF NOT EXISTS idx_app_users_referred_by_user_id ON public.app_users (referred_by_user_id);
CREATE INDEX IF NOT EXISTS idx_app_users_referred_by_chat_id ON public.app_users (referred_by_chat_id);

-- ===== 20260811224651_1d1c0de4-74cc-4785-9a58-70629c15bc24.sql =====
ALTER TABLE public.telegram_broadcast_jobs
  ADD COLUMN IF NOT EXISTS cursor_index integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS idempotency_key text,
  ADD COLUMN IF NOT EXISTS payload jsonb;

CREATE INDEX IF NOT EXISTS telegram_broadcast_jobs_idem_idx
  ON public.telegram_broadcast_jobs (idempotency_key, created_at DESC);

-- ===== 20260812035159_3efca80d-3499-48c5-bc14-2f9989d9af1d.sql =====
-- === Keys Storage =========================================================
CREATE TABLE public.key_packs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  description text,
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.key_packs TO service_role;
ALTER TABLE public.key_packs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "key_packs_deny_all" ON public.key_packs AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

CREATE TABLE public.key_pack_variants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pack_id uuid NOT NULL REFERENCES public.key_packs(id) ON DELETE CASCADE,
  label text NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  low_stock_threshold integer NOT NULL DEFAULT 5,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.key_pack_variants TO service_role;
ALTER TABLE public.key_pack_variants ENABLE ROW LEVEL SECURITY;
CREATE POLICY "key_pack_variants_deny_all" ON public.key_pack_variants AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

CREATE TABLE public.stored_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pack_id uuid NOT NULL REFERENCES public.key_packs(id) ON DELETE CASCADE,
  variant_id uuid NOT NULL REFERENCES public.key_pack_variants(id) ON DELETE CASCADE,
  value_encrypted text NOT NULL,
  value_hash text NOT NULL,
  note text,
  is_used boolean NOT NULL DEFAULT false,
  used_at timestamptz,
  order_id uuid,
  order_item_id uuid,
  user_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX stored_keys_variant_hash_key ON public.stored_keys(variant_id, value_hash);
CREATE INDEX stored_keys_variant_available_idx ON public.stored_keys(variant_id, is_used);
CREATE INDEX stored_keys_order_idx ON public.stored_keys(order_id);
GRANT ALL ON public.stored_keys TO service_role;
ALTER TABLE public.stored_keys ENABLE ROW LEVEL SECURITY;
CREATE POLICY "stored_keys_deny_all" ON public.stored_keys AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

CREATE TABLE public.stored_key_reveals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key_id uuid NOT NULL REFERENCES public.stored_keys(id) ON DELETE CASCADE,
  admin_id uuid,
  revealed_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.stored_key_reveals TO service_role;
ALTER TABLE public.stored_key_reveals ENABLE ROW LEVEL SECURITY;
CREATE POLICY "stored_key_reveals_deny_all" ON public.stored_key_reveals AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

CREATE TRIGGER key_packs_set_updated_at BEFORE UPDATE ON public.key_packs
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER key_pack_variants_set_updated_at BEFORE UPDATE ON public.key_pack_variants
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Liaison boutique
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS key_pack_id uuid REFERENCES public.key_packs(id) ON DELETE SET NULL;
ALTER TABLE public.product_variants ADD COLUMN IF NOT EXISTS key_variant_id uuid REFERENCES public.key_pack_variants(id) ON DELETE SET NULL;

-- Attribution atomique des clés
CREATE OR REPLACE FUNCTION public.claim_stored_keys(
  p_variant_id uuid,
  p_qty integer,
  p_order_id uuid,
  p_order_item_id uuid,
  p_user_id uuid
) RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_count integer := 0;
BEGIN
  IF p_qty IS NULL OR p_qty <= 0 THEN RETURN 0; END IF;

  WITH picked AS (
    SELECT id FROM public.stored_keys
     WHERE variant_id = p_variant_id AND is_used = false
     ORDER BY created_at
     FOR UPDATE SKIP LOCKED
     LIMIT p_qty
  )
  UPDATE public.stored_keys k
     SET is_used = true,
         used_at = now(),
         order_id = p_order_id,
         order_item_id = p_order_item_id,
         user_id = p_user_id
    FROM picked
   WHERE k.id = picked.id;

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

-- Livraison de toutes les lignes d'une commande (idempotent)
CREATE OR REPLACE FUNCTION public.deliver_stored_keys(p_order_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  r record;
  v_total integer := 0;
  v_user uuid;
BEGIN
  SELECT user_id INTO v_user FROM public.orders WHERE id = p_order_id;

  FOR r IN
    SELECT oi.id AS item_id, oi.quantity, pv.key_variant_id
      FROM public.order_items oi
      JOIN public.products p ON p.id = oi.product_id
      JOIN public.product_variants pv
        ON pv.product_id = p.id
       AND pv.label IS NOT DISTINCT FROM oi.variant_label
     WHERE oi.order_id = p_order_id
       AND p.key_pack_id IS NOT NULL
       AND pv.key_variant_id IS NOT NULL
  LOOP
    IF EXISTS (SELECT 1 FROM public.stored_keys WHERE order_item_id = r.item_id) THEN
      CONTINUE;
    END IF;
    v_total := v_total + public.claim_stored_keys(
      r.key_variant_id, COALESCE(r.quantity, 1), p_order_id, r.item_id, v_user
    );
  END LOOP;

  RETURN v_total;
END;
$$;

CREATE OR REPLACE FUNCTION public.deliver_stored_keys_on_paid()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF NEW.status IN ('payee','livree')
     AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM NEW.status)
  THEN
    PERFORM public.deliver_stored_keys(NEW.id);
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_deliver_stored_keys
AFTER INSERT OR UPDATE ON public.orders
FOR EACH ROW EXECUTE FUNCTION public.deliver_stored_keys_on_paid();

-- ===== 20260812035215_af2fdde5-3310-411a-b678-e1f58aca70ca.sql =====
REVOKE ALL ON FUNCTION public.claim_stored_keys(uuid, integer, uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.deliver_stored_keys(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.deliver_stored_keys_on_paid() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_stored_keys(uuid, integer, uuid, uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.deliver_stored_keys(uuid) TO service_role;

-- ===== 20260812035252_6c53663f-c2cc-4802-ada1-cde55e5acd63.sql =====
CREATE TABLE public.key_variant_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  variant_label text NOT NULL DEFAULT '',
  key_variant_id uuid NOT NULL REFERENCES public.key_pack_variants(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX key_variant_links_unique ON public.key_variant_links(product_id, variant_label);
GRANT ALL ON public.key_variant_links TO service_role;
ALTER TABLE public.key_variant_links ENABLE ROW LEVEL SECURITY;
CREATE POLICY "key_variant_links_deny_all" ON public.key_variant_links AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

CREATE OR REPLACE FUNCTION public.deliver_stored_keys(p_order_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  r record;
  v_total integer := 0;
  v_user uuid;
BEGIN
  SELECT user_id INTO v_user FROM public.orders WHERE id = p_order_id;

  FOR r IN
    SELECT oi.id AS item_id, oi.quantity, l.key_variant_id
      FROM public.order_items oi
      JOIN public.key_variant_links l
        ON l.product_id = oi.product_id
       AND l.variant_label = COALESCE(oi.variant_label, '')
     WHERE oi.order_id = p_order_id
  LOOP
    IF EXISTS (SELECT 1 FROM public.stored_keys WHERE order_item_id = r.item_id) THEN
      CONTINUE;
    END IF;
    v_total := v_total + public.claim_stored_keys(
      r.key_variant_id, COALESCE(r.quantity, 1), p_order_id, r.item_id, v_user
    );
  END LOOP;

  RETURN v_total;
END;
$$;

REVOKE ALL ON FUNCTION public.deliver_stored_keys(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.deliver_stored_keys(uuid) TO service_role;

-- ===== 20260812042420_1199d48f-3b12-4f53-8ae5-2dda405bef96.sql =====
CREATE OR REPLACE FUNCTION public.normalize_variant_label(_label text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public'
AS $$
  SELECT lower(btrim(coalesce(_label, '')))
$$;

CREATE OR REPLACE FUNCTION public.variant_label_tail(_label text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public'
AS $$
  SELECT lower(btrim(regexp_replace(coalesce(_label, ''), '^.*[—–-]\s*', '')))
$$;

CREATE OR REPLACE FUNCTION public.deliver_stored_keys(p_order_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  r record;
  v_total integer := 0;
  v_user uuid;
BEGIN
  SELECT user_id INTO v_user FROM public.orders WHERE id = p_order_id;

  FOR r IN
    SELECT oi.id AS item_id, oi.quantity, l.key_variant_id
      FROM public.order_items oi
      JOIN LATERAL (
        SELECT kl.key_variant_id
          FROM public.key_variant_links kl
         WHERE kl.product_id = oi.product_id
           AND (
             public.normalize_variant_label(kl.variant_label) = public.normalize_variant_label(COALESCE(oi.variant_label, ''))
             OR public.normalize_variant_label(kl.variant_label) = public.variant_label_tail(COALESCE(oi.variant_label, ''))
             OR public.variant_label_tail(kl.variant_label) = public.variant_label_tail(COALESCE(oi.variant_label, ''))
           )
         ORDER BY (public.normalize_variant_label(kl.variant_label) = public.normalize_variant_label(COALESCE(oi.variant_label, ''))) DESC
         LIMIT 1
      ) l ON true
     WHERE oi.order_id = p_order_id
  LOOP
    IF EXISTS (SELECT 1 FROM public.stored_keys WHERE order_item_id = r.item_id) THEN
      CONTINUE;
    END IF;
    v_total := v_total + public.claim_stored_keys(
      r.key_variant_id, COALESCE(r.quantity, 1), p_order_id, r.item_id, v_user
    );
  END LOOP;

  RETURN v_total;
END;
$function$;

CREATE OR REPLACE FUNCTION public.award_referral_cashback_on_order()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_buyer public.app_users%ROWTYPE;
  v_referrer_user_id uuid;
  v_referrer_chat_id bigint;
  v_total numeric := 0;
  v_rows integer := 0;
BEGIN
  IF NEW.user_id IS NULL THEN RETURN NEW; END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'payee' THEN RETURN NEW; END IF;
  ELSE
    IF NEW.status <> 'payee' THEN RETURN NEW; END IF;
    IF OLD.status IN ('payee','livree') THEN RETURN NEW; END IF;
  END IF;

  IF COALESCE(NEW.total, 0) <= 0 THEN RETURN NEW; END IF;
  IF NEW.payment_method = 'gift' THEN RETURN NEW; END IF;

  IF EXISTS (SELECT 1 FROM public.referral_cashback_credits WHERE order_id = NEW.id) THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_buyer FROM public.app_users WHERE id = NEW.user_id;
  IF NOT FOUND OR v_buyer.telegram_id IS NULL THEN RETURN NEW; END IF;

  SELECT referred_by_user_id, referred_by_chat_id
    INTO v_referrer_user_id, v_referrer_chat_id
    FROM public.telegram_interactions
   WHERE chat_id = v_buyer.telegram_id
   LIMIT 1;

  IF v_referrer_user_id IS NULL AND v_referrer_chat_id IS NOT NULL THEN
    SELECT id INTO v_referrer_user_id FROM public.app_users
      WHERE telegram_id = v_referrer_chat_id LIMIT 1;
  END IF;

  IF v_referrer_user_id IS NULL OR v_referrer_user_id = NEW.user_id THEN
    RETURN NEW;
  END IF;

  SELECT COALESCE(SUM(
           oi.price * oi.quantity * (p.referral_cashback_percent / 100.0)
         ), 0)
    INTO v_total
    FROM public.order_items oi
    JOIN public.products p ON p.id = oi.product_id
   WHERE oi.order_id = NEW.id
     AND p.referral_cashback_enabled = true
     AND p.referral_cashback_percent > 0
     AND p.referral_cashback_percent <= 100
     AND (
       p.product_type ILIKE '%ENVOIE POSTAL%'
       OR p.product_type ILIKE '%SERVICES%'
       OR p.product_type ILIKE '%KEYS%'
     );

  IF v_total <= 0 THEN RETURN NEW; END IF;

  IF v_total > NEW.total THEN
    v_total := NEW.total;
  END IF;

  v_total := round(v_total, 2);
  IF v_total <= 0 THEN RETURN NEW; END IF;

  INSERT INTO public.referral_cashback_credits
    (order_id, referrer_user_id, buyer_user_id, amount_eur)
  VALUES (NEW.id, v_referrer_user_id, NEW.user_id, v_total)
  ON CONFLICT (order_id) DO NOTHING;

  GET DIAGNOSTICS v_rows = ROW_COUNT;

  IF v_rows > 0 THEN
    UPDATE public.app_users
       SET balance_eur = COALESCE(balance_eur, 0) + v_total
     WHERE id = v_referrer_user_id;
  END IF;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.queue_reseller_payouts_on_delivery()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  r record;
BEGIN
  IF NEW.status <> 'livree' THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'livree' THEN RETURN NEW; END IF;

  FOR r IN
    SELECT s.id AS source_id,
           s.label AS source_label,
           round(SUM(
             (oi.price * oi.quantity)
             / (1 + (COALESCE((p.reseller_meta->>'markup_percent')::numeric, s.default_markup_percent, 0) / 100.0))
           )::numeric, 2) AS amount_eur,
           jsonb_agg(jsonb_build_object(
             'order_item_id', oi.id,
             'product_id', p.id,
             'product_name', COALESCE(p.reseller_meta->>'supplier_name', oi.product_name),
             'variant_label', oi.variant_label,
             'quantity', oi.quantity,
             'sale_price', oi.price
           )) AS items
      FROM public.order_items oi
      JOIN public.products p ON p.id = oi.product_id
      JOIN public.reseller_sources s ON s.id = p.reseller_source_id
     WHERE oi.order_id = NEW.id
       AND s.is_active = true
       AND s.payout_enabled = true
       AND (
         p.product_type ILIKE '%ENVOIE POSTAL%'
         OR p.product_type ILIKE '%SERVICES%'
         OR p.product_type ILIKE '%KEYS%'
       )
     GROUP BY s.id, s.label
  LOOP
    IF r.amount_eur > 0 THEN
      INSERT INTO public.reseller_payouts (order_id, source_id, source_label, amount_eur, items, status)
      VALUES (NEW.id, r.source_id, r.source_label, r.amount_eur, r.items, 'pending')
      ON CONFLICT (order_id, source_id) DO NOTHING;
    END IF;
  END LOOP;

  RETURN NEW;
END;
$function$;

-- ===== 20260812194428_98a29b50-3397-43d8-9077-12d972f0ed6a.sql =====
CREATE TABLE public.key_delivery_dismissals (
  order_item_id uuid PRIMARY KEY,
  order_id uuid NOT NULL,
  reason text,
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

GRANT ALL ON public.key_delivery_dismissals TO service_role;

ALTER TABLE public.key_delivery_dismissals ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny all key_delivery_dismissals"
ON public.key_delivery_dismissals
AS RESTRICTIVE
FOR ALL
USING (false)
WITH CHECK (false);

-- ===== 20260812194837_2b7ae7c7-02bd-4e1d-8082-3d8bb1d47af8.sql =====
ALTER TABLE public.key_variant_links
  ADD COLUMN IF NOT EXISTS keys_per_unit integer NOT NULL DEFAULT 1;

ALTER TABLE public.key_variant_links
  ADD CONSTRAINT key_variant_links_keys_per_unit_check CHECK (keys_per_unit >= 1 AND keys_per_unit <= 1000);

CREATE OR REPLACE FUNCTION public.deliver_stored_keys(p_order_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  r record;
  v_total integer := 0;
  v_user uuid;
BEGIN
  SELECT user_id INTO v_user FROM public.orders WHERE id = p_order_id;

  FOR r IN
    SELECT oi.id AS item_id, oi.quantity, l.key_variant_id, l.keys_per_unit
      FROM public.order_items oi
      JOIN LATERAL (
        SELECT kl.key_variant_id, COALESCE(kl.keys_per_unit, 1) AS keys_per_unit
          FROM public.key_variant_links kl
         WHERE kl.product_id = oi.product_id
           AND (
             public.normalize_variant_label(kl.variant_label) = public.normalize_variant_label(COALESCE(oi.variant_label, ''))
             OR public.normalize_variant_label(kl.variant_label) = public.variant_label_tail(COALESCE(oi.variant_label, ''))
             OR public.variant_label_tail(kl.variant_label) = public.variant_label_tail(COALESCE(oi.variant_label, ''))
           )
         ORDER BY (public.normalize_variant_label(kl.variant_label) = public.normalize_variant_label(COALESCE(oi.variant_label, ''))) DESC
         LIMIT 1
      ) l ON true
     WHERE oi.order_id = p_order_id
  LOOP
    IF EXISTS (SELECT 1 FROM public.stored_keys WHERE order_item_id = r.item_id) THEN
      CONTINUE;
    END IF;
    v_total := v_total + public.claim_stored_keys(
      r.key_variant_id, COALESCE(r.quantity, 1) * COALESCE(r.keys_per_unit, 1), p_order_id, r.item_id, v_user
    );
  END LOOP;

  RETURN v_total;
END;
$function$;

-- ===== 20260814114752_dfeb0801-556a-4770-b92e-3684767fa5de.sql =====
ALTER TABLE public.telegram_config ADD COLUMN IF NOT EXISTS admin_chat_id text;

-- ===== 20260814120944_7ec9e8ea-6347-423f-bb2e-418f9e695016.sql =====
ALTER TABLE public.backup_settings ADD COLUMN IF NOT EXISTS backup_hour smallint NOT NULL DEFAULT 3;

-- ===== 20260816154731_80aba72c-55a2-4ed9-95fe-bd02255349c7.sql =====
ALTER TABLE public.telegram_broadcast_jobs ADD COLUMN IF NOT EXISTS locked_until timestamptz;

CREATE TABLE IF NOT EXISTS public.telegram_broadcast_deliveries (
  job_id uuid NOT NULL,
  chat_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (job_id, chat_id)
);

GRANT ALL ON public.telegram_broadcast_deliveries TO service_role;
ALTER TABLE public.telegram_broadcast_deliveries ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname='public' AND tablename='telegram_broadcast_deliveries'
      AND policyname='deny_all_broadcast_deliveries'
  ) THEN
    CREATE POLICY "deny_all_broadcast_deliveries"
      ON public.telegram_broadcast_deliveries
      AS RESTRICTIVE FOR ALL
      USING (false) WITH CHECK (false);
  END IF;
END $$;

-- ===== 20260821110111_8b89e43b-6487-4b9b-8a9a-94e6393445e6.sql =====
CREATE TABLE IF NOT EXISTS public.app_cron_config (
  id integer PRIMARY KEY DEFAULT 1,
  site_base_url text,
  functions_base_url text,
  anon_key text,
  cron_secret text NOT NULL DEFAULT encode(gen_random_bytes(32), 'hex'),
  last_ensured_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT app_cron_config_singleton CHECK (id = 1)
);

GRANT ALL ON public.app_cron_config TO service_role;
ALTER TABLE public.app_cron_config ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "No client access to app_cron_config" ON public.app_cron_config;
CREATE POLICY "No client access to app_cron_config"
  ON public.app_cron_config
  AS RESTRICTIVE
  FOR ALL
  TO anon, authenticated
  USING (false)
  WITH CHECK (false);

DROP TRIGGER IF EXISTS trg_app_cron_config_updated_at ON public.app_cron_config;
CREATE TRIGGER trg_app_cron_config_updated_at
BEFORE UPDATE ON public.app_cron_config
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

INSERT INTO public.app_cron_config (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
INSERT INTO public.automation_secrets (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

CREATE OR REPLACE FUNCTION public.ensure_app_cron_jobs(
  _site_url text DEFAULT NULL,
  _functions_url text DEFAULT NULL,
  _anon_key text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_site text;
  v_fn text;
  v_key text;
  v_secret text;
  v_job record;
  v_name text;
  v_cmd text;
  v_scheduled jsonb := '[]'::jsonb;
  v_legacy text[] := ARRAY[
    'backup-run-hourly',
    'auto-confirm-invoices-2min',
    'expire-stale-pending-invoices',
    'purge-old-chat-media-daily',
    'discord-announcements-tick',
    'discord-automod-scan-1min',
    'discord-members-tick-1min',
    'discord-stats-tick-10min'
  ];
  v_managed text[] := ARRAY[
    'app-backup-run',
    'app-auto-confirm-invoices',
    'app-expire-stale-invoices',
    'app-purge-chat-media',
    'app-discord-announcements-tick',
    'app-discord-automod-scan',
    'app-discord-members-tick',
    'app-discord-stats-tick'
  ];
  v_jobs jsonb;
  v_item jsonb;
BEGIN
  UPDATE public.app_cron_config
     SET site_base_url = COALESCE(NULLIF(btrim(_site_url), ''), site_base_url),
         functions_base_url = COALESCE(NULLIF(btrim(_functions_url), ''), functions_base_url),
         anon_key = COALESCE(NULLIF(btrim(_anon_key), ''), anon_key)
   WHERE id = 1
  RETURNING site_base_url, functions_base_url, anon_key, cron_secret
       INTO v_site, v_fn, v_key, v_secret;

  IF v_secret IS NULL THEN
    INSERT INTO public.app_cron_config (id, site_base_url, functions_base_url, anon_key)
    VALUES (1, NULLIF(btrim(_site_url), ''), NULLIF(btrim(_functions_url), ''), NULLIF(btrim(_anon_key), ''))
    ON CONFLICT (id) DO NOTHING;
    SELECT site_base_url, functions_base_url, anon_key, cron_secret
      INTO v_site, v_fn, v_key, v_secret
      FROM public.app_cron_config WHERE id = 1;
  END IF;

  v_site := rtrim(COALESCE(v_site, ''), '/');
  v_fn := rtrim(COALESCE(v_fn, ''), '/');

  IF to_regclass('cron.job') IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'pg_cron_unavailable');
  END IF;

  -- Purge des anciens jobs (y compris ceux hérités du projet source après un remix)
  FOR v_job IN
    SELECT jobid, jobname FROM cron.job
     WHERE jobname = ANY(v_legacy) OR jobname = ANY(v_managed)
  LOOP
    PERFORM cron.unschedule(v_job.jobid);
  END LOOP;

  -- Tâche purement SQL : toujours planifiée
  PERFORM cron.schedule(
    'app-expire-stale-invoices',
    '*/5 * * * *',
    $q$SELECT public.expire_stale_pending_invoices();$q$
  );
  v_scheduled := v_scheduled || jsonb_build_array('app-expire-stale-invoices');

  -- Tâches HTTP vers l'application (routes /api/public/cron/*)
  IF v_site <> '' THEN
    v_jobs := jsonb_build_array(
      jsonb_build_array('app-backup-run', '0 * * * *', 'backup'),
      jsonb_build_array('app-auto-confirm-invoices', '*/2 * * * *', 'auto-confirm-invoices')
    );
    FOR v_item IN SELECT * FROM jsonb_array_elements(v_jobs)
    LOOP
      v_name := v_item->>0;
      v_cmd := format(
        $q$SELECT net.http_post(
          url := %L,
          headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'x-cron-secret', (SELECT cron_secret FROM public.app_cron_config WHERE id = 1)
          ),
          body := '{}'::jsonb
        );$q$,
        v_site || '/api/public/cron/' || (v_item->>2)
      );
      PERFORM cron.schedule(v_name, v_item->>1, v_cmd);
      v_scheduled := v_scheduled || jsonb_build_array(v_name);
    END LOOP;
  END IF;

  -- Tâches HTTP vers les fonctions serveur héritées
  IF v_fn <> '' THEN
    v_jobs := jsonb_build_array(
      jsonb_build_array('app-purge-chat-media', '0 4 * * *', 'purge-old-chat-media'),
      jsonb_build_array('app-discord-announcements-tick', '* * * * *', 'discord-announcements-tick'),
      jsonb_build_array('app-discord-automod-scan', '* * * * *', 'discord-automod-scan'),
      jsonb_build_array('app-discord-members-tick', '*/5 * * * *', 'discord-members-tick'),
      jsonb_build_array('app-discord-stats-tick', '*/10 * * * *', 'discord-stats-tick')
    );
    FOR v_item IN SELECT * FROM jsonb_array_elements(v_jobs)
    LOOP
      v_name := v_item->>0;
      v_cmd := format(
        $q$SELECT net.http_post(
          url := %L,
          headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'apikey', %L,
            'x-automation-secret', (SELECT token FROM public.automation_secrets WHERE id = 1)
          ),
          body := '{}'::jsonb
        );$q$,
        v_fn || '/functions/v1/' || (v_item->>2),
        COALESCE(v_key, '')
      );
      PERFORM cron.schedule(v_name, v_item->>1, v_cmd);
      v_scheduled := v_scheduled || jsonb_build_array(v_name);
    END LOOP;
  END IF;

  UPDATE public.app_cron_config SET last_ensured_at = now() WHERE id = 1;

  RETURN jsonb_build_object(
    'ok', true,
    'site_base_url', NULLIF(v_site, ''),
    'functions_base_url', NULLIF(v_fn, ''),
    'scheduled', v_scheduled
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.ensure_app_cron_jobs(text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ensure_app_cron_jobs(text, text, text) TO service_role;

CREATE OR REPLACE FUNCTION public.app_cron_jobs_status()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_jobs jsonb;
BEGIN
  IF to_regclass('cron.job') IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'pg_cron_unavailable', 'jobs', '[]'::jsonb);
  END IF;

  SELECT COALESCE(jsonb_agg(x ORDER BY x->>'jobname'), '[]'::jsonb) INTO v_jobs
  FROM (
    SELECT jsonb_build_object(
      'jobname', j.jobname,
      'schedule', j.schedule,
      'active', j.active,
      'target', substring(j.command from '(https?://[^'']+)'),
      'last_run', r.start_time,
      'last_status', r.status
    ) AS x
    FROM cron.job j
    LEFT JOIN LATERAL (
      SELECT start_time, status FROM cron.job_run_details d
       WHERE d.jobid = j.jobid ORDER BY start_time DESC LIMIT 1
    ) r ON true
  ) s;

  RETURN jsonb_build_object(
    'ok', true,
    'jobs', v_jobs,
    'config', (
      SELECT jsonb_build_object(
        'site_base_url', site_base_url,
        'functions_base_url', functions_base_url,
        'last_ensured_at', last_ensured_at
      ) FROM public.app_cron_config WHERE id = 1
    )
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.app_cron_jobs_status() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.app_cron_jobs_status() TO service_role;

-- ===== 20260831224549_926ab6f8-1593-4649-85fc-a2e4394e8dfa.sql =====
ALTER TABLE public.telegram_welcome
  ADD COLUMN IF NOT EXISTS subscription_miniapp_enabled boolean NOT NULL DEFAULT false;

-- ===== 20260903213021_5d1dbb8d-6370-42e4-817d-046ae7bff55b.sql =====
-- 1) Wallet TON (singleton id = 1)
CREATE TABLE public.ton_wallet (
  id integer PRIMARY KEY DEFAULT 1,
  seed_encrypted text,
  private_key_encrypted text,
  public_key text,
  address text,
  next_derivation_index integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ton_wallet_singleton CHECK (id = 1)
);
GRANT ALL ON public.ton_wallet TO service_role;
ALTER TABLE public.ton_wallet ENABLE ROW LEVEL SECURITY;
CREATE POLICY deny_all_ton_wallet ON public.ton_wallet AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

-- 2) Factures TON
CREATE TABLE public.ton_invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  pending_order_id uuid,
  amount_eur numeric NOT NULL,
  ton_amount text NOT NULL DEFAULT '0',
  ton_address text NOT NULL,
  ton_eur_rate numeric NOT NULL DEFAULT 0,
  memo text NOT NULL UNIQUE,
  derivation_index integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'pending',
  txid text,
  confirmations integer NOT NULL DEFAULT 0,
  confirmed_at timestamptz,
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '60 minutes'),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_ton_invoices_user ON public.ton_invoices(user_id);
CREATE INDEX idx_ton_invoices_status ON public.ton_invoices(status, created_at DESC);
GRANT ALL ON public.ton_invoices TO service_role;
ALTER TABLE public.ton_invoices ENABLE ROW LEVEL SECURITY;
CREATE POLICY deny_all_ton_invoices ON public.ton_invoices AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

-- 3) Retraits TON
CREATE TABLE public.ton_withdrawals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_user_id uuid NOT NULL,
  admin_username text NOT NULL,
  destination text NOT NULL,
  total_sent_ton text NOT NULL DEFAULT '0',
  tx_count integer NOT NULL DEFAULT 0,
  success_count integer NOT NULL DEFAULT 0,
  results jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.ton_withdrawals TO service_role;
ALTER TABLE public.ton_withdrawals ENABLE ROW LEVEL SECURITY;
CREATE POLICY deny_all_ton_withdrawals ON public.ton_withdrawals AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

-- 4) Confirmation générique étendue à TON
CREATE OR REPLACE FUNCTION public.confirm_crypto_invoice(_table text, p_invoice_id uuid, p_txid text, p_confirmations integer, p_amount_eur numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_status text;
  v_user_id uuid;
  v_order_id uuid;
  v_amount numeric;
  v_new_balance numeric;
BEGIN
  IF _table NOT IN ('invoices','ltc_invoices','eth_invoices','ton_invoices') THEN
    RETURN jsonb_build_object('result','invalid_table');
  END IF;

  EXECUTE format(
    'SELECT status, user_id, pending_order_id, amount_eur FROM public.%I WHERE id = $1 FOR UPDATE', _table
  ) INTO v_status, v_user_id, v_order_id, v_amount USING p_invoice_id;

  IF v_status IS NULL THEN
    RETURN jsonb_build_object('result','not_found');
  END IF;

  IF v_status = 'confirmed' THEN
    RETURN jsonb_build_object('result','already_confirmed','user_id',v_user_id,'pending_order_id',v_order_id,'amount_eur',v_amount);
  END IF;

  EXECUTE format(
    'UPDATE public.%I SET status=''confirmed'', txid=$2, confirmations=$3, confirmed_at=now(), amount_eur=$4 WHERE id=$1', _table
  ) USING p_invoice_id, p_txid, p_confirmations, p_amount_eur;

  IF v_order_id IS NOT NULL THEN
    UPDATE public.orders SET status='payee'
      WHERE id = v_order_id AND status IN ('en_attente','annulee');
    RETURN jsonb_build_object('result','order_paid','user_id',v_user_id,'pending_order_id',v_order_id,'amount_eur',p_amount_eur);
  ELSE
    UPDATE public.app_users SET balance_eur = COALESCE(balance_eur,0) + p_amount_eur
      WHERE id = v_user_id
      RETURNING balance_eur INTO v_new_balance;
    RETURN jsonb_build_object('result','wallet_credited','user_id',v_user_id,'amount_eur',p_amount_eur,'new_balance',v_new_balance);
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.confirm_ton_invoice(p_invoice_id uuid, p_txid text, p_confirmations integer, p_amount_eur numeric)
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT public.confirm_crypto_invoice('ton_invoices', p_invoice_id, p_txid, p_confirmations, p_amount_eur)
$function$;

-- 5) Mode de paiement TON
INSERT INTO public.payment_methods (code, label, is_enabled, sort_order)
VALUES ('ton', 'TON (Toncoin)', false, 40)
ON CONFLICT (code) DO NOTHING;

-- 6) Trigger updated_at
CREATE TRIGGER update_ton_wallet_updated_at BEFORE UPDATE ON public.ton_wallet
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ===== 20260903213113_d7c99be1-6361-4df9-86d1-d3a301c4e7d6.sql =====
REVOKE ALL ON FUNCTION public.confirm_ton_invoice(uuid, text, integer, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_ton_invoice(uuid, text, integer, numeric) TO service_role;

-- ===== 20260905014333_3a552083-c3ef-47b9-82cc-5954a0ce7d8c.sql =====
ALTER TABLE public.site_settings
  ADD COLUMN IF NOT EXISTS rocket_game_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS rocket_game_url text,
  ADD COLUMN IF NOT EXISTS rocket_game_label text DEFAULT 'Rocket',
  ADD COLUMN IF NOT EXISTS rocket_game_description text;

-- ===== 20260905115626_799acf5a-ff38-46df-a91d-8a0f4f8c2d1c.sql =====
-- ============ Réglages du jeu ============
ALTER TABLE public.site_settings
  ADD COLUMN IF NOT EXISTS rocket_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS rocket_house_edge_percent numeric(5,2) NOT NULL DEFAULT 3,
  ADD COLUMN IF NOT EXISTS rocket_min_bet_eur numeric(12,2) NOT NULL DEFAULT 0.10,
  ADD COLUMN IF NOT EXISTS rocket_max_bet_eur numeric(12,2) NOT NULL DEFAULT 1000,
  ADD COLUMN IF NOT EXISTS rocket_max_payout_eur numeric(12,2) NOT NULL DEFAULT 5000,
  ADD COLUMN IF NOT EXISTS rocket_betting_seconds integer NOT NULL DEFAULT 8;

-- ============ Manches ============
CREATE SEQUENCE IF NOT EXISTS public.rocket_round_nonce_seq;

CREATE TABLE IF NOT EXISTS public.rocket_rounds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nonce bigint NOT NULL DEFAULT nextval('public.rocket_round_nonce_seq'),
  seed_hash text NOT NULL,
  phase text NOT NULL DEFAULT 'betting',
  betting_ends_at timestamptz NOT NULL,
  started_at timestamptz,
  crashed_at timestamptz,
  crash_multiplier numeric(12,2),
  server_seed_revealed text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS rocket_rounds_nonce_idx ON public.rocket_rounds (nonce DESC);

GRANT SELECT ON public.rocket_rounds TO anon, authenticated;
GRANT ALL ON public.rocket_rounds TO service_role;
ALTER TABLE public.rocket_rounds ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Rocket rounds are public" ON public.rocket_rounds FOR SELECT USING (true);

-- Secrets de manche : jamais exposés à l'API Data
CREATE TABLE IF NOT EXISTS public.rocket_round_secrets (
  round_id uuid PRIMARY KEY REFERENCES public.rocket_rounds(id) ON DELETE CASCADE,
  server_seed text NOT NULL,
  crash_multiplier numeric(12,2) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.rocket_round_secrets TO service_role;
ALTER TABLE public.rocket_round_secrets ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Rocket secrets deny all" ON public.rocket_round_secrets AS RESTRICTIVE FOR ALL USING (false) WITH CHECK (false);

-- ============ Mises ============
CREATE TABLE IF NOT EXISTS public.rocket_bets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  round_id uuid NOT NULL REFERENCES public.rocket_rounds(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.app_users(id) ON DELETE CASCADE,
  username text,
  amount_eur numeric(12,2) NOT NULL,
  auto_cashout numeric(12,2),
  cashout_multiplier numeric(12,2),
  payout_eur numeric(12,2),
  cashed_out_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (round_id, user_id)
);
CREATE INDEX IF NOT EXISTS rocket_bets_round_idx ON public.rocket_bets (round_id);
CREATE INDEX IF NOT EXISTS rocket_bets_user_idx ON public.rocket_bets (user_id, created_at DESC);

GRANT SELECT ON public.rocket_bets TO anon, authenticated;
GRANT ALL ON public.rocket_bets TO service_role;
ALTER TABLE public.rocket_bets ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Rocket bets are public" ON public.rocket_bets FOR SELECT USING (true);

-- ============ Règlement d'une manche ============
CREATE OR REPLACE FUNCTION public.rocket_settle_round(p_round uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_growth constant numeric := 0.075;
  v_crash numeric;
  v_seed text;
  v_started timestamptz;
  v_max numeric;
  r record;
  v_payout numeric;
BEGIN
  SELECT started_at INTO v_started FROM public.rocket_rounds WHERE id = p_round FOR UPDATE;
  IF v_started IS NULL THEN RETURN; END IF;

  SELECT crash_multiplier, server_seed INTO v_crash, v_seed
    FROM public.rocket_round_secrets WHERE round_id = p_round;
  IF v_crash IS NULL THEN RETURN; END IF;

  SELECT COALESCE(rocket_max_payout_eur, 5000) INTO v_max FROM public.site_settings WHERE id = 1;
  v_max := COALESCE(v_max, 5000);

  FOR r IN
    SELECT * FROM public.rocket_bets
     WHERE round_id = p_round
       AND cashout_multiplier IS NULL
       AND auto_cashout IS NOT NULL
       AND auto_cashout > 1
       AND auto_cashout < v_crash
  LOOP
    v_payout := LEAST(round(r.amount_eur * r.auto_cashout, 2), v_max);
    UPDATE public.rocket_bets
       SET cashout_multiplier = r.auto_cashout,
           payout_eur = v_payout,
           cashed_out_at = v_started + make_interval(secs => ln(r.auto_cashout) / v_growth)
     WHERE id = r.id;
    UPDATE public.app_users
       SET balance_eur = COALESCE(balance_eur, 0) + v_payout
     WHERE id = r.user_id;
  END LOOP;

  UPDATE public.rocket_bets
     SET payout_eur = 0
   WHERE round_id = p_round AND cashout_multiplier IS NULL;

  UPDATE public.rocket_rounds
     SET phase = 'crashed',
         crashed_at = v_started + make_interval(secs => ln(v_crash) / v_growth),
         crash_multiplier = v_crash,
         server_seed_revealed = v_seed,
         updated_at = now()
   WHERE id = p_round;
END;
$$;

-- ============ Avancement des manches ============
CREATE OR REPLACE FUNCTION public.rocket_tick(p_seed text, p_hash text, p_crash numeric)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_growth constant numeric := 0.075;
  v_now timestamptz := now();
  v_betting integer;
  v_round public.rocket_rounds%ROWTYPE;
  v_crash numeric;
BEGIN
  SELECT COALESCE(rocket_betting_seconds, 8) INTO v_betting FROM public.site_settings WHERE id = 1;
  v_betting := GREATEST(3, LEAST(60, COALESCE(v_betting, 8)));

  SELECT * INTO v_round FROM public.rocket_rounds ORDER BY nonce DESC LIMIT 1 FOR UPDATE;

  IF v_round.id IS NOT NULL AND v_round.phase = 'betting' AND v_now >= v_round.betting_ends_at THEN
    UPDATE public.rocket_rounds
       SET phase = 'flying', started_at = betting_ends_at, updated_at = now()
     WHERE id = v_round.id
    RETURNING * INTO v_round;
  END IF;

  IF v_round.id IS NOT NULL AND v_round.phase = 'flying' THEN
    SELECT crash_multiplier INTO v_crash FROM public.rocket_round_secrets WHERE round_id = v_round.id;
    IF v_crash IS NOT NULL
       AND v_now >= v_round.started_at + make_interval(secs => ln(v_crash) / v_growth) THEN
      PERFORM public.rocket_settle_round(v_round.id);
      SELECT * INTO v_round FROM public.rocket_rounds WHERE id = v_round.id;
    END IF;
  END IF;

  IF v_round.id IS NULL
     OR (v_round.phase = 'crashed' AND v_now >= COALESCE(v_round.crashed_at, v_now) + interval '5 seconds') THEN
    INSERT INTO public.rocket_rounds (seed_hash, phase, betting_ends_at)
    VALUES (p_hash, 'betting', v_now + make_interval(secs => v_betting))
    RETURNING * INTO v_round;
    INSERT INTO public.rocket_round_secrets (round_id, server_seed, crash_multiplier)
    VALUES (v_round.id, p_seed, GREATEST(1.00, LEAST(1000, p_crash)));
  END IF;

  RETURN jsonb_build_object(
    'id', v_round.id,
    'nonce', v_round.nonce,
    'seed_hash', v_round.seed_hash,
    'phase', v_round.phase,
    'betting_ends_at', v_round.betting_ends_at,
    'started_at', v_round.started_at,
    'crashed_at', v_round.crashed_at,
    'crash_multiplier', v_round.crash_multiplier,
    'server_seed_revealed', v_round.server_seed_revealed,
    'server_time', v_now
  );
END;
$$;

-- ============ Poser une mise ============
CREATE OR REPLACE FUNCTION public.rocket_place_bet(
  p_user uuid, p_round uuid, p_amount numeric, p_auto numeric, p_username text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_round public.rocket_rounds%ROWTYPE;
  v_min numeric; v_max numeric; v_enabled boolean;
  v_balance numeric;
  v_amount numeric;
BEGIN
  SELECT COALESCE(rocket_enabled, false), COALESCE(rocket_min_bet_eur, 0.10), COALESCE(rocket_max_bet_eur, 1000)
    INTO v_enabled, v_min, v_max FROM public.site_settings WHERE id = 1;
  IF NOT COALESCE(v_enabled, false) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'game_disabled');
  END IF;

  v_amount := round(COALESCE(p_amount, 0), 2);
  IF v_amount < COALESCE(v_min, 0.10) OR v_amount > COALESCE(v_max, 1000) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_amount', 'min', v_min, 'max', v_max);
  END IF;

  SELECT * INTO v_round FROM public.rocket_rounds WHERE id = p_round FOR UPDATE;
  IF v_round.id IS NULL OR v_round.phase <> 'betting' OR now() >= v_round.betting_ends_at THEN
    RETURN jsonb_build_object('ok', false, 'error', 'betting_closed');
  END IF;

  SELECT COALESCE(balance_eur, 0) INTO v_balance FROM public.app_users WHERE id = p_user FOR UPDATE;
  IF v_balance IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'user_not_found');
  END IF;
  IF v_balance < v_amount THEN
    RETURN jsonb_build_object('ok', false, 'error', 'insufficient_balance', 'balance', v_balance);
  END IF;

  BEGIN
    INSERT INTO public.rocket_bets (round_id, user_id, username, amount_eur, auto_cashout)
    VALUES (p_round, p_user, p_username, v_amount,
            CASE WHEN p_auto IS NULL OR p_auto <= 1 THEN NULL ELSE round(p_auto, 2) END);
  EXCEPTION WHEN unique_violation THEN
    RETURN jsonb_build_object('ok', false, 'error', 'already_bet');
  END;

  UPDATE public.app_users SET balance_eur = COALESCE(balance_eur, 0) - v_amount
   WHERE id = p_user
  RETURNING balance_eur INTO v_balance;

  RETURN jsonb_build_object('ok', true, 'balance', v_balance, 'amount', v_amount);
END;
$$;

-- ============ Encaisser ============
CREATE OR REPLACE FUNCTION public.rocket_cashout(p_user uuid, p_round uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_growth constant numeric := 0.075;
  v_round public.rocket_rounds%ROWTYPE;
  v_bet public.rocket_bets%ROWTYPE;
  v_crash numeric; v_max numeric;
  v_elapsed numeric; v_mult numeric; v_payout numeric; v_balance numeric;
BEGIN
  SELECT * INTO v_round FROM public.rocket_rounds WHERE id = p_round;
  IF v_round.id IS NULL OR v_round.phase <> 'flying' OR v_round.started_at IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_flying');
  END IF;

  SELECT * INTO v_bet FROM public.rocket_bets
    WHERE round_id = p_round AND user_id = p_user FOR UPDATE;
  IF v_bet.id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'no_bet');
  END IF;
  IF v_bet.cashout_multiplier IS NOT NULL THEN
    RETURN jsonb_build_object('ok', true, 'already', true,
      'multiplier', v_bet.cashout_multiplier, 'payout', v_bet.payout_eur);
  END IF;

  SELECT crash_multiplier INTO v_crash FROM public.rocket_round_secrets WHERE round_id = p_round;
  SELECT COALESCE(rocket_max_payout_eur, 5000) INTO v_max FROM public.site_settings WHERE id = 1;
  v_max := COALESCE(v_max, 5000);

  v_elapsed := GREATEST(0, EXTRACT(EPOCH FROM (now() - v_round.started_at)));
  v_mult := floor(exp(v_growth * v_elapsed) * 100) / 100;

  IF v_crash IS NULL OR v_mult >= v_crash THEN
    RETURN jsonb_build_object('ok', false, 'error', 'too_late');
  END IF;

  v_payout := LEAST(round(v_bet.amount_eur * v_mult, 2), v_max);

  UPDATE public.rocket_bets
     SET cashout_multiplier = v_mult, payout_eur = v_payout, cashed_out_at = now()
   WHERE id = v_bet.id;

  UPDATE public.app_users SET balance_eur = COALESCE(balance_eur, 0) + v_payout
   WHERE id = p_user
  RETURNING balance_eur INTO v_balance;

  RETURN jsonb_build_object('ok', true, 'multiplier', v_mult, 'payout', v_payout, 'balance', v_balance);
END;
$$;

-- Ces fonctions manipulent des soldes : serveur uniquement.
REVOKE ALL ON FUNCTION public.rocket_settle_round(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rocket_tick(text, text, numeric) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rocket_place_bet(uuid, uuid, numeric, numeric, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rocket_cashout(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rocket_settle_round(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.rocket_tick(text, text, numeric) TO service_role;
GRANT EXECUTE ON FUNCTION public.rocket_place_bet(uuid, uuid, numeric, numeric, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.rocket_cashout(uuid, uuid) TO service_role;

-- Direct (temps réel)
ALTER TABLE public.rocket_rounds REPLICA IDENTITY FULL;
ALTER TABLE public.rocket_bets REPLICA IDENTITY FULL;
DO $$
BEGIN
  BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.rocket_rounds;
  EXCEPTION WHEN duplicate_object THEN NULL; END;
  BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.rocket_bets;
  EXCEPTION WHEN duplicate_object THEN NULL; END;
END $$;

-- ===== 20260905143424_e47ef757-f1c7-4ab2-9672-2c1d7a31cb8c.sql =====
CREATE OR REPLACE FUNCTION public.rocket_tick(p_seed text, p_hash text, p_crash numeric)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_growth constant numeric := 0.075;
  v_now timestamptz := now();
  v_betting integer;
  v_round public.rocket_rounds%ROWTYPE;
  v_crash numeric;
BEGIN
  SELECT COALESCE(rocket_betting_seconds, 5) INTO v_betting FROM public.site_settings WHERE id = 1;
  v_betting := GREATEST(3, LEAST(60, COALESCE(v_betting, 5)));

  SELECT * INTO v_round FROM public.rocket_rounds ORDER BY nonce DESC LIMIT 1 FOR UPDATE;

  IF v_round.id IS NOT NULL AND v_round.phase = 'betting' AND v_now >= v_round.betting_ends_at THEN
    UPDATE public.rocket_rounds
       SET phase = 'flying', started_at = betting_ends_at, updated_at = now()
     WHERE id = v_round.id
    RETURNING * INTO v_round;
  END IF;

  IF v_round.id IS NOT NULL AND v_round.phase = 'flying' THEN
    SELECT crash_multiplier INTO v_crash FROM public.rocket_round_secrets WHERE round_id = v_round.id;
    IF v_crash IS NOT NULL
       AND v_now >= v_round.started_at + make_interval(secs => ln(v_crash) / v_growth) THEN
      PERFORM public.rocket_settle_round(v_round.id);
      SELECT * INTO v_round FROM public.rocket_rounds WHERE id = v_round.id;
    END IF;
  END IF;

  IF v_round.id IS NULL
     OR (v_round.phase = 'crashed' AND v_now >= COALESCE(v_round.crashed_at, v_now) + interval '3 seconds') THEN
    INSERT INTO public.rocket_rounds (seed_hash, phase, betting_ends_at)
    VALUES (p_hash, 'betting', v_now + make_interval(secs => v_betting))
    RETURNING * INTO v_round;
    INSERT INTO public.rocket_round_secrets (round_id, server_seed, crash_multiplier)
    VALUES (v_round.id, p_seed, GREATEST(1.00, LEAST(1000, p_crash)));
  END IF;

  RETURN jsonb_build_object(
    'id', v_round.id,
    'nonce', v_round.nonce,
    'seed_hash', v_round.seed_hash,
    'phase', v_round.phase,
    'betting_ends_at', v_round.betting_ends_at,
    'started_at', v_round.started_at,
    'crashed_at', v_round.crashed_at,
    'crash_multiplier', v_round.crash_multiplier,
    'server_seed_revealed', v_round.server_seed_revealed,
    'server_time', v_now
  );
END;
$$;

UPDATE public.site_settings SET rocket_betting_seconds = 5 WHERE id = 1 AND COALESCE(rocket_betting_seconds, 8) = 8;

-- ===== 20260905143612_f2f3b4df-2c07-4ef2-9f7c-36efd5309add.sql =====
CREATE OR REPLACE FUNCTION public.rocket_cancel_bet(p_user uuid, p_round uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_round public.rocket_rounds%ROWTYPE;
  v_bet public.rocket_bets%ROWTYPE;
  v_balance numeric;
BEGIN
  SELECT * INTO v_round FROM public.rocket_rounds WHERE id = p_round FOR UPDATE;
  IF v_round.id IS NULL OR v_round.phase <> 'betting' OR now() >= v_round.betting_ends_at THEN
    RETURN jsonb_build_object('ok', false, 'error', 'betting_closed');
  END IF;

  SELECT * INTO v_bet FROM public.rocket_bets
    WHERE round_id = p_round AND user_id = p_user FOR UPDATE;
  IF v_bet.id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'no_bet');
  END IF;
  IF v_bet.cashout_multiplier IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'already_cashed');
  END IF;

  DELETE FROM public.rocket_bets WHERE id = v_bet.id;

  UPDATE public.app_users
     SET balance_eur = COALESCE(balance_eur, 0) + COALESCE(v_bet.amount_eur, 0)
   WHERE id = p_user
  RETURNING balance_eur INTO v_balance;

  RETURN jsonb_build_object('ok', true, 'balance', v_balance, 'amount', v_bet.amount_eur);
END;
$$;

REVOKE ALL ON FUNCTION public.rocket_cancel_bet(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rocket_cancel_bet(uuid, uuid) TO service_role;

-- ===== 20260905145549_c476fa4e-1cb3-4cf3-9489-823d2c3e2829.sql =====
-- ============ Cagnotte du jeu Rocket ============
CREATE TABLE public.rocket_bankroll (
  id integer PRIMARY KEY DEFAULT 1,
  balance_eur numeric NOT NULL DEFAULT 0,
  total_in_eur numeric NOT NULL DEFAULT 0,
  total_out_eur numeric NOT NULL DEFAULT 0,
  total_admin_in_eur numeric NOT NULL DEFAULT 0,
  total_admin_out_eur numeric NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT rocket_bankroll_single_row CHECK (id = 1)
);
GRANT ALL ON public.rocket_bankroll TO service_role;
ALTER TABLE public.rocket_bankroll ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Rocket bankroll is server only" ON public.rocket_bankroll
  AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

INSERT INTO public.rocket_bankroll (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

CREATE TRIGGER update_rocket_bankroll_updated_at
BEFORE UPDATE ON public.rocket_bankroll
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TABLE public.rocket_bankroll_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  type text NOT NULL CHECK (type IN ('bet', 'payout', 'refund', 'admin_deposit', 'admin_withdraw')),
  amount_eur numeric NOT NULL,
  balance_after_eur numeric NOT NULL,
  round_id uuid REFERENCES public.rocket_rounds(id) ON DELETE SET NULL,
  user_id uuid,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.rocket_bankroll_ledger TO service_role;
ALTER TABLE public.rocket_bankroll_ledger ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Rocket ledger is server only" ON public.rocket_bankroll_ledger
  AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

CREATE INDEX rocket_bankroll_ledger_created_idx ON public.rocket_bankroll_ledger (created_at DESC);
CREATE INDEX rocket_bankroll_ledger_round_idx ON public.rocket_bankroll_ledger (round_id);

ALTER TABLE public.rocket_bets
  ADD COLUMN IF NOT EXISTS capped boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS requested_payout_eur numeric;

-- ============ Mouvement de cagnotte (helper interne) ============
CREATE OR REPLACE FUNCTION public.rocket_bankroll_move(
  p_type text, p_amount numeric, p_round uuid, p_user uuid, p_note text
)
RETURNS numeric
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_balance numeric;
BEGIN
  INSERT INTO public.rocket_bankroll (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
  SELECT balance_eur INTO v_balance FROM public.rocket_bankroll WHERE id = 1 FOR UPDATE;
  v_balance := round(COALESCE(v_balance, 0) + p_amount, 2);

  UPDATE public.rocket_bankroll
     SET balance_eur = v_balance,
         total_in_eur = total_in_eur + CASE WHEN p_type = 'bet' THEN p_amount ELSE 0 END,
         total_out_eur = total_out_eur + CASE WHEN p_type = 'payout' THEN -p_amount ELSE 0 END,
         total_admin_in_eur = total_admin_in_eur + CASE WHEN p_type = 'admin_deposit' THEN p_amount ELSE 0 END,
         total_admin_out_eur = total_admin_out_eur + CASE WHEN p_type = 'admin_withdraw' THEN -p_amount ELSE 0 END,
         updated_at = now()
   WHERE id = 1;

  INSERT INTO public.rocket_bankroll_ledger (type, amount_eur, balance_after_eur, round_id, user_id, note)
  VALUES (p_type, round(p_amount, 2), v_balance, p_round, p_user, p_note);

  RETURN v_balance;
END;
$$;

-- ============ Dépôt / retrait admin ============
CREATE OR REPLACE FUNCTION public.rocket_bankroll_adjust(p_type text, p_amount numeric, p_note text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_amount numeric := round(COALESCE(p_amount, 0), 2);
  v_balance numeric;
BEGIN
  IF p_type NOT IN ('admin_deposit', 'admin_withdraw') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_type');
  END IF;
  IF v_amount <= 0 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_amount');
  END IF;

  INSERT INTO public.rocket_bankroll (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
  SELECT balance_eur INTO v_balance FROM public.rocket_bankroll WHERE id = 1;

  IF p_type = 'admin_withdraw' AND COALESCE(v_balance, 0) < v_amount THEN
    RETURN jsonb_build_object('ok', false, 'error', 'insufficient_bankroll', 'balance', COALESCE(v_balance, 0));
  END IF;

  v_balance := public.rocket_bankroll_move(
    p_type,
    CASE WHEN p_type = 'admin_deposit' THEN v_amount ELSE -v_amount END,
    NULL, NULL, NULLIF(left(COALESCE(p_note, ''), 200), '')
  );

  RETURN jsonb_build_object('ok', true, 'balance', v_balance);
END;
$$;

-- ============ Règlement d'une manche (auto-encaissement) ============
CREATE OR REPLACE FUNCTION public.rocket_settle_round(p_round uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_growth constant numeric := 0.075;
  v_crash numeric;
  v_seed text;
  v_started timestamptz;
  v_max numeric;
  r record;
  v_payout numeric;
  v_wanted numeric;
  v_pot numeric;
BEGIN
  SELECT started_at INTO v_started FROM public.rocket_rounds WHERE id = p_round FOR UPDATE;
  IF v_started IS NULL THEN RETURN; END IF;

  SELECT crash_multiplier, server_seed INTO v_crash, v_seed
    FROM public.rocket_round_secrets WHERE round_id = p_round;
  IF v_crash IS NULL THEN RETURN; END IF;

  SELECT COALESCE(rocket_max_payout_eur, 5000) INTO v_max FROM public.site_settings WHERE id = 1;
  v_max := COALESCE(v_max, 5000);

  FOR r IN
    SELECT * FROM public.rocket_bets
     WHERE round_id = p_round
       AND cashout_multiplier IS NULL
       AND auto_cashout IS NOT NULL
       AND auto_cashout > 1
       AND auto_cashout < v_crash
     ORDER BY created_at
  LOOP
    v_wanted := LEAST(round(r.amount_eur * r.auto_cashout, 2), v_max);
    SELECT COALESCE(balance_eur, 0) INTO v_pot FROM public.rocket_bankroll WHERE id = 1;
    v_payout := GREATEST(0, LEAST(v_wanted, COALESCE(v_pot, 0)));

    UPDATE public.rocket_bets
       SET cashout_multiplier = r.auto_cashout,
           payout_eur = v_payout,
           requested_payout_eur = v_wanted,
           capped = (v_payout < v_wanted),
           cashed_out_at = v_started + make_interval(secs => ln(r.auto_cashout) / v_growth)
     WHERE id = r.id;

    IF v_payout > 0 THEN
      PERFORM public.rocket_bankroll_move('payout', -v_payout, p_round, r.user_id, NULL);
      UPDATE public.app_users
         SET balance_eur = COALESCE(balance_eur, 0) + v_payout
       WHERE id = r.user_id;
    END IF;
  END LOOP;

  UPDATE public.rocket_bets
     SET payout_eur = 0
   WHERE round_id = p_round AND cashout_multiplier IS NULL;

  UPDATE public.rocket_rounds
     SET phase = 'crashed',
         crashed_at = v_started + make_interval(secs => ln(v_crash) / v_growth),
         crash_multiplier = v_crash,
         server_seed_revealed = v_seed,
         updated_at = now()
   WHERE id = p_round;
END;
$$;

-- ============ Poser une mise ============
CREATE OR REPLACE FUNCTION public.rocket_place_bet(
  p_user uuid, p_round uuid, p_amount numeric, p_auto numeric, p_username text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_round public.rocket_rounds%ROWTYPE;
  v_min numeric; v_max numeric; v_enabled boolean;
  v_balance numeric;
  v_amount numeric;
BEGIN
  SELECT COALESCE(rocket_enabled, false), COALESCE(rocket_min_bet_eur, 0.10), COALESCE(rocket_max_bet_eur, 1000)
    INTO v_enabled, v_min, v_max FROM public.site_settings WHERE id = 1;
  IF NOT COALESCE(v_enabled, false) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'game_disabled');
  END IF;

  v_amount := round(COALESCE(p_amount, 0), 2);
  IF v_amount < COALESCE(v_min, 0.10) OR v_amount > COALESCE(v_max, 1000) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_amount', 'min', v_min, 'max', v_max);
  END IF;

  SELECT * INTO v_round FROM public.rocket_rounds WHERE id = p_round FOR UPDATE;
  IF v_round.id IS NULL OR v_round.phase <> 'betting' OR now() >= v_round.betting_ends_at THEN
    RETURN jsonb_build_object('ok', false, 'error', 'betting_closed');
  END IF;

  SELECT COALESCE(balance_eur, 0) INTO v_balance FROM public.app_users WHERE id = p_user FOR UPDATE;
  IF v_balance IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'user_not_found');
  END IF;
  IF v_balance < v_amount THEN
    RETURN jsonb_build_object('ok', false, 'error', 'insufficient_balance', 'balance', v_balance);
  END IF;

  BEGIN
    INSERT INTO public.rocket_bets (round_id, user_id, username, amount_eur, auto_cashout)
    VALUES (p_round, p_user, p_username, v_amount,
            CASE WHEN p_auto IS NULL OR p_auto <= 1 THEN NULL ELSE round(p_auto, 2) END);
  EXCEPTION WHEN unique_violation THEN
    RETURN jsonb_build_object('ok', false, 'error', 'already_bet');
  END;

  UPDATE public.app_users SET balance_eur = COALESCE(balance_eur, 0) - v_amount
   WHERE id = p_user
  RETURNING balance_eur INTO v_balance;

  PERFORM public.rocket_bankroll_move('bet', v_amount, p_round, p_user, NULL);

  RETURN jsonb_build_object('ok', true, 'balance', v_balance, 'amount', v_amount);
END;
$$;

-- ============ Annuler une mise ============
CREATE OR REPLACE FUNCTION public.rocket_cancel_bet(p_user uuid, p_round uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_round public.rocket_rounds%ROWTYPE;
  v_bet public.rocket_bets%ROWTYPE;
  v_balance numeric;
BEGIN
  SELECT * INTO v_round FROM public.rocket_rounds WHERE id = p_round FOR UPDATE;
  IF v_round.id IS NULL OR v_round.phase <> 'betting' OR now() >= v_round.betting_ends_at THEN
    RETURN jsonb_build_object('ok', false, 'error', 'betting_closed');
  END IF;

  SELECT * INTO v_bet FROM public.rocket_bets
    WHERE round_id = p_round AND user_id = p_user FOR UPDATE;
  IF v_bet.id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'no_bet');
  END IF;

  DELETE FROM public.rocket_bets WHERE id = v_bet.id;

  UPDATE public.app_users SET balance_eur = COALESCE(balance_eur, 0) + v_bet.amount_eur
   WHERE id = p_user
  RETURNING balance_eur INTO v_balance;

  PERFORM public.rocket_bankroll_move('refund', -v_bet.amount_eur, p_round, p_user, NULL);

  RETURN jsonb_build_object('ok', true, 'balance', v_balance, 'refunded', v_bet.amount_eur);
END;
$$;

-- ============ Encaisser ============
CREATE OR REPLACE FUNCTION public.rocket_cashout(p_user uuid, p_round uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_growth constant numeric := 0.075;
  v_round public.rocket_rounds%ROWTYPE;
  v_bet public.rocket_bets%ROWTYPE;
  v_crash numeric; v_max numeric;
  v_elapsed numeric; v_mult numeric; v_payout numeric; v_balance numeric;
  v_wanted numeric; v_pot numeric;
BEGIN
  SELECT * INTO v_round FROM public.rocket_rounds WHERE id = p_round;
  IF v_round.id IS NULL OR v_round.phase <> 'flying' OR v_round.started_at IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_flying');
  END IF;

  SELECT * INTO v_bet FROM public.rocket_bets
    WHERE round_id = p_round AND user_id = p_user FOR UPDATE;
  IF v_bet.id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'no_bet');
  END IF;
  IF v_bet.cashout_multiplier IS NOT NULL THEN
    RETURN jsonb_build_object('ok', true, 'already', true,
      'multiplier', v_bet.cashout_multiplier, 'payout', v_bet.payout_eur);
  END IF;

  SELECT crash_multiplier INTO v_crash FROM public.rocket_round_secrets WHERE round_id = p_round;
  SELECT COALESCE(rocket_max_payout_eur, 5000) INTO v_max FROM public.site_settings WHERE id = 1;
  v_max := COALESCE(v_max, 5000);

  v_elapsed := GREATEST(0, EXTRACT(EPOCH FROM (now() - v_round.started_at)));
  v_mult := floor(exp(v_growth * v_elapsed) * 100) / 100;

  IF v_crash IS NULL OR v_mult >= v_crash THEN
    RETURN jsonb_build_object('ok', false, 'error', 'too_late');
  END IF;

  v_wanted := LEAST(round(v_bet.amount_eur * v_mult, 2), v_max);
  SELECT COALESCE(balance_eur, 0) INTO v_pot FROM public.rocket_bankroll WHERE id = 1;
  v_payout := GREATEST(0, LEAST(v_wanted, COALESCE(v_pot, 0)));

  UPDATE public.rocket_bets
     SET cashout_multiplier = v_mult,
         payout_eur = v_payout,
         requested_payout_eur = v_wanted,
         capped = (v_payout < v_wanted),
         cashed_out_at = now()
   WHERE id = v_bet.id;

  IF v_payout > 0 THEN
    PERFORM public.rocket_bankroll_move('payout', -v_payout, p_round, p_user, NULL);
  END IF;

  UPDATE public.app_users SET balance_eur = COALESCE(balance_eur, 0) + v_payout
   WHERE id = p_user
  RETURNING balance_eur INTO v_balance;

  RETURN jsonb_build_object('ok', true, 'multiplier', v_mult, 'payout', v_payout,
    'balance', v_balance, 'capped', (v_payout < v_wanted), 'requested', v_wanted);
END;
$$;

REVOKE ALL ON FUNCTION public.rocket_bankroll_move(text, numeric, uuid, uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rocket_bankroll_adjust(text, numeric, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rocket_cancel_bet(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rocket_bankroll_move(text, numeric, uuid, uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.rocket_bankroll_adjust(text, numeric, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.rocket_cancel_bet(uuid, uuid) TO service_role;

-- ===== 20260905190229_5e0bce1a-9671-4f7e-97de-47b5a80a03bc.sql =====
CREATE TABLE IF NOT EXISTS public.rocket_pending_bets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES public.app_users(id) ON DELETE CASCADE,
  username text,
  amount_eur numeric NOT NULL CHECK (amount_eur > 0),
  auto_cashout numeric,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.rocket_pending_bets TO authenticated;
GRANT ALL ON public.rocket_pending_bets TO service_role;

ALTER TABLE public.rocket_pending_bets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "rocket_pending_bets_deny_all" ON public.rocket_pending_bets;
CREATE POLICY "rocket_pending_bets_deny_all"
  ON public.rocket_pending_bets AS RESTRICTIVE FOR ALL TO authenticated, anon
  USING (false) WITH CHECK (false);

DROP TRIGGER IF EXISTS update_rocket_pending_bets_updated_at ON public.rocket_pending_bets;
CREATE TRIGGER update_rocket_pending_bets_updated_at
  BEFORE UPDATE ON public.rocket_pending_bets
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE OR REPLACE FUNCTION public.rocket_place_bet(p_user uuid, p_round uuid, p_amount numeric, p_auto numeric, p_username text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_round public.rocket_rounds%ROWTYPE;
  v_min numeric; v_max numeric; v_enabled boolean;
  v_balance numeric;
  v_amount numeric;
  v_auto numeric;
  v_pending boolean := false;
BEGIN
  SELECT COALESCE(rocket_enabled, false), COALESCE(rocket_min_bet_eur, 0.10), COALESCE(rocket_max_bet_eur, 1000)
    INTO v_enabled, v_min, v_max FROM public.site_settings WHERE id = 1;
  IF NOT COALESCE(v_enabled, false) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'game_disabled');
  END IF;

  v_amount := round(COALESCE(p_amount, 0), 2);
  IF v_amount < COALESCE(v_min, 0.10) OR v_amount > COALESCE(v_max, 1000) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_amount', 'min', v_min, 'max', v_max);
  END IF;
  v_auto := CASE WHEN p_auto IS NULL OR p_auto <= 1 THEN NULL ELSE round(p_auto, 2) END;

  SELECT * INTO v_round FROM public.rocket_rounds WHERE id = p_round FOR UPDATE;
  IF v_round.id IS NULL OR v_round.phase <> 'betting' OR now() >= v_round.betting_ends_at THEN
    v_pending := true;
  END IF;

  SELECT COALESCE(balance_eur, 0) INTO v_balance FROM public.app_users WHERE id = p_user FOR UPDATE;
  IF v_balance IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'user_not_found');
  END IF;
  IF v_balance < v_amount THEN
    RETURN jsonb_build_object('ok', false, 'error', 'insufficient_balance', 'balance', v_balance);
  END IF;

  IF v_pending THEN
    IF EXISTS (SELECT 1 FROM public.rocket_pending_bets WHERE user_id = p_user) THEN
      RETURN jsonb_build_object('ok', false, 'error', 'already_pending');
    END IF;
    BEGIN
      INSERT INTO public.rocket_pending_bets (user_id, username, amount_eur, auto_cashout)
      VALUES (p_user, p_username, v_amount, v_auto);
    EXCEPTION WHEN unique_violation THEN
      RETURN jsonb_build_object('ok', false, 'error', 'already_pending');
    END;
  ELSE
    IF EXISTS (SELECT 1 FROM public.rocket_pending_bets WHERE user_id = p_user) THEN
      RETURN jsonb_build_object('ok', false, 'error', 'already_pending');
    END IF;
    BEGIN
      INSERT INTO public.rocket_bets (round_id, user_id, username, amount_eur, auto_cashout)
      VALUES (p_round, p_user, p_username, v_amount, v_auto);
    EXCEPTION WHEN unique_violation THEN
      RETURN jsonb_build_object('ok', false, 'error', 'already_bet');
    END;
  END IF;

  UPDATE public.app_users SET balance_eur = COALESCE(balance_eur, 0) - v_amount
   WHERE id = p_user
  RETURNING balance_eur INTO v_balance;

  PERFORM public.rocket_bankroll_move('bet', v_amount, CASE WHEN v_pending THEN NULL ELSE p_round END, p_user, NULL);

  RETURN jsonb_build_object('ok', true, 'balance', v_balance, 'amount', v_amount, 'pending', v_pending);
END;
$function$;

CREATE OR REPLACE FUNCTION public.rocket_cancel_bet(p_user uuid, p_round uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_round public.rocket_rounds%ROWTYPE;
  v_bet public.rocket_bets%ROWTYPE;
  v_pending public.rocket_pending_bets%ROWTYPE;
  v_balance numeric;
BEGIN
  SELECT * INTO v_pending FROM public.rocket_pending_bets WHERE user_id = p_user FOR UPDATE;
  IF v_pending.id IS NOT NULL THEN
    DELETE FROM public.rocket_pending_bets WHERE id = v_pending.id;
    UPDATE public.app_users SET balance_eur = COALESCE(balance_eur, 0) + v_pending.amount_eur
     WHERE id = p_user
    RETURNING balance_eur INTO v_balance;
    PERFORM public.rocket_bankroll_move('refund', -v_pending.amount_eur, NULL, p_user, 'pending');
    RETURN jsonb_build_object('ok', true, 'balance', v_balance, 'refunded', v_pending.amount_eur, 'pending', true);
  END IF;

  SELECT * INTO v_round FROM public.rocket_rounds WHERE id = p_round FOR UPDATE;
  IF v_round.id IS NULL OR v_round.phase <> 'betting' OR now() >= v_round.betting_ends_at THEN
    RETURN jsonb_build_object('ok', false, 'error', 'betting_closed');
  END IF;

  SELECT * INTO v_bet FROM public.rocket_bets
    WHERE round_id = p_round AND user_id = p_user FOR UPDATE;
  IF v_bet.id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'no_bet');
  END IF;

  DELETE FROM public.rocket_bets WHERE id = v_bet.id;

  UPDATE public.app_users SET balance_eur = COALESCE(balance_eur, 0) + v_bet.amount_eur
   WHERE id = p_user
  RETURNING balance_eur INTO v_balance;

  PERFORM public.rocket_bankroll_move('refund', -v_bet.amount_eur, p_round, p_user, NULL);

  RETURN jsonb_build_object('ok', true, 'balance', v_balance, 'refunded', v_bet.amount_eur);
END;
$function$;

CREATE OR REPLACE FUNCTION public.rocket_tick(p_seed text, p_hash text, p_crash numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_growth constant numeric := 0.075;
  v_now timestamptz := now();
  v_betting integer;
  v_round public.rocket_rounds%ROWTYPE;
  v_crash numeric;
  v_p record;
  v_opened boolean := false;
BEGIN
  SELECT COALESCE(rocket_betting_seconds, 5) INTO v_betting FROM public.site_settings WHERE id = 1;
  v_betting := GREATEST(3, LEAST(60, COALESCE(v_betting, 5)));

  SELECT * INTO v_round FROM public.rocket_rounds ORDER BY nonce DESC LIMIT 1 FOR UPDATE;

  IF v_round.id IS NOT NULL AND v_round.phase = 'betting' AND v_now >= v_round.betting_ends_at THEN
    UPDATE public.rocket_rounds
       SET phase = 'flying', started_at = betting_ends_at, updated_at = now()
     WHERE id = v_round.id
    RETURNING * INTO v_round;
  END IF;

  IF v_round.id IS NOT NULL AND v_round.phase = 'flying' THEN
    SELECT crash_multiplier INTO v_crash FROM public.rocket_round_secrets WHERE round_id = v_round.id;
    IF v_crash IS NOT NULL
       AND v_now >= v_round.started_at + make_interval(secs => ln(v_crash) / v_growth) THEN
      PERFORM public.rocket_settle_round(v_round.id);
      SELECT * INTO v_round FROM public.rocket_rounds WHERE id = v_round.id;
    END IF;
  END IF;

  IF v_round.id IS NULL
     OR (v_round.phase = 'crashed' AND v_now >= COALESCE(v_round.crashed_at, v_now) + interval '3 seconds') THEN
    INSERT INTO public.rocket_rounds (seed_hash, phase, betting_ends_at)
    VALUES (p_hash, 'betting', v_now + make_interval(secs => v_betting))
    RETURNING * INTO v_round;
    INSERT INTO public.rocket_round_secrets (round_id, server_seed, crash_multiplier)
    VALUES (v_round.id, p_seed, GREATEST(1.00, LEAST(1000, p_crash)));
    v_opened := true;
  END IF;

  IF v_opened THEN
    FOR v_p IN SELECT * FROM public.rocket_pending_bets FOR UPDATE LOOP
      IF EXISTS (SELECT 1 FROM public.app_users WHERE id = v_p.user_id) THEN
        BEGIN
          INSERT INTO public.rocket_bets (round_id, user_id, username, amount_eur, auto_cashout)
          VALUES (v_round.id, v_p.user_id, v_p.username, v_p.amount_eur, v_p.auto_cashout);
        EXCEPTION WHEN unique_violation THEN
          NULL;
        END;
      ELSE
        PERFORM public.rocket_bankroll_move('refund', -v_p.amount_eur, NULL, v_p.user_id, 'pending_expired');
      END IF;
      DELETE FROM public.rocket_pending_bets WHERE id = v_p.id;
    END LOOP;
  END IF;

  RETURN jsonb_build_object(
    'id', v_round.id,
    'nonce', v_round.nonce,
    'seed_hash', v_round.seed_hash,
    'phase', v_round.phase,
    'betting_ends_at', v_round.betting_ends_at,
    'started_at', v_round.started_at,
    'crashed_at', v_round.crashed_at,
    'crash_multiplier', v_round.crash_multiplier,
    'server_seed_revealed', v_round.server_seed_revealed,
    'server_time', v_now
  );
END;
$function$;

-- ===== 20260905193240_b52e6186-993e-4c5b-9a9c-bce2fa7a2155.sql =====
CREATE TABLE public.recharge_coupons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  amount_eur numeric NOT NULL CHECK (amount_eur > 0),
  batch_id uuid,
  is_active boolean NOT NULL DEFAULT true,
  expires_at timestamptz,
  created_by uuid,
  redeemed_by uuid,
  redeemed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT ALL ON public.recharge_coupons TO service_role;

ALTER TABLE public.recharge_coupons ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_recharge_coupons" ON public.recharge_coupons
  AS RESTRICTIVE TO anon, authenticated
  USING (false) WITH CHECK (false);

CREATE INDEX idx_recharge_coupons_batch ON public.recharge_coupons(batch_id);
CREATE INDEX idx_recharge_coupons_redeemed_by ON public.recharge_coupons(redeemed_by);

CREATE TRIGGER trg_recharge_coupons_updated_at
  BEFORE UPDATE ON public.recharge_coupons
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE OR REPLACE FUNCTION public.redeem_recharge_coupon(_code text, _user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_norm text;
  v_row public.recharge_coupons%ROWTYPE;
  v_balance numeric;
BEGIN
  v_norm := upper(btrim(coalesce(_code, '')));
  IF v_norm = '' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_code');
  END IF;

  SELECT * INTO v_row FROM public.recharge_coupons
   WHERE code = v_norm FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_found');
  END IF;
  IF v_row.redeemed_at IS NOT NULL OR v_row.redeemed_by IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'already_used');
  END IF;
  IF NOT v_row.is_active THEN
    RETURN jsonb_build_object('ok', false, 'error', 'disabled');
  END IF;
  IF v_row.expires_at IS NOT NULL AND v_row.expires_at < now() THEN
    RETURN jsonb_build_object('ok', false, 'error', 'expired');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.app_users WHERE id = _user_id) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'user_not_found');
  END IF;

  UPDATE public.recharge_coupons
     SET redeemed_by = _user_id, redeemed_at = now()
   WHERE id = v_row.id;

  UPDATE public.app_users
     SET balance_eur = round(COALESCE(balance_eur, 0) + v_row.amount_eur, 2)
   WHERE id = _user_id
  RETURNING balance_eur INTO v_balance;

  RETURN jsonb_build_object('ok', true, 'amount_eur', v_row.amount_eur, 'balance', v_balance);
END;
$$;

-- ===== 20260905193318_4edd7ee5-d8aa-4f3c-812c-0472f3f90312.sql =====
REVOKE ALL ON FUNCTION public.redeem_recharge_coupon(text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.redeem_recharge_coupon(text, uuid) TO service_role;

-- ===== 20260905201422_e2be086a-9967-460a-bc6c-383b751dfb5a.sql =====
ALTER TABLE public.recharge_coupons ADD COLUMN IF NOT EXISTS coupon_type text NOT NULL DEFAULT 'wallet_recharge';

-- ===== 20260905203507_c401bd92-b403-41f2-911d-0b7d145ad755.sql =====
ALTER TABLE public.recharge_coupons
  ADD COLUMN IF NOT EXISTS assigned_to uuid,
  ADD COLUMN IF NOT EXISTS assigned_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_recharge_coupons_assigned_to ON public.recharge_coupons(assigned_to);

CREATE INDEX IF NOT EXISTS idx_recharge_coupons_welcome_free
  ON public.recharge_coupons(created_at)
  WHERE coupon_type = 'welcome_member' AND assigned_to IS NULL AND redeemed_by IS NULL AND is_active;

CREATE UNIQUE INDEX IF NOT EXISTS uq_recharge_coupons_welcome_assignee
  ON public.recharge_coupons(assigned_to)
  WHERE coupon_type = 'welcome_member' AND assigned_to IS NOT NULL;

CREATE OR REPLACE FUNCTION public.claim_welcome_coupon(_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_row public.recharge_coupons%ROWTYPE;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.app_users WHERE id = _user_id) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'user_not_found');
  END IF;

  SELECT * INTO v_row FROM public.recharge_coupons
   WHERE coupon_type = 'welcome_member' AND assigned_to = _user_id
   LIMIT 1;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'ok', true,
      'code', v_row.code,
      'amount_eur', v_row.amount_eur,
      'already_assigned', true,
      'redeemed', (v_row.redeemed_at IS NOT NULL)
    );
  END IF;

  SELECT * INTO v_row FROM public.recharge_coupons
   WHERE coupon_type = 'welcome_member'
     AND assigned_to IS NULL
     AND redeemed_by IS NULL
     AND is_active
     AND (expires_at IS NULL OR expires_at > now())
   ORDER BY created_at
   FOR UPDATE SKIP LOCKED
   LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'out_of_stock');
  END IF;

  UPDATE public.recharge_coupons
     SET assigned_to = _user_id, assigned_at = now()
   WHERE id = v_row.id;

  RETURN jsonb_build_object(
    'ok', true,
    'code', v_row.code,
    'amount_eur', v_row.amount_eur,
    'already_assigned', false,
    'redeemed', false
  );
END;
$$;

REVOKE ALL ON FUNCTION public.claim_welcome_coupon(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_welcome_coupon(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.redeem_recharge_coupon(_code text, _user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_norm text;
  v_row public.recharge_coupons%ROWTYPE;
  v_balance numeric;
BEGIN
  v_norm := upper(btrim(coalesce(_code, '')));
  IF v_norm = '' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_code');
  END IF;

  SELECT * INTO v_row FROM public.recharge_coupons
   WHERE code = v_norm FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_found');
  END IF;
  IF v_row.redeemed_at IS NOT NULL OR v_row.redeemed_by IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'already_used');
  END IF;
  IF NOT v_row.is_active THEN
    RETURN jsonb_build_object('ok', false, 'error', 'disabled');
  END IF;
  IF v_row.expires_at IS NOT NULL AND v_row.expires_at < now() THEN
    RETURN jsonb_build_object('ok', false, 'error', 'expired');
  END IF;
  IF v_row.assigned_to IS NOT NULL AND v_row.assigned_to <> _user_id THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_yours');
  END IF;
  IF v_row.assigned_to IS NULL AND v_row.coupon_type = 'welcome_member' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_yours');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.app_users WHERE id = _user_id) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'user_not_found');
  END IF;

  UPDATE public.recharge_coupons
     SET redeemed_by = _user_id, redeemed_at = now()
   WHERE id = v_row.id;

  UPDATE public.app_users
     SET balance_eur = round(COALESCE(balance_eur, 0) + v_row.amount_eur, 2)
   WHERE id = _user_id
  RETURNING balance_eur INTO v_balance;

  RETURN jsonb_build_object('ok', true, 'amount_eur', v_row.amount_eur, 'balance', v_balance);
END;
$$;

-- ===== 20260905203746_f56ab297-7f3f-4286-8153-af11079c5270.sql =====
DROP INDEX IF EXISTS public.idx_recharge_coupons_welcome_free;
DROP INDEX IF EXISTS public.uq_recharge_coupons_welcome_assignee;

CREATE INDEX IF NOT EXISTS idx_recharge_coupons_welcome_free
  ON public.recharge_coupons(created_at)
  WHERE coupon_type = 'member_welcome' AND assigned_to IS NULL AND redeemed_by IS NULL AND is_active;

CREATE UNIQUE INDEX IF NOT EXISTS uq_recharge_coupons_welcome_assignee
  ON public.recharge_coupons(assigned_to)
  WHERE coupon_type = 'member_welcome' AND assigned_to IS NOT NULL;

CREATE OR REPLACE FUNCTION public.claim_welcome_coupon(_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_row public.recharge_coupons%ROWTYPE;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.app_users WHERE id = _user_id) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'user_not_found');
  END IF;

  SELECT * INTO v_row FROM public.recharge_coupons
   WHERE coupon_type = 'member_welcome' AND assigned_to = _user_id
   LIMIT 1;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'ok', true,
      'code', v_row.code,
      'amount_eur', v_row.amount_eur,
      'already_assigned', true,
      'redeemed', (v_row.redeemed_at IS NOT NULL)
    );
  END IF;

  SELECT * INTO v_row FROM public.recharge_coupons
   WHERE coupon_type = 'member_welcome'
     AND assigned_to IS NULL
     AND redeemed_by IS NULL
     AND is_active
     AND (expires_at IS NULL OR expires_at > now())
   ORDER BY created_at
   FOR UPDATE SKIP LOCKED
   LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'out_of_stock');
  END IF;

  UPDATE public.recharge_coupons
     SET assigned_to = _user_id, assigned_at = now()
   WHERE id = v_row.id;

  RETURN jsonb_build_object(
    'ok', true,
    'code', v_row.code,
    'amount_eur', v_row.amount_eur,
    'already_assigned', false,
    'redeemed', false
  );
END;
$$;

REVOKE ALL ON FUNCTION public.claim_welcome_coupon(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_welcome_coupon(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.redeem_recharge_coupon(_code text, _user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_norm text;
  v_row public.recharge_coupons%ROWTYPE;
  v_balance numeric;
BEGIN
  v_norm := upper(btrim(coalesce(_code, '')));
  IF v_norm = '' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_code');
  END IF;

  SELECT * INTO v_row FROM public.recharge_coupons
   WHERE code = v_norm FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_found');
  END IF;
  IF v_row.redeemed_at IS NOT NULL OR v_row.redeemed_by IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'already_used');
  END IF;
  IF NOT v_row.is_active THEN
    RETURN jsonb_build_object('ok', false, 'error', 'disabled');
  END IF;
  IF v_row.expires_at IS NOT NULL AND v_row.expires_at < now() THEN
    RETURN jsonb_build_object('ok', false, 'error', 'expired');
  END IF;
  IF v_row.assigned_to IS NOT NULL AND v_row.assigned_to <> _user_id THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_yours');
  END IF;
  IF v_row.assigned_to IS NULL AND v_row.coupon_type = 'member_welcome' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_yours');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.app_users WHERE id = _user_id) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'user_not_found');
  END IF;

  UPDATE public.recharge_coupons
     SET redeemed_by = _user_id, redeemed_at = now()
   WHERE id = v_row.id;

  UPDATE public.app_users
     SET balance_eur = round(COALESCE(balance_eur, 0) + v_row.amount_eur, 2)
   WHERE id = _user_id
  RETURNING balance_eur INTO v_balance;

  RETURN jsonb_build_object('ok', true, 'amount_eur', v_row.amount_eur, 'balance', v_balance);
END;
$$;

-- ===== 20260905210558_32135d4b-2092-4d90-b9cd-e4bcb065bd3c.sql =====
-- 1) Les mises ne sont plus lisibles publiquement (l'app les lit côté serveur)
DROP POLICY IF EXISTS "Rocket bets are public" ON public.rocket_bets;
DROP POLICY IF EXISTS rocket_bets_deny_all ON public.rocket_bets;
CREATE POLICY rocket_bets_deny_all ON public.rocket_bets
  AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

-- 2) Vérification du bannissement + mise
CREATE OR REPLACE FUNCTION public.rocket_place_bet(p_user uuid, p_round uuid, p_amount numeric, p_auto numeric, p_username text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_round public.rocket_rounds%ROWTYPE;
  v_min numeric; v_max numeric; v_enabled boolean;
  v_balance numeric;
  v_amount numeric;
  v_auto numeric;
  v_pending boolean := false;
  v_banned boolean; v_ban_until timestamptz;
BEGIN
  SELECT COALESCE(rocket_enabled, false), COALESCE(rocket_min_bet_eur, 0.10), COALESCE(rocket_max_bet_eur, 1000)
    INTO v_enabled, v_min, v_max FROM public.site_settings WHERE id = 1;
  IF NOT COALESCE(v_enabled, false) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'game_disabled');
  END IF;

  SELECT COALESCE(is_banned, false), ban_until INTO v_banned, v_ban_until
    FROM public.app_users WHERE id = p_user;
  IF COALESCE(v_banned, false) AND (v_ban_until IS NULL OR v_ban_until > now()) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'account_banned');
  END IF;

  v_amount := round(COALESCE(p_amount, 0), 2);
  IF v_amount IS NULL OR v_amount < COALESCE(v_min, 0.10) OR v_amount > COALESCE(v_max, 1000) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_amount', 'min', v_min, 'max', v_max);
  END IF;
  v_auto := CASE WHEN p_auto IS NULL OR p_auto <= 1 THEN NULL ELSE LEAST(round(p_auto, 2), 1000) END;

  SELECT * INTO v_round FROM public.rocket_rounds WHERE id = p_round FOR UPDATE;
  IF v_round.id IS NULL OR v_round.phase <> 'betting' OR now() >= v_round.betting_ends_at THEN
    v_pending := true;
  END IF;

  SELECT COALESCE(balance_eur, 0) INTO v_balance FROM public.app_users WHERE id = p_user FOR UPDATE;
  IF v_balance IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'user_not_found');
  END IF;
  IF v_balance < v_amount THEN
    RETURN jsonb_build_object('ok', false, 'error', 'insufficient_balance', 'balance', v_balance);
  END IF;

  IF EXISTS (SELECT 1 FROM public.rocket_pending_bets WHERE user_id = p_user) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'already_pending');
  END IF;

  IF v_pending THEN
    BEGIN
      INSERT INTO public.rocket_pending_bets (user_id, username, amount_eur, auto_cashout)
      VALUES (p_user, p_username, v_amount, v_auto);
    EXCEPTION WHEN unique_violation THEN
      RETURN jsonb_build_object('ok', false, 'error', 'already_pending');
    END;
  ELSE
    BEGIN
      INSERT INTO public.rocket_bets (round_id, user_id, username, amount_eur, auto_cashout)
      VALUES (p_round, p_user, p_username, v_amount, v_auto);
    EXCEPTION WHEN unique_violation THEN
      RETURN jsonb_build_object('ok', false, 'error', 'already_bet');
    END;
  END IF;

  UPDATE public.app_users SET balance_eur = COALESCE(balance_eur, 0) - v_amount
   WHERE id = p_user
  RETURNING balance_eur INTO v_balance;

  PERFORM public.rocket_bankroll_move('bet', v_amount, CASE WHEN v_pending THEN NULL ELSE p_round END, p_user, NULL);

  RETURN jsonb_build_object('ok', true, 'balance', v_balance, 'amount', v_amount, 'pending', v_pending);
END;
$function$;

-- 3) Encaissement : refus pour les comptes bannis
CREATE OR REPLACE FUNCTION public.rocket_cashout(p_user uuid, p_round uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_growth constant numeric := 0.075;
  v_round public.rocket_rounds%ROWTYPE;
  v_bet public.rocket_bets%ROWTYPE;
  v_crash numeric; v_max numeric;
  v_elapsed numeric; v_mult numeric; v_payout numeric; v_balance numeric;
  v_wanted numeric; v_pot numeric;
  v_banned boolean; v_ban_until timestamptz;
BEGIN
  SELECT COALESCE(is_banned, false), ban_until INTO v_banned, v_ban_until
    FROM public.app_users WHERE id = p_user;
  IF COALESCE(v_banned, false) AND (v_ban_until IS NULL OR v_ban_until > now()) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'account_banned');
  END IF;

  SELECT * INTO v_round FROM public.rocket_rounds WHERE id = p_round;
  IF v_round.id IS NULL OR v_round.phase <> 'flying' OR v_round.started_at IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_flying');
  END IF;

  SELECT * INTO v_bet FROM public.rocket_bets
    WHERE round_id = p_round AND user_id = p_user FOR UPDATE;
  IF v_bet.id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'no_bet');
  END IF;
  IF v_bet.cashout_multiplier IS NOT NULL THEN
    RETURN jsonb_build_object('ok', true, 'already', true,
      'multiplier', v_bet.cashout_multiplier, 'payout', v_bet.payout_eur);
  END IF;

  SELECT crash_multiplier INTO v_crash FROM public.rocket_round_secrets WHERE round_id = p_round;
  SELECT COALESCE(rocket_max_payout_eur, 5000) INTO v_max FROM public.site_settings WHERE id = 1;
  v_max := COALESCE(v_max, 5000);

  v_elapsed := GREATEST(0, EXTRACT(EPOCH FROM (now() - v_round.started_at)));
  v_mult := floor(exp(v_growth * v_elapsed) * 100) / 100;

  IF v_crash IS NULL OR v_mult >= v_crash THEN
    RETURN jsonb_build_object('ok', false, 'error', 'too_late');
  END IF;

  v_wanted := LEAST(round(v_bet.amount_eur * v_mult, 2), v_max);
  SELECT COALESCE(balance_eur, 0) INTO v_pot FROM public.rocket_bankroll WHERE id = 1;
  v_payout := GREATEST(0, LEAST(v_wanted, COALESCE(v_pot, 0)));

  UPDATE public.rocket_bets
     SET cashout_multiplier = v_mult,
         payout_eur = v_payout,
         requested_payout_eur = v_wanted,
         capped = (v_payout < v_wanted),
         cashed_out_at = now()
   WHERE id = v_bet.id;

  IF v_payout > 0 THEN
    PERFORM public.rocket_bankroll_move('payout', -v_payout, p_round, p_user, NULL);
  END IF;

  UPDATE public.app_users SET balance_eur = COALESCE(balance_eur, 0) + v_payout
   WHERE id = p_user
  RETURNING balance_eur INTO v_balance;

  RETURN jsonb_build_object('ok', true, 'multiplier', v_mult, 'payout', v_payout,
    'balance', v_balance, 'capped', (v_payout < v_wanted), 'requested', v_wanted);
END;
$function$;

-- 4) Le multiplicateur est recalculé/vérifié en base, et les mises en attente sont remboursées si elles ne peuvent pas rejoindre la manche
CREATE OR REPLACE FUNCTION public.rocket_crash_from_hash(p_hash text, p_edge numeric)
 RETURNS numeric
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v_edge numeric := LEAST(50, GREATEST(0, COALESCE(p_edge, 3))) / 100;
  v_r numeric;
  v_crash numeric;
BEGIN
  IF p_hash IS NULL OR length(p_hash) < 13 THEN RETURN 1.00; END IF;
  -- 13 premiers caractères hexadécimaux ramenés dans [0,1)
  v_r := ('x' || lpad(substr(p_hash, 1, 13), 16, '0'))::bit(64)::bigint::numeric / power(2::numeric, 52);
  IF v_r >= 1 THEN RETURN 1000; END IF;
  v_crash := floor(((1 - v_edge) / (1 - v_r)) * 100) / 100;
  RETURN LEAST(1000, GREATEST(1, v_crash));
END;
$function$;

CREATE OR REPLACE FUNCTION public.rocket_tick(p_seed text, p_hash text, p_crash numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_growth constant numeric := 0.075;
  v_now timestamptz := now();
  v_betting integer;
  v_round public.rocket_rounds%ROWTYPE;
  v_crash numeric;
  v_p record;
  v_opened boolean := false;
  v_edge numeric;
  v_hash text;
  v_seed_crash numeric;
BEGIN
  SELECT COALESCE(rocket_betting_seconds, 5), COALESCE(rocket_house_edge_percent, 3)
    INTO v_betting, v_edge FROM public.site_settings WHERE id = 1;
  v_betting := GREATEST(3, LEAST(60, COALESCE(v_betting, 5)));

  SELECT * INTO v_round FROM public.rocket_rounds ORDER BY nonce DESC LIMIT 1 FOR UPDATE;

  IF v_round.id IS NOT NULL AND v_round.phase = 'betting' AND v_now >= v_round.betting_ends_at THEN
    UPDATE public.rocket_rounds
       SET phase = 'flying', started_at = betting_ends_at, updated_at = now()
     WHERE id = v_round.id
    RETURNING * INTO v_round;
  END IF;

  IF v_round.id IS NOT NULL AND v_round.phase = 'flying' THEN
    SELECT crash_multiplier INTO v_crash FROM public.rocket_round_secrets WHERE round_id = v_round.id;
    IF v_crash IS NOT NULL
       AND v_now >= v_round.started_at + make_interval(secs => ln(v_crash) / v_growth) THEN
      PERFORM public.rocket_settle_round(v_round.id);
      SELECT * INTO v_round FROM public.rocket_rounds WHERE id = v_round.id;
    END IF;
  END IF;

  IF v_round.id IS NULL
     OR (v_round.phase = 'crashed' AND v_now >= COALESCE(v_round.crashed_at, v_now) + interval '3 seconds') THEN
    -- L'empreinte est recalculée depuis la graine et le multiplicateur dérivé de
    -- l'empreinte : la valeur fournie par l'appelant n'est jamais utilisée telle quelle.
    IF p_seed IS NULL OR length(p_seed) < 32 THEN
      RETURN jsonb_build_object('error', 'invalid_seed');
    END IF;
    v_hash := encode(extensions.digest(p_seed, 'sha256'), 'hex');
    v_seed_crash := public.rocket_crash_from_hash(v_hash, v_edge);

    INSERT INTO public.rocket_rounds (seed_hash, phase, betting_ends_at)
    VALUES (v_hash, 'betting', v_now + make_interval(secs => v_betting))
    RETURNING * INTO v_round;
    INSERT INTO public.rocket_round_secrets (round_id, server_seed, crash_multiplier)
    VALUES (v_round.id, p_seed, v_seed_crash);
    v_opened := true;
  END IF;

  IF v_opened THEN
    FOR v_p IN SELECT * FROM public.rocket_pending_bets FOR UPDATE LOOP
      IF EXISTS (SELECT 1 FROM public.app_users WHERE id = v_p.user_id AND NOT COALESCE(is_banned, false)) THEN
        BEGIN
          INSERT INTO public.rocket_bets (round_id, user_id, username, amount_eur, auto_cashout)
          VALUES (v_round.id, v_p.user_id, v_p.username, v_p.amount_eur, v_p.auto_cashout);
        EXCEPTION WHEN unique_violation THEN
          -- Impossible de rejoindre la manche : la mise déjà débitée est remboursée.
          UPDATE public.app_users SET balance_eur = COALESCE(balance_eur, 0) + v_p.amount_eur
           WHERE id = v_p.user_id;
          PERFORM public.rocket_bankroll_move('refund', -v_p.amount_eur, NULL, v_p.user_id, 'pending_conflict');
        END;
      ELSE
        UPDATE public.app_users SET balance_eur = COALESCE(balance_eur, 0) + v_p.amount_eur
         WHERE id = v_p.user_id;
        PERFORM public.rocket_bankroll_move('refund', -v_p.amount_eur, NULL, v_p.user_id, 'pending_expired');
      END IF;
      DELETE FROM public.rocket_pending_bets WHERE id = v_p.id;
    END LOOP;
  END IF;

  RETURN jsonb_build_object(
    'id', v_round.id,
    'nonce', v_round.nonce,
    'seed_hash', v_round.seed_hash,
    'phase', v_round.phase,
    'betting_ends_at', v_round.betting_ends_at,
    'started_at', v_round.started_at,
    'crashed_at', v_round.crashed_at,
    'crash_multiplier', v_round.crash_multiplier,
    'server_seed_revealed', v_round.server_seed_revealed,
    'server_time', v_now
  );
END;
$function$;

-- ===== 20260905212050_dc54dd28-616b-4992-8b8a-2e12918b7ab5.sql =====
-- ============ Réglages des joueurs d'ambiance ============
ALTER TABLE public.site_settings
  ADD COLUMN IF NOT EXISTS rocket_bots_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS rocket_bots_min integer NOT NULL DEFAULT 5,
  ADD COLUMN IF NOT EXISTS rocket_bots_max integer NOT NULL DEFAULT 15,
  ADD COLUMN IF NOT EXISTS rocket_bots_min_bet_eur numeric(12,2) NOT NULL DEFAULT 0.10,
  ADD COLUMN IF NOT EXISTS rocket_bots_max_bet_eur numeric(12,2) NOT NULL DEFAULT 50.00;

-- ============ Mises simulées des bots ============
CREATE TABLE IF NOT EXISTS public.rocket_bot_bets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  round_id uuid NOT NULL REFERENCES public.rocket_rounds(id) ON DELETE CASCADE,
  username text,
  amount_eur numeric(12,2) NOT NULL,
  auto_cashout numeric(12,2),
  cashout_multiplier numeric(12,2),
  payout_eur numeric(12,2),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS rocket_bot_bets_round_idx ON public.rocket_bot_bets (round_id);

GRANT ALL ON public.rocket_bot_bets TO service_role;
ALTER TABLE public.rocket_bot_bets ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Rocket bot bets deny all" ON public.rocket_bot_bets AS RESTRICTIVE FOR ALL USING (false) WITH CHECK (false);

-- Mise à jour de la ligne site_settings par défaut si elle n'a pas encore les colonnes
UPDATE public.site_settings
   SET rocket_bots_enabled = COALESCE(rocket_bots_enabled, true),
       rocket_bots_min = COALESCE(rocket_bots_min, 5),
       rocket_bots_max = COALESCE(rocket_bots_max, 15),
       rocket_bots_min_bet_eur = COALESCE(rocket_bots_min_bet_eur, 0.10),
       rocket_bots_max_bet_eur = COALESCE(rocket_bots_max_bet_eur, 50.00);

-- ===== 20260905212630_089d9f75-481f-47a7-a209-d8e0a81068f8.sql =====
CREATE UNIQUE INDEX IF NOT EXISTS rocket_bot_bets_round_username_idx
  ON public.rocket_bot_bets (round_id, username);

CREATE INDEX IF NOT EXISTS rocket_bot_bets_unresolved_idx
  ON public.rocket_bot_bets (round_id) WHERE cashout_multiplier IS NULL;

-- ===== 20260906112026_6cfbd451-ecc5-4788-a22a-19c8846ef8dc.sql =====
-- 1) Réglages du jeu en points
ALTER TABLE public.site_settings
  ADD COLUMN IF NOT EXISTS rocket_min_bet_points integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS rocket_max_bet_points integer NOT NULL DEFAULT 10000,
  ADD COLUMN IF NOT EXISTS rocket_default_bet_points integer NOT NULL DEFAULT 10,
  ADD COLUMN IF NOT EXISTS rocket_max_payout_points integer NOT NULL DEFAULT 50000,
  ADD COLUMN IF NOT EXISTS rocket_bots_min_bet_points integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS rocket_bots_max_bet_points integer NOT NULL DEFAULT 500;

-- 2) Mise : débit des points du joueur
CREATE OR REPLACE FUNCTION public.rocket_place_bet(p_user uuid, p_round uuid, p_amount numeric, p_auto numeric, p_username text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_round public.rocket_rounds%ROWTYPE;
  v_min integer; v_max integer; v_enabled boolean;
  v_points integer;
  v_amount integer;
  v_auto numeric;
  v_pending boolean := false;
  v_banned boolean; v_ban_until timestamptz;
BEGIN
  SELECT COALESCE(rocket_enabled, false), COALESCE(rocket_min_bet_points, 1), COALESCE(rocket_max_bet_points, 10000)
    INTO v_enabled, v_min, v_max FROM public.site_settings WHERE id = 1;
  IF NOT COALESCE(v_enabled, false) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'game_disabled');
  END IF;

  SELECT COALESCE(is_banned, false), ban_until INTO v_banned, v_ban_until
    FROM public.app_users WHERE id = p_user;
  IF COALESCE(v_banned, false) AND (v_ban_until IS NULL OR v_ban_until > now()) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'account_banned');
  END IF;

  v_amount := floor(COALESCE(p_amount, 0))::integer;
  IF v_amount IS NULL OR v_amount < COALESCE(v_min, 1) OR v_amount > COALESCE(v_max, 10000) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_amount', 'min', v_min, 'max', v_max);
  END IF;
  v_auto := CASE WHEN p_auto IS NULL OR p_auto <= 1 THEN NULL ELSE LEAST(round(p_auto, 2), 1000) END;

  SELECT * INTO v_round FROM public.rocket_rounds WHERE id = p_round FOR UPDATE;
  IF v_round.id IS NULL OR v_round.phase <> 'betting' OR now() >= v_round.betting_ends_at THEN
    v_pending := true;
  END IF;

  SELECT COALESCE(points_balance, 0) INTO v_points FROM public.app_users WHERE id = p_user FOR UPDATE;
  IF v_points IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'user_not_found');
  END IF;
  IF v_points < v_amount THEN
    RETURN jsonb_build_object('ok', false, 'error', 'insufficient_balance', 'balance', v_points);
  END IF;

  IF EXISTS (SELECT 1 FROM public.rocket_pending_bets WHERE user_id = p_user) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'already_pending');
  END IF;

  IF v_pending THEN
    BEGIN
      INSERT INTO public.rocket_pending_bets (user_id, username, amount_eur, auto_cashout)
      VALUES (p_user, p_username, v_amount, v_auto);
    EXCEPTION WHEN unique_violation THEN
      RETURN jsonb_build_object('ok', false, 'error', 'already_pending');
    END;
  ELSE
    BEGIN
      INSERT INTO public.rocket_bets (round_id, user_id, username, amount_eur, auto_cashout)
      VALUES (p_round, p_user, p_username, v_amount, v_auto);
    EXCEPTION WHEN unique_violation THEN
      RETURN jsonb_build_object('ok', false, 'error', 'already_bet');
    END;
  END IF;

  UPDATE public.app_users SET points_balance = GREATEST(0, COALESCE(points_balance, 0) - v_amount)
   WHERE id = p_user
  RETURNING points_balance INTO v_points;

  PERFORM public.rocket_bankroll_move('bet', v_amount, CASE WHEN v_pending THEN NULL ELSE p_round END, p_user, NULL);

  RETURN jsonb_build_object('ok', true, 'balance', v_points, 'amount', v_amount, 'pending', v_pending);
END;
$function$;

-- 3) Encaissement : crédit des points
CREATE OR REPLACE FUNCTION public.rocket_cashout(p_user uuid, p_round uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_growth constant numeric := 0.075;
  v_round public.rocket_rounds%ROWTYPE;
  v_bet public.rocket_bets%ROWTYPE;
  v_crash numeric; v_max integer;
  v_elapsed numeric; v_mult numeric; v_payout integer; v_points integer;
  v_wanted integer; v_pot numeric;
  v_banned boolean; v_ban_until timestamptz;
BEGIN
  SELECT COALESCE(is_banned, false), ban_until INTO v_banned, v_ban_until
    FROM public.app_users WHERE id = p_user;
  IF COALESCE(v_banned, false) AND (v_ban_until IS NULL OR v_ban_until > now()) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'account_banned');
  END IF;

  SELECT * INTO v_round FROM public.rocket_rounds WHERE id = p_round;
  IF v_round.id IS NULL OR v_round.phase <> 'flying' OR v_round.started_at IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_flying');
  END IF;

  SELECT * INTO v_bet FROM public.rocket_bets
    WHERE round_id = p_round AND user_id = p_user FOR UPDATE;
  IF v_bet.id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'no_bet');
  END IF;
  IF v_bet.cashout_multiplier IS NOT NULL THEN
    RETURN jsonb_build_object('ok', true, 'already', true,
      'multiplier', v_bet.cashout_multiplier, 'payout', v_bet.payout_eur);
  END IF;

  SELECT crash_multiplier INTO v_crash FROM public.rocket_round_secrets WHERE round_id = p_round;
  SELECT COALESCE(rocket_max_payout_points, 50000) INTO v_max FROM public.site_settings WHERE id = 1;
  v_max := COALESCE(v_max, 50000);

  v_elapsed := GREATEST(0, EXTRACT(EPOCH FROM (now() - v_round.started_at)));
  v_mult := floor(exp(v_growth * v_elapsed) * 100) / 100;

  IF v_crash IS NULL OR v_mult >= v_crash THEN
    RETURN jsonb_build_object('ok', false, 'error', 'too_late');
  END IF;

  v_wanted := LEAST(floor(v_bet.amount_eur * v_mult)::integer, v_max);
  SELECT COALESCE(balance_eur, 0) INTO v_pot FROM public.rocket_bankroll WHERE id = 1;
  v_payout := GREATEST(0, LEAST(v_wanted, floor(COALESCE(v_pot, 0))::integer));

  UPDATE public.rocket_bets
     SET cashout_multiplier = v_mult,
         payout_eur = v_payout,
         requested_payout_eur = v_wanted,
         capped = (v_payout < v_wanted),
         cashed_out_at = now()
   WHERE id = v_bet.id;

  IF v_payout > 0 THEN
    PERFORM public.rocket_bankroll_move('payout', -v_payout, p_round, p_user, NULL);
  END IF;

  UPDATE public.app_users SET points_balance = COALESCE(points_balance, 0) + v_payout
   WHERE id = p_user
  RETURNING points_balance INTO v_points;

  RETURN jsonb_build_object('ok', true, 'multiplier', v_mult, 'payout', v_payout,
    'balance', v_points, 'capped', (v_payout < v_wanted), 'requested', v_wanted);
END;
$function$;

-- 4) Annulation : remboursement en points
CREATE OR REPLACE FUNCTION public.rocket_cancel_bet(p_user uuid, p_round uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_round public.rocket_rounds%ROWTYPE;
  v_bet public.rocket_bets%ROWTYPE;
  v_pending public.rocket_pending_bets%ROWTYPE;
  v_points integer;
BEGIN
  SELECT * INTO v_pending FROM public.rocket_pending_bets WHERE user_id = p_user FOR UPDATE;
  IF v_pending.id IS NOT NULL THEN
    DELETE FROM public.rocket_pending_bets WHERE id = v_pending.id;
    UPDATE public.app_users SET points_balance = COALESCE(points_balance, 0) + floor(v_pending.amount_eur)::integer
     WHERE id = p_user
    RETURNING points_balance INTO v_points;
    PERFORM public.rocket_bankroll_move('refund', -v_pending.amount_eur, NULL, p_user, 'pending');
    RETURN jsonb_build_object('ok', true, 'balance', v_points, 'refunded', v_pending.amount_eur, 'pending', true);
  END IF;

  SELECT * INTO v_round FROM public.rocket_rounds WHERE id = p_round FOR UPDATE;
  IF v_round.id IS NULL OR v_round.phase <> 'betting' OR now() >= v_round.betting_ends_at THEN
    RETURN jsonb_build_object('ok', false, 'error', 'betting_closed');
  END IF;

  SELECT * INTO v_bet FROM public.rocket_bets
    WHERE round_id = p_round AND user_id = p_user FOR UPDATE;
  IF v_bet.id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'no_bet');
  END IF;

  DELETE FROM public.rocket_bets WHERE id = v_bet.id;

  UPDATE public.app_users SET points_balance = COALESCE(points_balance, 0) + floor(v_bet.amount_eur)::integer
   WHERE id = p_user
  RETURNING points_balance INTO v_points;

  PERFORM public.rocket_bankroll_move('refund', -v_bet.amount_eur, p_round, p_user, NULL);

  RETURN jsonb_build_object('ok', true, 'balance', v_points, 'refunded', v_bet.amount_eur);
END;
$function$;

-- 5) Règlement de manche : encaissements automatiques en points
CREATE OR REPLACE FUNCTION public.rocket_settle_round(p_round uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_growth constant numeric := 0.075;
  v_crash numeric;
  v_seed text;
  v_started timestamptz;
  v_max integer;
  r record;
  v_payout integer;
  v_wanted integer;
  v_pot numeric;
BEGIN
  SELECT started_at INTO v_started FROM public.rocket_rounds WHERE id = p_round FOR UPDATE;
  IF v_started IS NULL THEN RETURN; END IF;

  SELECT crash_multiplier, server_seed INTO v_crash, v_seed
    FROM public.rocket_round_secrets WHERE round_id = p_round;
  IF v_crash IS NULL THEN RETURN; END IF;

  SELECT COALESCE(rocket_max_payout_points, 50000) INTO v_max FROM public.site_settings WHERE id = 1;
  v_max := COALESCE(v_max, 50000);

  FOR r IN
    SELECT * FROM public.rocket_bets
     WHERE round_id = p_round
       AND cashout_multiplier IS NULL
       AND auto_cashout IS NOT NULL
       AND auto_cashout > 1
       AND auto_cashout < v_crash
     ORDER BY created_at
  LOOP
    v_wanted := LEAST(floor(r.amount_eur * r.auto_cashout)::integer, v_max);
    SELECT COALESCE(balance_eur, 0) INTO v_pot FROM public.rocket_bankroll WHERE id = 1;
    v_payout := GREATEST(0, LEAST(v_wanted, floor(COALESCE(v_pot, 0))::integer));

    UPDATE public.rocket_bets
       SET cashout_multiplier = r.auto_cashout,
           payout_eur = v_payout,
           requested_payout_eur = v_wanted,
           capped = (v_payout < v_wanted),
           cashed_out_at = v_started + make_interval(secs => ln(r.auto_cashout) / v_growth)
     WHERE id = r.id;

    IF v_payout > 0 THEN
      PERFORM public.rocket_bankroll_move('payout', -v_payout, p_round, r.user_id, NULL);
      UPDATE public.app_users
         SET points_balance = COALESCE(points_balance, 0) + v_payout
       WHERE id = r.user_id;
    END IF;
  END LOOP;

  UPDATE public.rocket_bets
     SET payout_eur = 0
   WHERE round_id = p_round AND cashout_multiplier IS NULL;

  UPDATE public.rocket_rounds
     SET phase = 'crashed',
         crashed_at = v_started + make_interval(secs => ln(v_crash) / v_growth),
         crash_multiplier = v_crash,
         server_seed_revealed = v_seed,
         updated_at = now()
   WHERE id = p_round;
END;
$function$;

-- 6) Passage d'une manche à l'autre : remboursements en points
CREATE OR REPLACE FUNCTION public.rocket_tick(p_seed text, p_hash text, p_crash numeric)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_growth constant numeric := 0.075;
  v_now timestamptz := now();
  v_betting integer;
  v_round public.rocket_rounds%ROWTYPE;
  v_crash numeric;
  v_p record;
  v_opened boolean := false;
  v_edge numeric;
  v_hash text;
  v_seed_crash numeric;
BEGIN
  SELECT COALESCE(rocket_betting_seconds, 5), COALESCE(rocket_house_edge_percent, 3)
    INTO v_betting, v_edge FROM public.site_settings WHERE id = 1;
  v_betting := GREATEST(3, LEAST(60, COALESCE(v_betting, 5)));

  SELECT * INTO v_round FROM public.rocket_rounds ORDER BY nonce DESC LIMIT 1 FOR UPDATE;

  IF v_round.id IS NOT NULL AND v_round.phase = 'betting' AND v_now >= v_round.betting_ends_at THEN
    UPDATE public.rocket_rounds
       SET phase = 'flying', started_at = betting_ends_at, updated_at = now()
     WHERE id = v_round.id
    RETURNING * INTO v_round;
  END IF;

  IF v_round.id IS NOT NULL AND v_round.phase = 'flying' THEN
    SELECT crash_multiplier INTO v_crash FROM public.rocket_round_secrets WHERE round_id = v_round.id;
    IF v_crash IS NOT NULL
       AND v_now >= v_round.started_at + make_interval(secs => ln(v_crash) / v_growth) THEN
      PERFORM public.rocket_settle_round(v_round.id);
      SELECT * INTO v_round FROM public.rocket_rounds WHERE id = v_round.id;
    END IF;
  END IF;

  IF v_round.id IS NULL
     OR (v_round.phase = 'crashed' AND v_now >= COALESCE(v_round.crashed_at, v_now) + interval '3 seconds') THEN
    IF p_seed IS NULL OR length(p_seed) < 32 THEN
      RETURN jsonb_build_object('error', 'invalid_seed');
    END IF;
    v_hash := encode(extensions.digest(p_seed, 'sha256'), 'hex');
    v_seed_crash := public.rocket_crash_from_hash(v_hash, v_edge);

    INSERT INTO public.rocket_rounds (seed_hash, phase, betting_ends_at)
    VALUES (v_hash, 'betting', v_now + make_interval(secs => v_betting))
    RETURNING * INTO v_round;
    INSERT INTO public.rocket_round_secrets (round_id, server_seed, crash_multiplier)
    VALUES (v_round.id, p_seed, v_seed_crash);
    v_opened := true;
  END IF;

  IF v_opened THEN
    FOR v_p IN SELECT * FROM public.rocket_pending_bets FOR UPDATE LOOP
      IF EXISTS (SELECT 1 FROM public.app_users WHERE id = v_p.user_id AND NOT COALESCE(is_banned, false)) THEN
        BEGIN
          INSERT INTO public.rocket_bets (round_id, user_id, username, amount_eur, auto_cashout)
          VALUES (v_round.id, v_p.user_id, v_p.username, v_p.amount_eur, v_p.auto_cashout);
        EXCEPTION WHEN unique_violation THEN
          UPDATE public.app_users SET points_balance = COALESCE(points_balance, 0) + floor(v_p.amount_eur)::integer
           WHERE id = v_p.user_id;
          PERFORM public.rocket_bankroll_move('refund', -v_p.amount_eur, NULL, v_p.user_id, 'pending_conflict');
        END;
      ELSE
        UPDATE public.app_users SET points_balance = COALESCE(points_balance, 0) + floor(v_p.amount_eur)::integer
         WHERE id = v_p.user_id;
        PERFORM public.rocket_bankroll_move('refund', -v_p.amount_eur, NULL, v_p.user_id, 'pending_expired');
      END IF;
      DELETE FROM public.rocket_pending_bets WHERE id = v_p.id;
    END LOOP;
  END IF;

  RETURN jsonb_build_object(
    'id', v_round.id,
    'nonce', v_round.nonce,
    'seed_hash', v_round.seed_hash,
    'phase', v_round.phase,
    'betting_ends_at', v_round.betting_ends_at,
    'started_at', v_round.started_at,
    'crashed_at', v_round.crashed_at,
    'crash_multiplier', v_round.crash_multiplier,
    'server_seed_revealed', v_round.server_seed_revealed,
    'server_time', v_now
  );
END;
$function$;

-- 7) Dépôt/retrait admin sur la cagnotte, en points entiers
CREATE OR REPLACE FUNCTION public.rocket_bankroll_adjust(p_type text, p_amount numeric, p_note text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_amount numeric := floor(COALESCE(p_amount, 0));
  v_balance numeric;
BEGIN
  IF p_type NOT IN ('admin_deposit', 'admin_withdraw') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_type');
  END IF;
  IF v_amount <= 0 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_amount');
  END IF;

  INSERT INTO public.rocket_bankroll (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
  SELECT balance_eur INTO v_balance FROM public.rocket_bankroll WHERE id = 1;

  IF p_type = 'admin_withdraw' AND COALESCE(v_balance, 0) < v_amount THEN
    RETURN jsonb_build_object('ok', false, 'error', 'insufficient_bankroll', 'balance', COALESCE(v_balance, 0));
  END IF;

  v_balance := public.rocket_bankroll_move(
    p_type,
    CASE WHEN p_type = 'admin_deposit' THEN v_amount ELSE -v_amount END,
    NULL, NULL, NULLIF(left(COALESCE(p_note, ''), 200), '')
  );

  RETURN jsonb_build_object('ok', true, 'balance', v_balance);
END;
$function$;

-- ===== 20260906135909_61891b64-88bc-495c-be05-6766d3cd0e9f.sql =====
CREATE TABLE public.balance_adjustments (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL,
  admin_id UUID,
  kind TEXT NOT NULL CHECK (kind IN ('eur','points')),
  delta NUMERIC NOT NULL DEFAULT 0,
  balance_after NUMERIC NOT NULL DEFAULT 0,
  reason TEXT,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

CREATE INDEX idx_balance_adjustments_user ON public.balance_adjustments (user_id, created_at DESC);

GRANT ALL ON public.balance_adjustments TO service_role;

ALTER TABLE public.balance_adjustments ENABLE ROW LEVEL SECURITY;

CREATE POLICY "balance_adjustments_deny_all" ON public.balance_adjustments AS RESTRICTIVE FOR ALL USING (false) WITH CHECK (false);

-- ===== 20260906154508_26d75f31-ff33-4ba7-9d02-6be002539fef.sql =====
-- ============ LOTERIES ============

CREATE TABLE IF NOT EXISTS public.lottery_giveaways (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  description text,
  image_url text,
  starts_at timestamptz NOT NULL DEFAULT now(),
  ends_at timestamptz NOT NULL,
  ticket_cost_points integer NOT NULL DEFAULT 1,
  is_active boolean NOT NULL DEFAULT true,
  status text NOT NULL DEFAULT 'open',
  drawn_at timestamptz,
  draw_seed text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT ALL ON public.lottery_giveaways TO service_role;
ALTER TABLE public.lottery_giveaways ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "No client access to lottery_giveaways" ON public.lottery_giveaways;
CREATE POLICY "No client access to lottery_giveaways" ON public.lottery_giveaways
  AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

CREATE TABLE IF NOT EXISTS public.lottery_prizes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  giveaway_id uuid NOT NULL REFERENCES public.lottery_giveaways(id) ON DELETE CASCADE,
  product_id uuid NOT NULL,
  variant_id uuid,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_lottery_prizes_giveaway ON public.lottery_prizes(giveaway_id);

GRANT ALL ON public.lottery_prizes TO service_role;
ALTER TABLE public.lottery_prizes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "No client access to lottery_prizes" ON public.lottery_prizes;
CREATE POLICY "No client access to lottery_prizes" ON public.lottery_prizes
  AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

CREATE TABLE IF NOT EXISTS public.lottery_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  giveaway_id uuid NOT NULL REFERENCES public.lottery_giveaways(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  tickets integer NOT NULL,
  points_spent integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_lottery_tickets_giveaway ON public.lottery_tickets(giveaway_id);
CREATE INDEX IF NOT EXISTS idx_lottery_tickets_user ON public.lottery_tickets(user_id);

GRANT ALL ON public.lottery_tickets TO service_role;
ALTER TABLE public.lottery_tickets ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "No client access to lottery_tickets" ON public.lottery_tickets;
CREATE POLICY "No client access to lottery_tickets" ON public.lottery_tickets
  AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

CREATE TABLE IF NOT EXISTS public.lottery_winners (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  giveaway_id uuid NOT NULL REFERENCES public.lottery_giveaways(id) ON DELETE CASCADE,
  prize_id uuid NOT NULL REFERENCES public.lottery_prizes(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  tickets_held integer NOT NULL DEFAULT 0,
  redemption_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_lottery_winners_prize ON public.lottery_winners(prize_id);
CREATE INDEX IF NOT EXISTS idx_lottery_winners_user ON public.lottery_winners(user_id);

GRANT ALL ON public.lottery_winners TO service_role;
ALTER TABLE public.lottery_winners ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "No client access to lottery_winners" ON public.lottery_winners;
CREATE POLICY "No client access to lottery_winners" ON public.lottery_winners
  AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

DROP TRIGGER IF EXISTS trg_lottery_giveaways_updated_at ON public.lottery_giveaways;
CREATE TRIGGER trg_lottery_giveaways_updated_at
BEFORE UPDATE ON public.lottery_giveaways
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS trg_lottery_prizes_updated_at ON public.lottery_prizes;
CREATE TRIGGER trg_lottery_prizes_updated_at
BEFORE UPDATE ON public.lottery_prizes
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Lien entre un lot gagné et le cadeau à récupérer
ALTER TABLE public.gift_redemptions
  ADD COLUMN IF NOT EXISTS lottery_prize_id uuid;
CREATE UNIQUE INDEX IF NOT EXISTS idx_gift_redemptions_lottery_prize
  ON public.gift_redemptions(lottery_prize_id) WHERE lottery_prize_id IS NOT NULL;

-- Achat de tickets atomique
CREATE OR REPLACE FUNCTION public.lottery_buy_tickets(p_user uuid, p_giveaway uuid, p_tickets integer)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_g record;
  v_cost integer;
  v_balance integer;
BEGIN
  IF p_tickets IS NULL OR p_tickets < 1 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_tickets');
  END IF;

  SELECT * INTO v_g FROM public.lottery_giveaways WHERE id = p_giveaway FOR UPDATE;
  IF v_g IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_found');
  END IF;
  IF NOT v_g.is_active OR v_g.status <> 'open' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'closed');
  END IF;
  IF now() < v_g.starts_at THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_started');
  END IF;
  IF now() >= v_g.ends_at THEN
    RETURN jsonb_build_object('ok', false, 'error', 'ended');
  END IF;

  v_cost := GREATEST(v_g.ticket_cost_points, 1) * p_tickets;

  SELECT COALESCE(points_balance, 0) INTO v_balance
    FROM public.app_users WHERE id = p_user FOR UPDATE;
  IF v_balance IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'user_not_found');
  END IF;
  IF v_balance < v_cost THEN
    RETURN jsonb_build_object('ok', false, 'error', 'insufficient_points', 'balance', v_balance, 'cost', v_cost);
  END IF;

  UPDATE public.app_users SET points_balance = v_balance - v_cost WHERE id = p_user;

  INSERT INTO public.lottery_tickets (giveaway_id, user_id, tickets, points_spent)
  VALUES (p_giveaway, p_user, p_tickets, v_cost);

  RETURN jsonb_build_object('ok', true, 'tickets', p_tickets, 'points_spent', v_cost, 'balance', v_balance - v_cost);
END;
$function$;

REVOKE ALL ON FUNCTION public.lottery_buy_tickets(uuid, uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lottery_buy_tickets(uuid, uuid, integer) TO service_role;

-- Verrou du tirage : passe le concours en 'drawing' une seule fois
CREATE OR REPLACE FUNCTION public.lottery_lock_draw(p_giveaway uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_rows integer;
BEGIN
  UPDATE public.lottery_giveaways
     SET status = 'drawing'
   WHERE id = p_giveaway AND status = 'open';
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  RETURN v_rows > 0;
END;
$function$;

REVOKE ALL ON FUNCTION public.lottery_lock_draw(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lottery_lock_draw(uuid) TO service_role;

-- ===== 20260906155402_3cceb4dc-c1c8-4d4e-883c-96322d0a9857.sql =====
-- lovable-cron-fallback-reviewed: 288 runs/day; le tirage doit avoir lieu peu apres l heure de fin d un concours, sans action manuelle
CREATE OR REPLACE FUNCTION public.ensure_app_cron_jobs(
  _site_url text DEFAULT NULL,
  _functions_url text DEFAULT NULL,
  _anon_key text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_site text;
  v_fn text;
  v_key text;
  v_secret text;
  v_job record;
  v_name text;
  v_cmd text;
  v_scheduled jsonb := '[]'::jsonb;
  v_legacy text[] := ARRAY[
    'backup-run-hourly',
    'auto-confirm-invoices-2min',
    'expire-stale-pending-invoices',
    'purge-old-chat-media-daily',
    'discord-announcements-tick',
    'discord-automod-scan-1min',
    'discord-members-tick-1min',
    'discord-stats-tick-10min'
  ];
  v_managed text[] := ARRAY[
    'app-backup-run',
    'app-auto-confirm-invoices',
    'app-lottery-draw',
    'app-expire-stale-invoices',
    'app-purge-chat-media',
    'app-discord-announcements-tick',
    'app-discord-automod-scan',
    'app-discord-members-tick',
    'app-discord-stats-tick'
  ];
  v_jobs jsonb;
  v_item jsonb;
BEGIN
  UPDATE public.app_cron_config
     SET site_base_url = COALESCE(NULLIF(btrim(_site_url), ''), site_base_url),
         functions_base_url = COALESCE(NULLIF(btrim(_functions_url), ''), functions_base_url),
         anon_key = COALESCE(NULLIF(btrim(_anon_key), ''), anon_key)
   WHERE id = 1
  RETURNING site_base_url, functions_base_url, anon_key, cron_secret
       INTO v_site, v_fn, v_key, v_secret;

  IF v_secret IS NULL THEN
    INSERT INTO public.app_cron_config (id, site_base_url, functions_base_url, anon_key)
    VALUES (1, NULLIF(btrim(_site_url), ''), NULLIF(btrim(_functions_url), ''), NULLIF(btrim(_anon_key), ''))
    ON CONFLICT (id) DO NOTHING;
    SELECT site_base_url, functions_base_url, anon_key, cron_secret
      INTO v_site, v_fn, v_key, v_secret
      FROM public.app_cron_config WHERE id = 1;
  END IF;

  v_site := rtrim(COALESCE(v_site, ''), '/');
  v_fn := rtrim(COALESCE(v_fn, ''), '/');

  IF to_regclass('cron.job') IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'pg_cron_unavailable');
  END IF;

  FOR v_job IN
    SELECT jobid, jobname FROM cron.job
     WHERE jobname = ANY(v_legacy) OR jobname = ANY(v_managed)
  LOOP
    PERFORM cron.unschedule(v_job.jobid);
  END LOOP;

  PERFORM cron.schedule(
    'app-expire-stale-invoices',
    '*/5 * * * *',
    $q$SELECT public.expire_stale_pending_invoices();$q$
  );
  v_scheduled := v_scheduled || jsonb_build_array('app-expire-stale-invoices');

  IF v_site <> '' THEN
    v_jobs := jsonb_build_array(
      jsonb_build_array('app-backup-run', '0 * * * *', 'backup'),
      jsonb_build_array('app-auto-confirm-invoices', '*/2 * * * *', 'auto-confirm-invoices'),
      jsonb_build_array('app-lottery-draw', '*/5 * * * *', 'lottery-draw')
    );
    FOR v_item IN SELECT * FROM jsonb_array_elements(v_jobs)
    LOOP
      v_name := v_item->>0;
      v_cmd := format(
        $q$SELECT net.http_post(
          url := %L,
          headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'x-cron-secret', (SELECT cron_secret FROM public.app_cron_config WHERE id = 1)
          ),
          body := '{}'::jsonb
        );$q$,
        v_site || '/api/public/cron/' || (v_item->>2)
      );
      PERFORM cron.schedule(v_name, v_item->>1, v_cmd);
      v_scheduled := v_scheduled || jsonb_build_array(v_name);
    END LOOP;
  END IF;

  IF v_fn <> '' THEN
    v_jobs := jsonb_build_array(
      jsonb_build_array('app-purge-chat-media', '0 4 * * *', 'purge-old-chat-media'),
      jsonb_build_array('app-discord-announcements-tick', '* * * * *', 'discord-announcements-tick'),
      jsonb_build_array('app-discord-automod-scan', '* * * * *', 'discord-automod-scan'),
      jsonb_build_array('app-discord-members-tick', '*/5 * * * *', 'discord-members-tick'),
      jsonb_build_array('app-discord-stats-tick', '*/10 * * * *', 'discord-stats-tick')
    );
    FOR v_item IN SELECT * FROM jsonb_array_elements(v_jobs)
    LOOP
      v_name := v_item->>0;
      v_cmd := format(
        $q$SELECT net.http_post(
          url := %L,
          headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'apikey', %L,
            'x-automation-secret', (SELECT token FROM public.automation_secrets WHERE id = 1)
          ),
          body := '{}'::jsonb
        );$q$,
        v_fn || '/functions/v1/' || (v_item->>2),
        COALESCE(v_key, '')
      );
      PERFORM cron.schedule(v_name, v_item->>1, v_cmd);
      v_scheduled := v_scheduled || jsonb_build_array(v_name);
    END LOOP;
  END IF;

  UPDATE public.app_cron_config SET last_ensured_at = now() WHERE id = 1;

  RETURN jsonb_build_object(
    'ok', true,
    'site_base_url', NULLIF(v_site, ''),
    'functions_base_url', NULLIF(v_fn, ''),
    'scheduled', v_scheduled
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.ensure_app_cron_jobs(text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ensure_app_cron_jobs(text, text, text) TO service_role;

-- ===== 20260912202445_49576cc7-c05f-41f0-90e5-0d9c29634ab1.sql =====
CREATE TABLE public.telegram_point_gifts (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  code text NOT NULL UNIQUE,
  chat_id bigint NOT NULL,
  message_id bigint,
  points integer NOT NULL,
  created_by_tg_id bigint,
  created_by_username text,
  status text NOT NULL DEFAULT 'open',
  claimed_by_user_id uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  claimed_by_username text,
  claimed_at timestamptz,
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '7 days'),
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT ALL ON public.telegram_point_gifts TO service_role;

ALTER TABLE public.telegram_point_gifts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny all telegram_point_gifts" ON public.telegram_point_gifts AS RESTRICTIVE FOR ALL USING (false) WITH CHECK (false);

CREATE INDEX idx_tg_point_gifts_status ON public.telegram_point_gifts (status, expires_at);

CREATE OR REPLACE FUNCTION public.claim_telegram_point_gift(_code text, _user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  g public.telegram_point_gifts%ROWTYPE;
  u public.app_users%ROWTYPE;
  new_balance numeric;
BEGIN
  SELECT * INTO g FROM public.telegram_point_gifts WHERE code = _code FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'result', 'not_found');
  END IF;

  IF g.status = 'claimed' THEN
    RETURN jsonb_build_object('ok', false, 'result', 'already_claimed', 'points', g.points,
      'claimed_by_me', g.claimed_by_user_id = _user_id);
  END IF;

  IF g.expires_at < now() THEN
    UPDATE public.telegram_point_gifts SET status = 'expired' WHERE id = g.id;
    RETURN jsonb_build_object('ok', false, 'result', 'expired', 'points', g.points);
  END IF;

  SELECT * INTO u FROM public.app_users WHERE id = _user_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'result', 'not_found_user');
  END IF;

  new_balance := COALESCE(u.points_balance, 0) + g.points;

  UPDATE public.app_users SET points_balance = new_balance WHERE id = _user_id;

  UPDATE public.telegram_point_gifts
     SET status = 'claimed',
         claimed_by_user_id = _user_id,
         claimed_by_username = u.username,
         claimed_at = now()
   WHERE id = g.id;

  INSERT INTO public.balance_adjustments (user_id, admin_id, kind, delta, balance_after, reason)
  VALUES (_user_id, NULL, 'points', g.points, new_balance, 'Cadeau Telegram /gift_points');

  RETURN jsonb_build_object('ok', true, 'result', 'claimed', 'points', g.points,
    'balance', new_balance, 'username', u.username);
END;
$$;

-- ===== 20260912202510_5e21315f-b38d-49eb-9aef-af2a8bec87df.sql =====
REVOKE EXECUTE ON FUNCTION public.claim_telegram_point_gift(text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_telegram_point_gift(text, uuid) TO service_role;

-- ===== 20260912220435_37692f9c-58f4-43b4-b69d-bcf02839e747.sql =====
ALTER TABLE public.telegram_groups
  ADD COLUMN IF NOT EXISTS allowed_command_users bigint[] NOT NULL DEFAULT '{}'::bigint[],
  ADD COLUMN IF NOT EXISTS allowed_command_users_meta jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS enabled_chat_commands jsonb NOT NULL DEFAULT '{}'::jsonb;

CREATE TABLE IF NOT EXISTS public.telegram_group_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id bigint NOT NULL,
  user_id bigint NOT NULL,
  message_id bigint NOT NULL,
  sent_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (chat_id, message_id)
);

GRANT ALL ON public.telegram_group_messages TO service_role;

ALTER TABLE public.telegram_group_messages ENABLE ROW LEVEL SECURITY;

CREATE POLICY "tg_group_messages_no_public_access"
  ON public.telegram_group_messages
  AS RESTRICTIVE
  FOR ALL
  USING (false)
  WITH CHECK (false);

CREATE INDEX IF NOT EXISTS idx_tg_group_messages_chat_user
  ON public.telegram_group_messages (chat_id, user_id);
CREATE INDEX IF NOT EXISTS idx_tg_group_messages_sent_at
  ON public.telegram_group_messages (sent_at);

-- ===== 20260912220719_e3b36c44-63ac-47fc-809b-6751ddccd1b8.sql =====
CREATE TABLE IF NOT EXISTS public.telegram_saved_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id bigint NOT NULL,
  name text NOT NULL,
  body text NOT NULL DEFAULT '',
  photo_file_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (chat_id, name)
);

GRANT ALL ON public.telegram_saved_messages TO service_role;

ALTER TABLE public.telegram_saved_messages ENABLE ROW LEVEL SECURITY;

CREATE POLICY "tg_saved_messages_no_public_access"
  ON public.telegram_saved_messages
  AS RESTRICTIVE
  FOR ALL
  USING (false)
  WITH CHECK (false);

CREATE TRIGGER trg_telegram_saved_messages_updated_at
BEFORE UPDATE ON public.telegram_saved_messages
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE INDEX IF NOT EXISTS idx_telegram_saved_messages_chat_name
  ON public.telegram_saved_messages (chat_id, name);

-- ===== 20260912224338_6e778783-c2d8-49a1-9fa4-0533aba73391.sql =====
ALTER TABLE public.telegram_groups
  ADD COLUMN IF NOT EXISTS moderation_settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS last_welcome_message_id bigint;

GRANT ALL ON public.telegram_groups TO service_role;

-- ===== 20260912233147_00ef3683-e6f2-4f6c-b751-37f06dd18325.sql =====
ALTER TABLE public.backup_history
  ADD COLUMN IF NOT EXISTS media_uploaded integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS media_pending integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS summary jsonb;

CREATE OR REPLACE FUNCTION public.list_public_tables()
RETURNS TABLE(table_name text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT c.relname::text
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind = 'r'
  ORDER BY 1
$$;

REVOKE ALL ON FUNCTION public.list_public_tables() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_public_tables() TO service_role;

-- ===== 20260912235642_3d4aa380-67cd-4848-b237-36f4c2634b87.sql =====
-- lovable-cron-fallback-reviewed: 288 runs/day; les tirages doivent survenir sous cinq minutes et les autres cadences existantes assurent les confirmations et la modération sans attente manuelle
ALTER TABLE public.backup_history
  ADD COLUMN IF NOT EXISTS phase text,
  ADD COLUMN IF NOT EXISTS progress_percent integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS tables_done integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS tables_total integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS rows_done bigint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS media_done integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS media_total integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE OR REPLACE FUNCTION public.ensure_app_cron_jobs(
  _site_url text DEFAULT NULL,
  _functions_url text DEFAULT NULL,
  _anon_key text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_site text;
  v_fn text;
  v_key text;
  v_secret text;
  v_job record;
  v_name text;
  v_cmd text;
  v_scheduled jsonb := '[]'::jsonb;
  v_legacy text[] := ARRAY[
    'backup-run-hourly','auto-confirm-invoices-2min','expire-stale-pending-invoices',
    'purge-old-chat-media-daily','discord-announcements-tick','discord-automod-scan-1min',
    'discord-members-tick-1min','discord-stats-tick-10min'
  ];
  v_managed text[] := ARRAY[
    'app-backup-run','app-auto-confirm-invoices','app-lottery-draw','app-expire-stale-invoices',
    'app-purge-chat-media','app-discord-announcements-tick','app-discord-automod-scan',
    'app-discord-members-tick','app-discord-stats-tick'
  ];
  v_jobs jsonb;
  v_item jsonb;
BEGIN
  UPDATE public.app_cron_config
     SET site_base_url = COALESCE(NULLIF(btrim(_site_url), ''), site_base_url),
         functions_base_url = COALESCE(NULLIF(btrim(_functions_url), ''), functions_base_url),
         anon_key = COALESCE(NULLIF(btrim(_anon_key), ''), anon_key)
   WHERE id = 1
  RETURNING site_base_url, functions_base_url, anon_key, cron_secret
       INTO v_site, v_fn, v_key, v_secret;

  IF v_secret IS NULL THEN
    INSERT INTO public.app_cron_config (id, site_base_url, functions_base_url, anon_key)
    VALUES (1, NULLIF(btrim(_site_url), ''), NULLIF(btrim(_functions_url), ''), NULLIF(btrim(_anon_key), ''))
    ON CONFLICT (id) DO NOTHING;
    SELECT site_base_url, functions_base_url, anon_key, cron_secret
      INTO v_site, v_fn, v_key, v_secret
      FROM public.app_cron_config WHERE id = 1;
  END IF;

  v_site := rtrim(COALESCE(v_site, ''), '/');
  v_fn := rtrim(COALESCE(v_fn, ''), '/');
  IF to_regclass('cron.job') IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'pg_cron_unavailable');
  END IF;

  FOR v_job IN SELECT jobid FROM cron.job WHERE jobname = ANY(v_legacy) OR jobname = ANY(v_managed)
  LOOP
    PERFORM cron.unschedule(v_job.jobid);
  END LOOP;

  PERFORM cron.schedule('app-expire-stale-invoices','*/5 * * * *',$q$SELECT public.expire_stale_pending_invoices();$q$);
  v_scheduled := v_scheduled || jsonb_build_array('app-expire-stale-invoices');

  IF v_site <> '' THEN
    v_jobs := jsonb_build_array(
      jsonb_build_array('app-backup-run','0 * * * *','backup'),
      jsonb_build_array('app-auto-confirm-invoices','*/2 * * * *','auto-confirm-invoices'),
      jsonb_build_array('app-lottery-draw','*/5 * * * *','lottery-draw')
    );
    FOR v_item IN SELECT * FROM jsonb_array_elements(v_jobs)
    LOOP
      v_name := v_item->>0;
      v_cmd := format(
        $q$SELECT net.http_post(url := %L, headers := jsonb_build_object('Content-Type','application/json','x-cron-secret',(SELECT cron_secret FROM public.app_cron_config WHERE id = 1)), body := '{}'::jsonb, timeout_milliseconds := 50000);$q$,
        v_site || '/api/public/cron/' || (v_item->>2)
      );
      PERFORM cron.schedule(v_name, v_item->>1, v_cmd);
      v_scheduled := v_scheduled || jsonb_build_array(v_name);
    END LOOP;
  END IF;

  IF v_fn <> '' THEN
    v_jobs := jsonb_build_array(
      jsonb_build_array('app-purge-chat-media','0 4 * * *','purge-old-chat-media'),
      jsonb_build_array('app-discord-announcements-tick','* * * * *','discord-announcements-tick'),
      jsonb_build_array('app-discord-automod-scan','* * * * *','discord-automod-scan'),
      jsonb_build_array('app-discord-members-tick','*/5 * * * *','discord-members-tick'),
      jsonb_build_array('app-discord-stats-tick','*/10 * * * *','discord-stats-tick')
    );
    FOR v_item IN SELECT * FROM jsonb_array_elements(v_jobs)
    LOOP
      v_name := v_item->>0;
      v_cmd := format(
        $q$SELECT net.http_post(url := %L, headers := jsonb_build_object('Content-Type','application/json','apikey',%L,'x-automation-secret',(SELECT token FROM public.automation_secrets WHERE id = 1)), body := '{}'::jsonb, timeout_milliseconds := 50000);$q$,
        v_fn || '/functions/v1/' || (v_item->>2), COALESCE(v_key, '')
      );
      PERFORM cron.schedule(v_name, v_item->>1, v_cmd);
      v_scheduled := v_scheduled || jsonb_build_array(v_name);
    END LOOP;
  END IF;

  UPDATE public.app_cron_config SET last_ensured_at = now() WHERE id = 1;
  RETURN jsonb_build_object('ok', true,'site_base_url',NULLIF(v_site,''),'functions_base_url',NULLIF(v_fn,''),'scheduled',v_scheduled);
END;
$function$;

REVOKE ALL ON FUNCTION public.ensure_app_cron_jobs(text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ensure_app_cron_jobs(text, text, text) TO service_role;

-- ===== 20260912235723_821125db-1b0e-40d5-ae91-711dbb01e098.sql =====
SELECT 1;

-- ===== 20260913002511_55736e90-478b-49a8-9cbc-e2e550b8cb07.sql =====
CREATE TABLE public.site_subdomains (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  label text NOT NULL DEFAULT '',
  mode text NOT NULL DEFAULT 'home',
  target_page_slug text,
  target_menu_id uuid,
  theme_key text,
  nav_menu_id uuid,
  redirect_url text,
  is_active boolean NOT NULL DEFAULT true,
  visits integer NOT NULL DEFAULT 0,
  last_seen_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT site_subdomains_slug_format CHECK (slug ~ '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$'),
  CONSTRAINT site_subdomains_mode_valid CHECK (mode IN ('home','page','menu','redirect'))
);

GRANT ALL ON public.site_subdomains TO service_role;

ALTER TABLE public.site_subdomains ENABLE ROW LEVEL SECURITY;

CREATE POLICY "site_subdomains_deny_all" ON public.site_subdomains
  AS RESTRICTIVE FOR ALL TO anon, authenticated
  USING (false) WITH CHECK (false);

CREATE TRIGGER site_subdomains_set_updated_at
  BEFORE UPDATE ON public.site_subdomains
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ===== 20260913101625_bd8b9829-d4b8-4f00-a106-6716129e5561.sql =====
ALTER TABLE public.site_subdomains DROP CONSTRAINT site_subdomains_mode_valid;
ALTER TABLE public.site_subdomains ADD CONSTRAINT site_subdomains_mode_valid CHECK (mode = ANY (ARRAY['home'::text, 'page'::text, 'route'::text, 'menu'::text, 'redirect'::text]));

-- ===== 20260915231119_1a24e16b-1781-4fc8-adc0-f4f4cdf5df25.sql =====
ALTER TABLE public.backup_settings
  ADD COLUMN IF NOT EXISTS media_buckets text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS last_media_run_at timestamptz;

ALTER TABLE public.backup_history
  ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'db';

CREATE TABLE IF NOT EXISTS public.backup_media_index (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bucket text NOT NULL,
  path text NOT NULL,
  size bigint NOT NULL DEFAULT 0,
  drive_file_id text,
  uploaded_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (bucket, path)
);

GRANT ALL ON public.backup_media_index TO service_role;
ALTER TABLE public.backup_media_index ENABLE ROW LEVEL SECURITY;
CREATE POLICY "backup_media_index_no_client_access"
  ON public.backup_media_index AS RESTRICTIVE FOR ALL
  TO anon, authenticated USING (false) WITH CHECK (false);

CREATE INDEX IF NOT EXISTS backup_media_index_bucket_idx ON public.backup_media_index (bucket);
