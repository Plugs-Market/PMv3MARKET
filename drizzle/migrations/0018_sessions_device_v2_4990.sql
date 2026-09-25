-- Kit 4.99.0 : fiche appareil alignée sur PMv2 TOOLS (additif, idempotent).
ALTER TABLE public.user_session_history ADD COLUMN IF NOT EXISTS source text;
ALTER TABLE public.user_session_history ADD COLUMN IF NOT EXISTS device_encrypted text;
ALTER TABLE public.user_session_history ADD COLUMN IF NOT EXISTS hardware_hash text;
ALTER TABLE public.user_session_history ADD COLUMN IF NOT EXISTS shared_hw_index text;
ALTER TABLE public.user_session_history ADD COLUMN IF NOT EXISTS shared_model_index text;
ALTER TABLE public.user_session_history ADD COLUMN IF NOT EXISTS shared_ip_index text;
CREATE INDEX IF NOT EXISTS idx_ush_hardware_hash ON public.user_session_history (hardware_hash);
CREATE INDEX IF NOT EXISTS idx_ush_shared_hw_index ON public.user_session_history (shared_hw_index);

CREATE TABLE IF NOT EXISTS public.user_session_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL,
  source text NOT NULL DEFAULT 'site',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_use_session_source ON public.user_session_events (session_id, source, created_at DESC);
REVOKE ALL ON public.user_session_events FROM anon, authenticated;
GRANT ALL ON public.user_session_events TO service_role;
ALTER TABLE public.user_session_events ENABLE ROW LEVEL SECURITY;
