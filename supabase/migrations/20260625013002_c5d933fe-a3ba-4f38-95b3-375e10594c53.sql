
ALTER TABLE public.user_session_history
  ADD COLUMN IF NOT EXISTS visitor_uid text,
  ADD COLUMN IF NOT EXISTS fp_canvas_hash text,
  ADD COLUMN IF NOT EXISTS fp_webgl_hash text,
  ADD COLUMN IF NOT EXISTS fp_audio_hash text,
  ADD COLUMN IF NOT EXISTS fp_combined_hash text;

CREATE INDEX IF NOT EXISTS user_session_history_visitor_uid_idx
  ON public.user_session_history (visitor_uid);

CREATE INDEX IF NOT EXISTS user_session_history_fp_combined_idx
  ON public.user_session_history (fp_combined_hash);
