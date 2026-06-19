UPDATE public.blog_posts SET
excerpt = 'Guide complet pour envoyer des annonces Telegram à tous tes utilisateurs : composer avec médias et boutons, gérer les brouillons et consulter l''historique des envois.',
content = $PMV$__1. À quoi sert la section Annonces__

Cette section permet d'envoyer un **message groupé** (broadcast) à tous les utilisateurs ayant démarré ton bot Telegram. Trois onglets :

- **Composer** : rédige et envoie une nouvelle annonce
- **Brouillons** : modèles sauvegardés pour réutilisation
- **Historique** : envois passés avec statistiques

Accessible depuis **Admin > Outils > Bot Telegram > Annonces**.

__2. Onglet Composer — Médias__

Bloc `Médias (optionnel — 0/9)` : jusqu'à **9 médias** par annonce (photos / vidéos / documents). Deux sources :

- **Depuis l'appareil** : upload direct depuis ton téléphone/ordinateur
- **Bibliothèque** : réutilise un `file_id` Telegram déjà envoyé (beaucoup plus rapide, pas de re-upload)

Le compteur `9 restants` se met à jour. Croix pour retirer un média.

__3. Onglet Composer — Message__

Champ texte obligatoire. **HTML Telegram supporté** :

- `<b>gras</b>`
- `<i>italique</i>`
- `<u>souligné</u>`
- `<code>monospace</code>`
- `<a href="https://…">lien</a>`

Pas de Markdown ici, uniquement les balises HTML listées.

__4. Onglet Composer — Boutons__

Bloc `Boutons (0/6)` + bouton `+ Ajouter`. Jusqu'à **6 boutons inline** par annonce :

- **Texte** : libellé affiché
- **URL** : lien cible (https:// ou lien Mini App)

Les boutons s'affichent sous le message dans Telegram.

__5. Sauvegarder un brouillon__

En bas du composeur :

- Champ `Nom du modèle…`
- Bouton `Sauvegarder`

Conserve le message + médias + boutons sous un nom pour le réutiliser plus tard. Idéal pour des annonces récurrentes (promo, rappel, etc.).

__6. Bot émetteur__

Sélecteur `Bot émetteur` :

- **Bot principal** : envoie depuis le bot principal
- **Bot de secours** : envoie depuis le bot de secours (utile si le principal est limité ou bloqué)

Le badge `Bot principal` / `Bot de secours` apparaît dans l'historique.

__7. Envoyer l'annonce__

Bouton bleu en bas de la page `Composer`. L'envoi se fait **en arrière-plan** par batches pour respecter les limites Telegram (≈30 messages/sec). Tu peux quitter la page, l'envoi continue.

Une notification confirme le démarrage du job de broadcast.

__8. Onglet Brouillons__

Liste de tous les modèles sauvegardés avec :

- Nom du brouillon
- Aperçu du début du message
- Bouton `Charger` → recharge le contenu dans le composeur
- Bouton corbeille rouge → supprime le brouillon

__9. Onglet Historique__

Liste de toutes les annonces envoyées (les plus récentes en haut) :

- ✅ Indicateur de succès + date d'envoi
- Badge **Bot principal / Bot de secours**
- Aperçu du message
- Stats : ✓ **réussis** / ✗ **échecs** / total destinataires
- Compteur médias (🖼 1) et liens (🔗 1) si présents

Bouton `Actualiser` en haut à droite pour recharger.

__10. Comprendre les échecs__

Un envoi peut échouer si :

- L'utilisateur a **bloqué** le bot
- Le compte Telegram est **supprimé** ou désactivé
- Erreur temporaire Telegram (réessayé automatiquement)

Le compteur ✗ rouge te donne le nombre exact. Les utilisateurs bloquants sont marqués dans la base et exclus des prochains envois.

__11. Bonnes pratiques__

- **Test avant broadcast** : envoie d'abord à toi-même avec un message simple
- **Limite la fréquence** : 1-2 annonces par semaine max pour éviter les blocages
- **Média léger** : <5 MB pour un envoi rapide
- **HTML propre** : vérifie qu'aucune balise n'est ouverte sans fermeture
- **Réutilise les `file_id`** via la Bibliothèque pour les médias récurrents
- **Brouillons** : prépare tes annonces récurrentes (promo, mise à jour) une fois pour toutes
- **Surveille l'historique** : un taux d'échec >10% signifie souvent un problème de contenu (liens cassés, HTML invalide)
$PMV$,
updated_at = now()
WHERE id = '0e7c0200-f6c4-447e-b383-7267c98addc7';