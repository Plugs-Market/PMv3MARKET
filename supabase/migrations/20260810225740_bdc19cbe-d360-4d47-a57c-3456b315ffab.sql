ALTER TABLE public.app_users
  ADD COLUMN IF NOT EXISTS referred_by_user_id uuid,
  ADD COLUMN IF NOT EXISTS referred_by_chat_id bigint;

UPDATE public.app_users u
SET referred_by_user_id = COALESCE(u.referred_by_user_id, ti.referred_by_user_id),
    referred_by_chat_id = COALESCE(u.referred_by_chat_id, ti.referred_by_chat_id)
FROM public.telegram_interactions ti
WHERE u.telegram_id = ti.chat_id
  AND (ti.referred_by_user_id IS NOT NULL OR ti.referred_by_chat_id IS NOT NULL);

CREATE INDEX IF NOT EXISTS idx_app_users_referred_by_user_id ON public.app_users (referred_by_user_id);
CREATE INDEX IF NOT EXISTS idx_app_users_referred_by_chat_id ON public.app_users (referred_by_chat_id);