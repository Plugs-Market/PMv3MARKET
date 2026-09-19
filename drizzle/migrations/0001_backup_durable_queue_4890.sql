-- lovable-cron-fallback-reviewed: planification a la minute creee uniquement pendant qu'un job de sauvegarde est queued/running, puis retiree des la fin (reprise rapide apres fermeture du navigateur, impossible sans tick)
-- ============================================================
-- Kit 4.89.0 : sauvegardes durables, exclusives et annulables
-- Migration entierement idempotente : rejouable sans erreur.
-- ============================================================

-- 1) Tables (creees seulement si absentes) -------------------
CREATE TABLE IF NOT EXISTS public.backup_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid()
);

CREATE TABLE IF NOT EXISTS public.backup_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid()
);

CREATE TABLE IF NOT EXISTS public.backup_media_index (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bucket text NOT NULL,
  path text NOT NULL,
  size bigint NOT NULL DEFAULT 0,
  drive_file_id text,
  uploaded_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.backup_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid()
);

-- 2) Colonnes ------------------------------------------------
ALTER TABLE public.backup_settings ADD COLUMN IF NOT EXISTS enabled boolean NOT NULL DEFAULT false;
ALTER TABLE public.backup_settings ADD COLUMN IF NOT EXISTS frequency_hours integer NOT NULL DEFAULT 24;
ALTER TABLE public.backup_settings ADD COLUMN IF NOT EXISTS retention_count integer NOT NULL DEFAULT 7;
ALTER TABLE public.backup_settings ADD COLUMN IF NOT EXISTS drive_folder_name text NOT NULL DEFAULT 'Backups PMv2';
ALTER TABLE public.backup_settings ADD COLUMN IF NOT EXISTS drive_folder_id text;
ALTER TABLE public.backup_settings ADD COLUMN IF NOT EXISTS media_buckets text[] NOT NULL DEFAULT '{}';
ALTER TABLE public.backup_settings ADD COLUMN IF NOT EXISTS last_run_at timestamptz;
ALTER TABLE public.backup_settings ADD COLUMN IF NOT EXISTS last_media_run_at timestamptz;
ALTER TABLE public.backup_settings ADD COLUMN IF NOT EXISTS last_status text;
ALTER TABLE public.backup_settings ADD COLUMN IF NOT EXISTS last_error text;
ALTER TABLE public.backup_settings ADD COLUMN IF NOT EXISTS cron_secret text;
ALTER TABLE public.backup_settings ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE public.backup_settings ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.backup_history ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'db';
ALTER TABLE public.backup_history ADD COLUMN IF NOT EXISTS trigger text NOT NULL DEFAULT 'manual';
ALTER TABLE public.backup_history ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'queued';
ALTER TABLE public.backup_history ADD COLUMN IF NOT EXISTS phase text;
ALTER TABLE public.backup_history ADD COLUMN IF NOT EXISTS progress_percent integer NOT NULL DEFAULT 0;
ALTER TABLE public.backup_history ADD COLUMN IF NOT EXISTS file_name text;
ALTER TABLE public.backup_history ADD COLUMN IF NOT EXISTS drive_file_id text;
ALTER TABLE public.backup_history ADD COLUMN IF NOT EXISTS drive_view_link text;
ALTER TABLE public.backup_history ADD COLUMN IF NOT EXISTS size_bytes bigint NOT NULL DEFAULT 0;
ALTER TABLE public.backup_history ADD COLUMN IF NOT EXISTS tables_count integer;
ALTER TABLE public.backup_history ADD COLUMN IF NOT EXISTS rows_count bigint;
ALTER TABLE public.backup_history ADD COLUMN IF NOT EXISTS tables_done integer NOT NULL DEFAULT 0;
ALTER TABLE public.backup_history ADD COLUMN IF NOT EXISTS tables_total integer NOT NULL DEFAULT 0;
ALTER TABLE public.backup_history ADD COLUMN IF NOT EXISTS rows_done bigint NOT NULL DEFAULT 0;
ALTER TABLE public.backup_history ADD COLUMN IF NOT EXISTS media_done integer NOT NULL DEFAULT 0;
ALTER TABLE public.backup_history ADD COLUMN IF NOT EXISTS media_total integer NOT NULL DEFAULT 0;
ALTER TABLE public.backup_history ADD COLUMN IF NOT EXISTS media_uploaded integer NOT NULL DEFAULT 0;
ALTER TABLE public.backup_history ADD COLUMN IF NOT EXISTS media_pending integer NOT NULL DEFAULT 0;
ALTER TABLE public.backup_history ADD COLUMN IF NOT EXISTS cursor jsonb;
ALTER TABLE public.backup_history ADD COLUMN IF NOT EXISTS summary jsonb;
ALTER TABLE public.backup_history ADD COLUMN IF NOT EXISTS error text;
ALTER TABLE public.backup_history ADD COLUMN IF NOT EXISTS started_by uuid;
ALTER TABLE public.backup_history ADD COLUMN IF NOT EXISTS cancel_requested boolean NOT NULL DEFAULT false;
ALTER TABLE public.backup_history ADD COLUMN IF NOT EXISTS started_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE public.backup_history ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE public.backup_history ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE public.backup_history ADD COLUMN IF NOT EXISTS finished_at timestamptz;

ALTER TABLE public.backup_media_index ADD COLUMN IF NOT EXISTS bucket text;
ALTER TABLE public.backup_media_index ADD COLUMN IF NOT EXISTS path text;
ALTER TABLE public.backup_media_index ADD COLUMN IF NOT EXISTS size bigint NOT NULL DEFAULT 0;
ALTER TABLE public.backup_media_index ADD COLUMN IF NOT EXISTS drive_file_id text;
ALTER TABLE public.backup_media_index ADD COLUMN IF NOT EXISTS uploaded_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.backup_jobs ADD COLUMN IF NOT EXISTS history_id uuid;
ALTER TABLE public.backup_jobs ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'db';
ALTER TABLE public.backup_jobs ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'queued';
ALTER TABLE public.backup_jobs ADD COLUMN IF NOT EXISTS lease_token uuid;
ALTER TABLE public.backup_jobs ADD COLUMN IF NOT EXISTS lease_expires_at timestamptz;
ALTER TABLE public.backup_jobs ADD COLUMN IF NOT EXISTS attempts integer NOT NULL DEFAULT 0;
ALTER TABLE public.backup_jobs ADD COLUMN IF NOT EXISTS next_run_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE public.backup_jobs ADD COLUMN IF NOT EXISTS cancel_requested boolean NOT NULL DEFAULT false;
ALTER TABLE public.backup_jobs ADD COLUMN IF NOT EXISTS last_error text;
ALTER TABLE public.backup_jobs ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE public.backup_jobs ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

-- 3) Contraintes / index (uniquement si absents) --------------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'backup_jobs_history_id_key'
  ) THEN
    BEGIN
      ALTER TABLE public.backup_jobs
        ADD CONSTRAINT backup_jobs_history_id_key UNIQUE (history_id);
    EXCEPTION WHEN others THEN NULL;
    END;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'backup_jobs_history_id_fkey') THEN
    BEGIN
      ALTER TABLE public.backup_jobs
        ADD CONSTRAINT backup_jobs_history_id_fkey
        FOREIGN KEY (history_id) REFERENCES public.backup_history(id) ON DELETE CASCADE;
    EXCEPTION WHEN others THEN NULL;
    END;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'backup_media_index_bucket_path_key') THEN
    BEGIN
      ALTER TABLE public.backup_media_index
        ADD CONSTRAINT backup_media_index_bucket_path_key UNIQUE (bucket, path);
    EXCEPTION WHEN others THEN NULL;
    END;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'backup_history_kind_check') THEN
    BEGIN
      ALTER TABLE public.backup_history
        ADD CONSTRAINT backup_history_kind_check CHECK (kind IN ('db','media'));
    EXCEPTION WHEN others THEN NULL;
    END;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'backup_jobs_kind_check') THEN
    BEGIN
      ALTER TABLE public.backup_jobs
        ADD CONSTRAINT backup_jobs_kind_check CHECK (kind IN ('db','media'));
    EXCEPTION WHEN others THEN NULL;
    END;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'backup_jobs_status_check') THEN
    BEGIN
      ALTER TABLE public.backup_jobs
        ADD CONSTRAINT backup_jobs_status_check
        CHECK (status IN ('queued','running','done','error','cancelled'));
    EXCEPTION WHEN others THEN NULL;
    END;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS backup_history_kind_status_updated_idx
  ON public.backup_history (kind, status, updated_at DESC);
CREATE INDEX IF NOT EXISTS backup_jobs_status_next_run_idx
  ON public.backup_jobs (status, next_run_at);

-- 4) Droits + RLS (tables pilotees uniquement cote serveur) ----
GRANT ALL ON public.backup_settings TO service_role;
GRANT ALL ON public.backup_history TO service_role;
GRANT ALL ON public.backup_media_index TO service_role;
GRANT ALL ON public.backup_jobs TO service_role;

ALTER TABLE public.backup_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.backup_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.backup_media_index ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.backup_jobs ENABLE ROW LEVEL SECURITY;

-- 5) Ligne unique de reglages ---------------------------------
INSERT INTO public.backup_settings (enabled, frequency_hours, retention_count, drive_folder_name)
SELECT false, 24, 7, 'Backups PMv2'
WHERE NOT EXISTS (SELECT 1 FROM public.backup_settings);

-- 6) Auto-diagnostic du schema (lecture seule) -----------------
CREATE OR REPLACE FUNCTION public.backup_schema_report()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_missing text[] := ARRAY[]::text[];
  v_expected jsonb := jsonb_build_object(
    'backup_settings', jsonb_build_array('id','enabled','frequency_hours','retention_count',
      'drive_folder_name','drive_folder_id','media_buckets','last_run_at','last_media_run_at',
      'created_at','updated_at'),
    'backup_history', jsonb_build_array('id','kind','trigger','status','phase','file_name',
      'drive_file_id','size_bytes','tables_count','rows_count','tables_done','tables_total',
      'rows_done','media_done','media_total','media_uploaded','media_pending','cursor','summary',
      'error','started_by','cancel_requested','created_at','updated_at','finished_at'),
    'backup_media_index', jsonb_build_array('id','bucket','path','size','drive_file_id','uploaded_at'),
    'backup_jobs', jsonb_build_array('id','history_id','kind','status','lease_token',
      'lease_expires_at','attempts','next_run_at','cancel_requested','last_error','created_at','updated_at')
  );
  v_table text;
  v_col text;
BEGIN
  FOR v_table IN SELECT jsonb_object_keys(v_expected)
  LOOP
    IF to_regclass('public.' || v_table) IS NULL THEN
      v_missing := v_missing || v_table;
    ELSE
      FOR v_col IN SELECT jsonb_array_elements_text(v_expected -> v_table)
      LOOP
        IF NOT EXISTS (
          SELECT 1 FROM information_schema.columns
           WHERE table_schema = 'public' AND table_name = v_table AND column_name = v_col
        ) THEN
          v_missing := v_missing || (v_table || '.' || v_col);
        END IF;
      END LOOP;
    END IF;
  END LOOP;

  RETURN jsonb_build_object('ok', cardinality(v_missing) = 0, 'missing', to_jsonb(v_missing));
END;
$$;

-- 7) Verrou global + file durable ------------------------------
CREATE OR REPLACE FUNCTION public.backup_start_job(_kind text, _started_by uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_active record;
  v_hist uuid;
  v_job uuid;
BEGIN
  IF _kind NOT IN ('db','media') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'invalid_kind');
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('backup_queue_lock'));

  SELECT j.id, j.history_id, j.kind, j.status
    INTO v_active
    FROM public.backup_jobs j
   WHERE j.status IN ('queued','running')
     AND COALESCE(j.lease_expires_at, j.updated_at) > now() - interval '3 minutes'
   ORDER BY j.created_at
   LIMIT 1;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'ok', false, 'code', 'backup_already_running',
      'history_id', v_active.history_id, 'kind', v_active.kind, 'status', v_active.status
    );
  END IF;

  UPDATE public.backup_jobs
     SET status = 'error',
         last_error = 'Execution interrompue (bail expire)',
         updated_at = now()
   WHERE status IN ('queued','running');

  UPDATE public.backup_history
     SET status = 'error',
         phase = 'Interrompue',
         error = COALESCE(error, 'Execution interrompue avant sa finalisation'),
         finished_at = COALESCE(finished_at, now()),
         updated_at = now()
   WHERE status IN ('queued','running');

  INSERT INTO public.backup_history (kind, trigger, status, phase, started_by, progress_percent, updated_at)
  VALUES (_kind, 'manual', 'queued',
          CASE WHEN _kind = 'media' THEN 'En attente (photos et videos)' ELSE 'En attente' END,
          _started_by, 0, now())
  RETURNING id INTO v_hist;

  INSERT INTO public.backup_jobs (history_id, kind, status, next_run_at, updated_at)
  VALUES (v_hist, _kind, 'queued', now(), now())
  RETURNING id INTO v_job;

  RETURN jsonb_build_object('ok', true, 'history_id', v_hist, 'job_id', v_job, 'status', 'queued', 'kind', _kind);
END;
$$;

CREATE OR REPLACE FUNCTION public.backup_claim_job(_lease_seconds integer DEFAULT 120, _history_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_job record;
  v_token uuid := gen_random_uuid();
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('backup_queue_lock'));

  SELECT * INTO v_job
    FROM public.backup_jobs
   WHERE status IN ('queued','running')
     AND (_history_id IS NULL OR history_id = _history_id)
     AND next_run_at <= now()
     AND (lease_expires_at IS NULL OR lease_expires_at <= now())
   ORDER BY created_at
   LIMIT 1
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'no_job');
  END IF;

  UPDATE public.backup_jobs
     SET status = 'running',
         lease_token = v_token,
         lease_expires_at = now() + make_interval(secs => GREATEST(30, _lease_seconds)),
         attempts = attempts + 1,
         updated_at = now()
   WHERE id = v_job.id;

  UPDATE public.backup_history
     SET status = CASE WHEN status = 'queued' THEN 'running' ELSE status END,
         updated_at = now()
   WHERE id = v_job.history_id;

  RETURN jsonb_build_object(
    'ok', true, 'job_id', v_job.id, 'history_id', v_job.history_id, 'kind', v_job.kind,
    'lease_token', v_token, 'attempts', v_job.attempts + 1,
    'cancel_requested', v_job.cancel_requested
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.backup_renew_lease(_job_id uuid, _lease_token uuid, _lease_seconds integer DEFAULT 120)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_cancel boolean;
BEGIN
  UPDATE public.backup_jobs
     SET lease_expires_at = now() + make_interval(secs => GREATEST(30, _lease_seconds)),
         updated_at = now()
   WHERE id = _job_id AND lease_token = _lease_token AND status = 'running'
  RETURNING cancel_requested INTO v_cancel;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'backup_lock_expired');
  END IF;
  RETURN jsonb_build_object('ok', true, 'cancel_requested', v_cancel);
END;
$$;

CREATE OR REPLACE FUNCTION public.backup_defer_job(_job_id uuid, _lease_token uuid, _delay_seconds integer DEFAULT 0)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  UPDATE public.backup_jobs
     SET status = 'queued',
         lease_token = NULL,
         lease_expires_at = NULL,
         next_run_at = now() + make_interval(secs => GREATEST(0, _delay_seconds)),
         updated_at = now()
   WHERE id = _job_id AND lease_token = _lease_token;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'backup_lock_expired');
  END IF;
  RETURN jsonb_build_object('ok', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.backup_finish_job(_job_id uuid, _lease_token uuid, _status text, _error text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF _status NOT IN ('done','error','cancelled') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'invalid_status');
  END IF;

  UPDATE public.backup_jobs
     SET status = _status,
         lease_token = NULL,
         lease_expires_at = NULL,
         last_error = _error,
         updated_at = now()
   WHERE id = _job_id AND (_lease_token IS NULL OR lease_token = _lease_token);

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'backup_lock_expired');
  END IF;
  RETURN jsonb_build_object('ok', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.backup_request_cancel(_history_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_job record;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('backup_queue_lock'));

  SELECT * INTO v_job FROM public.backup_jobs
   WHERE history_id = _history_id AND status IN ('queued','running')
   LIMIT 1 FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'backup_not_active');
  END IF;

  UPDATE public.backup_jobs SET cancel_requested = true, updated_at = now() WHERE id = v_job.id;
  UPDATE public.backup_history SET cancel_requested = true, updated_at = now() WHERE id = _history_id;

  IF v_job.status = 'queued' OR v_job.lease_expires_at IS NULL OR v_job.lease_expires_at <= now() THEN
    UPDATE public.backup_jobs
       SET status = 'cancelled', lease_token = NULL, lease_expires_at = NULL, updated_at = now()
     WHERE id = v_job.id;
    UPDATE public.backup_history
       SET status = 'cancelled', phase = 'Annulee', finished_at = now(), updated_at = now()
     WHERE id = _history_id;
    RETURN jsonb_build_object('ok', true, 'history_id', _history_id, 'status', 'cancelled');
  END IF;

  RETURN jsonb_build_object('ok', true, 'history_id', _history_id, 'status', 'cancelling');
END;
$$;

-- 8) Planification temporaire a la minute ----------------------
CREATE OR REPLACE FUNCTION public.backup_queue_schedule()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_site text;
  v_cmd text;
BEGIN
  IF to_regclass('cron.job') IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'pg_cron_unavailable');
  END IF;

  SELECT rtrim(COALESCE(site_base_url, ''), '/') INTO v_site FROM public.app_cron_config WHERE id = 1;
  IF COALESCE(v_site, '') = '' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'site_url_unknown');
  END IF;

  v_cmd := format(
    $q$SELECT net.http_post(url := %L, headers := jsonb_build_object('Content-Type','application/json','x-cron-secret',(SELECT cron_secret FROM public.app_cron_config WHERE id = 1)), body := '{}'::jsonb, timeout_milliseconds := 50000);$q$,
    v_site || '/api/public/cron/backup-queue'
  );

  PERFORM cron.schedule('app-backup-queue', '* * * * *', v_cmd);
  RETURN jsonb_build_object('ok', true, 'scheduled', 'app-backup-queue');
END;
$$;

CREATE OR REPLACE FUNCTION public.backup_queue_unschedule()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_job record;
  v_removed boolean := false;
BEGIN
  IF to_regclass('cron.job') IS NULL THEN
    RETURN jsonb_build_object('ok', true, 'removed', false);
  END IF;
  IF EXISTS (SELECT 1 FROM public.backup_jobs WHERE status IN ('queued','running')) THEN
    RETURN jsonb_build_object('ok', true, 'removed', false, 'reason', 'jobs_pending');
  END IF;
  FOR v_job IN SELECT jobid FROM cron.job WHERE jobname = 'app-backup-queue'
  LOOP
    PERFORM cron.unschedule(v_job.jobid);
    v_removed := true;
  END LOOP;
  RETURN jsonb_build_object('ok', true, 'removed', v_removed);
END;
$$;

NOTIFY pgrst, 'reload schema';