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