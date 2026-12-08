-- Demo content disabled: fresh remixes must start with an empty catalogue/blog/FAQ.
-- INSERT INTO public.blog_posts (title, slug, content, excerpt, category_id, cover_image_url, author_name, is_published, published_at)
-- VALUES (
-- 'PMv2 - New Update 2.147.0',
-- 'pmv2-new-update-2-147-0',
-- 'Vous venez de passer sur la version **2.147.0** de PMv2. C’est la plus grosse mise à jour depuis la création de l’application : le cœur technique a été entièrement reconstruit, et une bonne partie de ce que vous utilisez tous les jours en profite directement. Voici l’essentiel, bloc par bloc, sans jargon.


-- **__1. Un site nettement plus rapide__**

-- Avant, votre navigateur téléchargeait l’application puis assemblait la page sous vos yeux. Maintenant, la page arrive **déjà construite depuis le serveur**.

-- Ce que vous gagnez :

-- - affichage quasi immédiat de l’accueil, des fiches produits et du blog ;
-- - fin des écrans vides et des contenus qui apparaissent par morceaux ;
-- - navigation instantanée entre les pages, même avec une connexion moyenne.


-- **__2. Vos images ne se retéléchargent plus__**

-- Les photos produits, bannières et visuels du blog sont désormais **gardés en mémoire par votre téléphone** pendant un an, et rechargés uniquement si la boutique les modifie réellement.

-- Résultat : beaucoup moins de données consommées, et une boutique qui s’ouvre vite même en 4G faible.


-- **__3. La boutique est enfin visible sur Google__**

-- Chaque page publique (accueil, produit, article de blog, avis, infos, CGU, pages personnalisées) possède maintenant **son propre titre, sa description et son aperçu de partage**.

-- Concrètement : quand vous partagez un lien sur Telegram, Discord ou WhatsApp, l’aperçu affiche le bon titre et la bonne image, au lieu d’un lien nu.


-- **__4. Les bots ne tombent plus au réveil__**

-- Toute la logique de l’application (connexion, panier, paiements, commandes, tickets, revendeurs, bots) tourne maintenant **au même endroit que le site**.

-- Ce que vous gagnez :

-- - plus de temps de démarrage à froid : le bot Telegram répond du premier coup ;
-- - les paiements crypto et PayPal sont traités sans latence d’attente ;
-- - une seule publication met tout à jour, plus rien ne peut être « oublié » en ligne.


-- **__5. Support client renforcé__**

-- Le nouveau **bot support Telegram en mode secrétariat** permet à l’équipe de répondre depuis un compte professionnel, avec photos, vidéos et documents, tout en gardant l’historique dans l’application.

-- Vos échanges restent **chiffrés** et les tickets peuvent réunir plusieurs intervenants sans jamais exposer l’identité du personnel support.


-- **__6. Panier et livraison plus intelligents__**

-- - Si votre panier mélange des produits venant de menus différents, l’application vous propose désormais **un mode d’envoi par groupe** au lieu de bloquer la commande.
-- - Les frais sont additionnés clairement avant paiement.
-- - Un montant **minimum d’achat** peut être exigé et s’affiche directement dans le panier.


-- **__7. Revendeurs : achats et ventes sous contrôle__**

-- Pour les boutiques connectées entre elles :

-- - import complet des déclinaisons et variantes de prix ;
-- - marge de revente réglable au curseur avec calcul du bénéfice en direct ;
-- - suivi de colis transmis du vendeur à l’acheteur, puis au client final via son ticket ;
-- - paiement du revendeur en BTC, ETH ou LTC, avec historique de transactions.


-- **__8. Un panel admin plus confortable__**

-- - Les en-têtes de page (statistiques, filtres, actions) restent fixes, seule la liste défile.
-- - Bouton flottant de retour en haut de page, qui se cache automatiquement quand le clavier est ouvert.
-- - Confirmation avant chaque archivage, pour éviter les clics accidentels.
-- - Constructeur de pages (**Page Builder**) et menu de navigation entièrement personnalisables.


-- **__9. Assistants IA connectés (optionnel)__**

-- Un serveur privé permet de connecter un assistant IA (ChatGPT, Claude…) à l’administration, avec **autorisation par e-mail**, activation outil par outil et journal complet des actions. Rien n’est accessible sans validation explicite de l’administrateur.


-- **__10. Sécurité et fiabilité__**

-- - Correction de la vérification Discord qui échouait sur certains comptes.
-- - Protection renforcée des échanges entre boutiques partenaires (aucune redirection non autorisée acceptée).
-- - Cagnotte de parrainage verrouillée côté serveur, commentaires de blog anonymisés.
-- - En cas d’incident serveur, une page d’erreur propre s’affiche au lieu d’un écran blanc.


-- **__En résumé__**

-- Vous ne verrez pas de bouleversement visuel : c’est volontaire. Ce que vous devez ressentir, c’est **un site plus rapide, plus léger en données, plus stable et mieux partageable**, avec un support et une gestion des commandes nettement plus fiables.

-- Merci de votre confiance — et bonne visite sur la nouvelle version.
-- ',
-- 'Tout ce que change la mise à jour 2.147.0 pour vous : site plus rapide, images en cache, partages soignés, bots plus fiables, support renforcé et panel admin repensé.',
-- '0aa6d887-7e82-41cf-90f8-4e4c0155b73c',
-- 'https://fjnlealojdadgtldlzyy.supabase.co/storage/v1/object/public/telegram-images/broadcast_1781557775904_0.jpeg',
-- 'Admin',
-- true,
-- now()
-- );
