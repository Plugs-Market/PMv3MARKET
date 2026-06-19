UPDATE public.blog_posts SET 
excerpt = 'Guide complet pour gérer les canaux et groupes Telegram dans PMv2 : détection auto, statut du bot, sauvegarde chiffrée AES-256-GCM des messages, réimport et suppression.',
content = $PMV$__1. À quoi sert la section Canaux & Groupes__

Cette section liste tous les canaux et groupes Telegram dans lesquels ton bot a été ajouté. Elle te permet de :

- Visualiser les canaux/groupes actifs et inactifs
- Voir le statut du bot dans chaque conversation (Admin / Membre / Supprimé)
- Activer une sauvegarde chiffrée des messages
- Réimporter ou supprimer les archives

Accessible depuis **Admin > Outils > Bot Telegram > Canaux & Groupes**.

__2. Comment le bot détecte les canaux__

Le bot détecte **automatiquement** chaque groupe ou canal dans lequel il est ajouté. Aucun bouton « ajouter » manuel : il suffit d'ajouter le bot dans Telegram et il apparaîtra dans la liste après la première interaction.

- Pour un **groupe** : ajoute le bot comme membre normal
- Pour un **canal** : ajoute le bot comme **administrateur** (sinon il ne peut pas lire les messages)

Bouton de rafraîchissement en haut à droite pour forcer la mise à jour.

__3. Compteur Actifs / Inactifs__

En haut de la liste, deux compteurs :

- **Actifs** (cyan) : le bot est toujours présent dans le canal/groupe
- **Inactifs** (gris) : le bot a été retiré, kické, ou le canal a été supprimé

Touche le compteur pour filtrer la liste.

__4. Lecture d'une carte canal/groupe__

Chaque carte affiche :

- **Icône d'antenne** : type de conversation (canal ou groupe)
- **Nom du canal/groupe** + badge de statut du bot :
  - `ADMIN` (bleu) : bot administrateur, accès complet
  - `MEMBRE` : bot membre simple (canal en lecture limitée)
  - `SUPPRIMÉ` (rouge) : le bot a quitté ou a été retiré
- **@username** (si défini)
- **ID** : identifiant Telegram unique (commence par `-100…` pour les canaux/supergroupes)
- **Membres** : nombre actuel d'abonnés
- **Détecté le** : première détection par le bot
- **Dernière activité** / **Quitté le** : selon le statut
- Badge `Canal` ou `Groupe` à droite + flèche pour ouvrir le détail

__5. Page de détail d'un canal__

Tape sur une carte pour ouvrir le détail. Tu verras :

- **Type** : Canal / Groupe / Supergroupe
- **Username** : lien cliquable vers Telegram
- **ID** numérique
- **Membres** : nombre d'abonnés
- **Statut du bot** : ADMIN / MEMBRE / SUPPRIMÉ
- **Détecté le** + **Dernière activité**
- Section **Sauvegarde chiffrée**
- Section **Administrateurs** (liste des admins humains + bot)

Bouton de rafraîchissement en haut à droite pour resynchroniser depuis Telegram.

__6. Sauvegarde chiffrée des messages__

Interrupteur `Sauvegarde chiffrée` :

- **Activé** : le bot capture en continu tous les messages (texte + médias) du canal/groupe et les chiffre en **AES-256-GCM** avant stockage cloud
- **Désactivé** : aucune nouvelle capture (les anciens messages restent archivés)

Compteur **Messages archivés** affiché en cyan.

**Important** : pour les canaux, le bot doit être **administrateur** pour lire les messages. Pour les groupes, sa présence simple suffit.

__7. Réimporter les messages__

Bouton `Réimporter` (icône avion en papier) : relance une capture des messages récents (jusqu'aux limites de l'API Telegram). Utile si :

- Tu viens d'activer la sauvegarde et veux récupérer l'historique récent
- Des messages semblent manquer
- Tu as modifié les permissions du bot

__8. Supprimer les archives__

Bouton rouge `Supprimer` (corbeille) : efface **définitivement** toutes les archives chiffrées de ce canal/groupe. Action irréversible, une confirmation est demandée.

Tu peux ensuite réactiver la sauvegarde pour repartir de zéro.

__9. Liste des administrateurs__

Section **Administrateurs** en bas du détail. Affiche chaque admin :

- Avatar + nom + @username
- Badge `Créateur` (couronne dorée) pour le propriétaire
- Badge `Admin` pour les autres admins
- Mention `bot` pour les comptes de bot

Permet de vérifier rapidement qui contrôle le canal.

__10. Bonnes pratiques__

- **Toujours ajouter le bot en admin** sur les canaux pour la sauvegarde complète
- **Activer la sauvegarde** uniquement sur les conversations sensibles (économise du stockage)
- **Surveiller le statut** : un canal `SUPPRIMÉ` signifie que le bot a été retiré
- **Rafraîchir régulièrement** pour synchroniser le nombre de membres
- **Supprimer les archives obsolètes** des canaux que tu ne suis plus

__11. Sécurité__

- Tous les messages archivés sont chiffrés **AES-256-GCM** avec une clé serveur
- Aucune donnée n'est lisible sans la clé `AES_ENCRYPTION_KEY`
- Les médias (images, vidéos) sont stockés dans un bucket Supabase **privé**
- Seul l'admin connecté peut consulter ou supprimer les archives
$PMV$,
updated_at = now()
WHERE id = 'fbe8fa49-ddcc-408e-81ad-416098f90a98';