ALTER TABLE public.telegram_admin_notifications
  ADD COLUMN IF NOT EXISTS buttons jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS default_buttons jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE public.telegram_user_notifications
  ADD COLUMN IF NOT EXISTS buttons jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS default_buttons jsonb NOT NULL DEFAULT '[]'::jsonb;

UPDATE public.telegram_admin_notifications SET
  default_buttons = '[{"text":"📦 Voir la commande","url":"/?admin=orders&order={order_id}","type":"miniapp","row":0}]'::jsonb,
  buttons = CASE WHEN buttons = '[]'::jsonb THEN '[{"text":"📦 Voir la commande","url":"/?admin=orders&order={order_id}","type":"miniapp","row":0}]'::jsonb ELSE buttons END
WHERE event_key = 'order_created';

UPDATE public.telegram_admin_notifications SET
  default_buttons = '[{"text":"👥 Voir les utilisateurs","url":"/?admin=users","type":"miniapp","row":0}]'::jsonb,
  buttons = CASE WHEN buttons = '[]'::jsonb THEN '[{"text":"👥 Voir les utilisateurs","url":"/?admin=users","type":"miniapp","row":0}]'::jsonb ELSE buttons END
WHERE event_key = 'user_registered';

UPDATE public.telegram_admin_notifications SET
  default_buttons = '[{"text":"⭐ Voir les avis","url":"/?admin=reviews&product={product_id}","type":"miniapp","row":0}]'::jsonb,
  buttons = CASE WHEN buttons = '[]'::jsonb THEN '[{"text":"⭐ Voir les avis","url":"/?admin=reviews&product={product_id}","type":"miniapp","row":0}]'::jsonb ELSE buttons END
WHERE event_key = 'review_created';

UPDATE public.telegram_admin_notifications SET
  default_buttons = '[{"text":"🎫 Ouvrir le ticket","url":"/?admin=tickets&ticket={order_id}","type":"miniapp","row":0}]'::jsonb,
  buttons = CASE WHEN buttons = '[]'::jsonb THEN '[{"text":"🎫 Ouvrir le ticket","url":"/?admin=tickets&ticket={order_id}","type":"miniapp","row":0}]'::jsonb ELSE buttons END
WHERE event_key = 'ticket_user_reply';

UPDATE public.telegram_user_notifications SET
  default_buttons = '[{"text":"📦 Voir ma commande","url":"/?tab=contact&orders=1","type":"miniapp","row":0}]'::jsonb,
  buttons = CASE WHEN buttons = '[]'::jsonb THEN '[{"text":"📦 Voir ma commande","url":"/?tab=contact&orders=1","type":"miniapp","row":0}]'::jsonb ELSE buttons END
WHERE event_key = 'order_status_changed';

UPDATE public.telegram_user_notifications SET
  default_buttons = '[{"text":"👤 Voir mon profil","url":"/?tab=contact","type":"miniapp","row":0}]'::jsonb,
  buttons = CASE WHEN buttons = '[]'::jsonb THEN '[{"text":"👤 Voir mon profil","url":"/?tab=contact","type":"miniapp","row":0}]'::jsonb ELSE buttons END
WHERE event_key = 'wallet_credited';

UPDATE public.telegram_user_notifications SET
  default_buttons = '[{"text":"🎫 Voir le ticket","url":"/?tab=contact&orders=1&ticket={order_id}","type":"miniapp","row":0}]'::jsonb,
  buttons = CASE WHEN buttons = '[]'::jsonb THEN '[{"text":"🎫 Voir le ticket","url":"/?tab=contact&orders=1&ticket={order_id}","type":"miniapp","row":0}]'::jsonb ELSE buttons END
WHERE event_key = 'ticket_admin_reply';