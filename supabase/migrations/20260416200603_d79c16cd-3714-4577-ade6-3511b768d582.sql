CREATE TABLE public.telegram_admin_notifications (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  event_key text NOT NULL UNIQUE,
  label text NOT NULL,
  description text NOT NULL DEFAULT '',
  message_template text NOT NULL DEFAULT '',
  is_enabled boolean NOT NULL DEFAULT true,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

ALTER TABLE public.telegram_admin_notifications ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_telegram_admin_notifications"
ON public.telegram_admin_notifications
AS RESTRICTIVE
FOR ALL
TO anon, authenticated
USING (false)
WITH CHECK (false);

CREATE TRIGGER update_telegram_admin_notifications_updated_at
BEFORE UPDATE ON public.telegram_admin_notifications
FOR EACH ROW
EXECUTE FUNCTION public.update_updated_at_column();

INSERT INTO public.telegram_admin_notifications (event_key, label, description, message_template, is_enabled)
VALUES (
  'ticket_user_reply',
  'Réponse utilisateur sur ticket',
  'Notifie l''admin Telegram lorsqu''un utilisateur envoie une réponse dans un ticket support.',
  E'🎫 <b>Nouvelle réponse ticket</b>\n\n👤 Utilisateur : <b>{username}</b>\n🆔 Ticket : <code>{ticket_id}</code>\n📦 Commande : <code>{order_id}</code>\n\n💬 {message_preview}',
  true
);