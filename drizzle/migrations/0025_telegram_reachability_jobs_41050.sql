CREATE TABLE IF NOT EXISTS public.telegram_reachability_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bot text NOT NULL DEFAULT 'main',
  total integer NOT NULL DEFAULT 0,
  tested integer NOT NULL DEFAULT 0,
  reachable integer NOT NULL DEFAULT 0,
  unreachable integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'running',
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.telegram_reachability_jobs TO service_role;
ALTER TABLE public.telegram_reachability_jobs ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS telegram_reachability_jobs_bot_status_idx ON public.telegram_reachability_jobs (bot, status, created_at);
