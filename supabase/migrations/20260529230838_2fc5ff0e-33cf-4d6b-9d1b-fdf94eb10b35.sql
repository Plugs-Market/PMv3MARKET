
ALTER TABLE public.backup_settings ADD COLUMN IF NOT EXISTS cron_secret text NOT NULL DEFAULT encode(gen_random_bytes(32), 'hex');
