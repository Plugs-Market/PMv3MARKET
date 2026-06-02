CREATE TABLE public.user_session_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_key text NOT NULL,
  user_id uuid NULL,
  telegram_chat_id bigint NULL,
  ip_hash text NOT NULL,
  ua_hash text NOT NULL DEFAULT '',
  ip_encrypted text NOT NULL,
  user_agent_encrypted text NULL,
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  seen_count integer NOT NULL DEFAULT 1
);

CREATE UNIQUE INDEX user_session_history_subject_ip_ua_uniq
  ON public.user_session_history (subject_key, ip_hash, ua_hash);

CREATE INDEX user_session_history_user_id_idx
  ON public.user_session_history (user_id, last_seen_at DESC);

CREATE INDEX user_session_history_chat_id_idx
  ON public.user_session_history (telegram_chat_id, last_seen_at DESC);

GRANT ALL ON public.user_session_history TO service_role;

ALTER TABLE public.user_session_history ENABLE ROW LEVEL SECURITY;

CREATE POLICY deny_all_user_session_history
  ON public.user_session_history
  AS RESTRICTIVE
  FOR ALL
  TO anon, authenticated
  USING (false)
  WITH CHECK (false);