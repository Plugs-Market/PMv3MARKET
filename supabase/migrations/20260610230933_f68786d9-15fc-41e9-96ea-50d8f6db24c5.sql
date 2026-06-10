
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
