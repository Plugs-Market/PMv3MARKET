
CREATE TABLE public.telegram_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id bigint NOT NULL UNIQUE,
  chat_type text NOT NULL DEFAULT 'group',
  title text,
  username text,
  member_count integer,
  bot_status text NOT NULL DEFAULT 'member',
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  left_at timestamptz
);

ALTER TABLE public.telegram_groups ENABLE ROW LEVEL SECURITY;

CREATE POLICY "No public access to telegram_groups"
  ON public.telegram_groups
  FOR ALL
  TO anon, authenticated
  USING (false);
