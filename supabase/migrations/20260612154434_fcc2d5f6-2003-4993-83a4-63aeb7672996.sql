
ALTER TABLE public.discord_config ADD COLUMN IF NOT EXISTS public_key text;

CREATE TABLE IF NOT EXISTS public.discord_button_actions (
  custom_id text PRIMARY KEY,
  announcement_id uuid,
  guild_id text,
  action_type text NOT NULL CHECK (action_type IN ('none','ephemeral_link','public_message','toggle_role')),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT ALL ON public.discord_button_actions TO service_role;

ALTER TABLE public.discord_button_actions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_discord_button_actions"
ON public.discord_button_actions
AS RESTRICTIVE
FOR ALL
TO public
USING (false)
WITH CHECK (false);

CREATE TRIGGER trg_discord_button_actions_updated
BEFORE UPDATE ON public.discord_button_actions
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
