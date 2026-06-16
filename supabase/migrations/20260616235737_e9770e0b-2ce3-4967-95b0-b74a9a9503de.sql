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