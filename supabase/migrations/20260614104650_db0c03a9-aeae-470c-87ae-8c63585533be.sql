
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
