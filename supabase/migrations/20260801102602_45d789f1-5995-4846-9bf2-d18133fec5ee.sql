ALTER TABLE public.telegram_admin_notifications ADD COLUMN IF NOT EXISTS default_template text NOT NULL DEFAULT '';
ALTER TABLE public.telegram_user_notifications ADD COLUMN IF NOT EXISTS default_template text NOT NULL DEFAULT '';

INSERT INTO public.telegram_admin_notifications (event_key, label, description, message_template, default_template, is_enabled) VALUES
('order_created','Nouvelle commande','Notification envoyée à l''admin lorsqu''un utilisateur passe une nouvelle commande.',
'🛒 <b><u>NOUVELLE COMMANDE</u></b>
👤 Utilisateur : <b>{username}</b>

📦 Articles : {items_count}
💶 Total : <b>{total} €</b>

🆔 Commande : <code>{order_id}</code>

Une nouvelle commandes est disponible sur votre application. connectez-vous pour accéder à au panel administrateur !',
'🛒 <b><u>NOUVELLE COMMANDE</u></b>
👤 Utilisateur : <b>{username}</b>

📦 Articles : {items_count}
💶 Total : <b>{total} €</b>

🆔 Commande : <code>{order_id}</code>

Une nouvelle commandes est disponible sur votre application. connectez-vous pour accéder à au panel administrateur !', true),
('user_registered','Nouvelle inscription','Notification envoyée à l''admin lorsqu''un nouvel utilisateur crée un compte sur le site.',
'🎉 <b><u>INSCRIPTION</u></b>
👤 Utilisateur : <b>{username}</b>

Un nouvelle utilisateur c’est inscrit sur votre application. connectez-vous pour accéder à au panel administrateur',
'🎉 <b><u>INSCRIPTION</u></b>
👤 Utilisateur : <b>{username}</b>

Un nouvelle utilisateur c’est inscrit sur votre application. connectez-vous pour accéder à au panel administrateur', true),
('ticket_user_reply','Réponse utilisateur sur ticket','Notifie l''admin Telegram lorsqu''un utilisateur envoie une réponse dans un ticket support.',
'🎫 <b><u>TICKET SUPPORT</u></b>
👤 Utilisateur : <b>{username}</b>

Un utilisateur a répondu à dans un ticket. Connectez-vous pour voir la réponse.',
'🎫 <b><u>TICKET SUPPORT</u></b>
👤 Utilisateur : <b>{username}</b>

Un utilisateur a répondu à dans un ticket. Connectez-vous pour voir la réponse.', true),
('review_created','Nouvel avis produit','Notification envoyée à l''admin lorsqu''un utilisateur laisse un avis sur un produit.',
'⭐ <b><u>NOUVELLE REVIEW</u></b>
👤 Utilisateur : <b>{username}</b>
🌟 Note : <b>{rating}/5</b>

Une nouvelle avis est disponible sur votre application. connectez-vous pour accéder à au panel administrateur !',
'⭐ <b><u>NOUVELLE REVIEW</u></b>
👤 Utilisateur : <b>{username}</b>
🌟 Note : <b>{rating}/5</b>

Une nouvelle avis est disponible sur votre application. connectez-vous pour accéder à au panel administrateur !', true)
ON CONFLICT (event_key) DO UPDATE SET default_template = EXCLUDED.default_template;

INSERT INTO public.telegram_user_notifications (event_key, label, description, message_template, default_template, is_enabled) VALUES
('order_status_changed','Changement de statut de commande','Envoyé quand le statut d''une commande change (ex: payée, livrée, annulée)',
'📦 <b><u>COMMANDE MISE A JOUR</u></b>

Votre commande <code>{order_id_short}</code> est passée au statut : <b>{new_status}</b>

Un administrateur à changer le status de votre commande. Connectez-vous pour voir votre commande !',
'📦 <b><u>COMMANDE MISE A JOUR</u></b>

Votre commande <code>{order_id_short}</code> est passée au statut : <b>{new_status}</b>

Un administrateur à changer le status de votre commande. Connectez-vous pour voir votre commande !', true),
('wallet_credited','Rechargement wallet crédité','Envoyé quand un rechargement de wallet est confirmé et crédité',
'💰 <b><u>RECHARGEMENT WALLET</u></b>

Votre compte a été crédité de <b>{amount} €</b>. Nouveau solde : <b>{new_balance} €</b>

Un administrateur à effectuer le rechargement de votre wallet. Connectez-vous pour voir votre nouveau solde !',
'💰 <b><u>RECHARGEMENT WALLET</u></b>

Votre compte a été crédité de <b>{amount} €</b>. Nouveau solde : <b>{new_balance} €</b>

Un administrateur à effectuer le rechargement de votre wallet. Connectez-vous pour voir votre nouveau solde !', true),
('ticket_admin_reply','Réponse admin sur un ticket','Envoyé quand un administrateur répond à un ticket de support',
'🎫 <b><u>TICKET SUPPORT</u></b>

Un administrateur a répondu à votre ticket. Connectez-vous pour voir la réponse !',
'🎫 <b><u>TICKET SUPPORT</u></b>

Un administrateur a répondu à votre ticket. Connectez-vous pour voir la réponse !', true)
ON CONFLICT (event_key) DO UPDATE SET default_template = EXCLUDED.default_template;