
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
