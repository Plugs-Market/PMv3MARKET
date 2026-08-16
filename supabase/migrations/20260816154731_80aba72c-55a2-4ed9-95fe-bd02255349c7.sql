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