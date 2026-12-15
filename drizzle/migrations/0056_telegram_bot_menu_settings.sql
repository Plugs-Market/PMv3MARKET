-- Kit 4.149.0 : bouton de menu (Mini App) et commandes « / » du bot principal, réglés dans le panel
-- et envoyés au bot à chaque redéploiement du webhook. null = jamais enregistrés (comportement d'avant).
ALTER TABLE public.telegram_config ADD COLUMN IF NOT EXISTS bot_menu_settings jsonb;
