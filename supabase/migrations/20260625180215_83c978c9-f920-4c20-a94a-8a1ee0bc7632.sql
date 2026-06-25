CREATE EXTENSION IF NOT EXISTS pgcrypto;

ALTER TABLE public.user_session_history
  ADD COLUMN IF NOT EXISTS device_hash text;

UPDATE public.user_session_history
SET device_hash = encode(
  digest(coalesce(fp_combined_hash, '') || ':' || coalesce(ua_hash, ''), 'sha256'),
  'hex'
)
WHERE device_hash IS NULL
  AND fp_combined_hash IS NOT NULL
  AND ua_hash IS NOT NULL;

CREATE INDEX IF NOT EXISTS user_session_history_device_hash_idx
  ON public.user_session_history (device_hash);