ALTER TABLE public.telegram_welcome 
ADD COLUMN IF NOT EXISTS subscription_success_message text NOT NULL DEFAULT '✅ Parfait ! Vous avez bien rejoint tous les canaux et bots requis. Bienvenue !';