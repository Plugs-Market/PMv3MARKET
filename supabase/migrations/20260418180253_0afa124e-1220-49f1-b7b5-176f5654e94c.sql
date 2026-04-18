-- Add subscription gate columns to telegram_welcome
ALTER TABLE public.telegram_welcome
  ADD COLUMN IF NOT EXISTS subscription_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS subscription_chat_id bigint,
  ADD COLUMN IF NOT EXISTS subscription_chat_title text,
  ADD COLUMN IF NOT EXISTS subscription_invite_text text NOT NULL DEFAULT 'Pour continuer, merci de rejoindre notre canal officiel puis de cliquer sur "Vérifier l''abonnement".',
  ADD COLUMN IF NOT EXISTS subscription_join_button text NOT NULL DEFAULT '📢 Rejoindre',
  ADD COLUMN IF NOT EXISTS subscription_verify_button text NOT NULL DEFAULT '✅ Vérifier l''abonnement',
  ADD COLUMN IF NOT EXISTS subscription_failed_message text NOT NULL DEFAULT '❌ Vous n''avez pas encore rejoint le canal. Merci de cliquer sur "Rejoindre" puis de réessayer.';

-- Track validated users (so we don't ask again as long as they're still members)
CREATE TABLE IF NOT EXISTS public.telegram_subscription_validations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id bigint NOT NULL,
  target_chat_id bigint NOT NULL,
  validated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(chat_id, target_chat_id)
);

CREATE INDEX IF NOT EXISTS idx_telegram_sub_val_chat ON public.telegram_subscription_validations(chat_id);

ALTER TABLE public.telegram_subscription_validations ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_telegram_subscription_validations"
  ON public.telegram_subscription_validations
  AS RESTRICTIVE FOR ALL TO anon, authenticated
  USING (false) WITH CHECK (false);