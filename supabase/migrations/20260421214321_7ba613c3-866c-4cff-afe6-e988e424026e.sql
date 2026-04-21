
-- Table for user-facing Telegram notification templates
CREATE TABLE public.telegram_user_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_key text NOT NULL UNIQUE,
  label text NOT NULL,
  description text NOT NULL DEFAULT '',
  message_template text NOT NULL DEFAULT '',
  is_enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.telegram_user_notifications ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_telegram_user_notifications"
  ON public.telegram_user_notifications
  AS RESTRICTIVE
  FOR ALL
  TO anon, authenticated
  USING (false)
  WITH CHECK (false);

-- Seed the 3 notification events
INSERT INTO public.telegram_user_notifications (event_key, label, description, message_template) VALUES
  ('order_status_changed', 'Changement de statut de commande', 'Envoyé quand le statut d''une commande change (ex: payée, livrée, annulée)', '📦 <b>Commande mise à jour</b>

Votre commande <code>{order_id_short}</code> est passée au statut : <b>{new_status}</b>'),
  ('ticket_admin_reply', 'Réponse admin sur un ticket', 'Envoyé quand un administrateur répond à un ticket de support', '🎫 <b>Nouvelle réponse sur votre ticket</b>

Un administrateur a répondu à votre ticket. Connectez-vous pour voir la réponse.'),
  ('wallet_credited', 'Rechargement wallet crédité', 'Envoyé quand un rechargement de wallet est confirmé et crédité', '💰 <b>Wallet rechargé !</b>

Votre compte a été crédité de <b>{amount} €</b>. Nouveau solde : <b>{new_balance} €</b>');
