ALTER TABLE public.telegram_broadcast_jobs ADD COLUMN IF NOT EXISTS targets jsonb;
ALTER TABLE public.telegram_broadcast_jobs ADD COLUMN IF NOT EXISTS blocked integer NOT NULL DEFAULT 0;