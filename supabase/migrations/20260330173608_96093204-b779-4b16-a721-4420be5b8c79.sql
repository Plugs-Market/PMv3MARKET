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