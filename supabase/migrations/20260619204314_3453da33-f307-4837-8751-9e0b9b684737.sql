UPDATE public.blog_posts SET content = $CONTENT$__1. À quoi sert la section Message d'accueil__

Cette section configure tout ce que reçoit un nouvel utilisateur quand il lance ton bot Telegram (commande /start) :

- Image de bienvenue
- Texte personnalisé avec variables ({first_name}, {username}, etc.)
- Boutons interactifs (liens, Mini App, invitations, bot de secours)
- Captcha anti-bot (optionnel)
- Vérification d'abonnement à un ou plusieurs canaux/groupes/bots (optionnel)

Tout est éditable depuis **Admin > Outils > Bot Telegram > Message d'accueil** et s'applique aussi bien au bot principal qu'au bot de secours (avec interrupteurs séparés).

__2. Image de bienvenue__

En haut de la page, tu peux uploader une image (PNG/JPG/WEBP) qui s'affichera au-dessus du message. Deux options :

- **Téléverser** : bouton `Upload` → sélectionne un fichier
- **Bibliothèque** : bouton `Bibliothèque` → choisis une image déjà uploadée

L'image apparaît en preview immédiatement. Croix rouge pour la retirer.

__3. Message texte personnalisé__

Le champ texte accepte la **mise en forme HTML Telegram** (`<b>gras</b>`, `<i>italique</i>`, `<a href="…">lien</a>`).

Variables disponibles (cliquables pour insertion auto) :

- `{first_name}` — Prénom de l'utilisateur
- `{last_name}` — Nom de l'utilisateur
- `{username}` — @username Telegram
- `{user_id}` — ID numérique
- `{language}` — Code langue (fr, en, …)

Exemple : `Bienvenue {first_name} 👋 sur notre boutique !`

__4. Boutons interactifs__

Bouton bleu `+ Ajouter un bouton`. Chaque bouton possède :

- **Texte** : libellé affiché
- **Type** :
  - `Lien` → URL externe (https://…)
  - `Mini App` → ouvre ta PWA dans Telegram (URL de l'app)
  - `Invitation` → génère un lien éphémère à usage unique vers un ou plusieurs canaux/groupes (sélection multiple)
  - `Bot` → renvoie vers ton bot principal ou bot de secours
- **Ligne (row)** : numéro de rangée pour grouper plusieurs boutons côte à côte

Flèches ↑ ↓ pour réordonner, croix rouge pour supprimer.

__5. Captcha anti-bot__

Interrupteur `Captcha activé`. Quand activé :

- Une image avec un code aléatoire est générée à chaque /start
- L'utilisateur doit retaper le code pour accéder au message de bienvenue
- Le message du captcha est personnalisable avec la variable `{captcha}`

Exemple : `🔒 Pour continuer, recopie le code : {captcha}`

Utile pour bloquer les bots spammeurs.

__6. Vérification d'abonnement__

Interrupteur `Vérification d'abonnement activée`. Force l'utilisateur à rejoindre un ou plusieurs canaux/groupes (et/ou démarrer ton bot de secours) avant d'accéder au message principal.

**Sources disponibles** :

- **Canaux/Groupes admin** : liste auto-détectée (le bot doit être admin du canal)
- **Bots** : principal ou secours

Pour chaque cible, configure :

- Libellé du bouton (ex: `📢 Rejoindre le canal`)
- Ligne (row) pour grouper les boutons
- Ordre d'affichage

**Mode strict** : interrupteur `Exiger tous les abonnements` → tous les canaux doivent être rejoints. Sinon, un seul suffit.

__7. Textes de la vérification__

Personnalise chaque message :

- **Image de vérification** (optionnelle)
- **Texte d'invitation** : explique pourquoi rejoindre
- **Bouton Rejoindre** (libellé global, ex: `📢 Rejoindre`)
- **Bouton Vérifier** (ex: `✅ Vérifier l'abonnement`)
- **Message d'échec** : affiché si l'utilisateur clique sur Vérifier sans avoir rejoint
- **Message de succès** : affiché quand tout est validé

__8. Activation par bot__

En haut de chaque bloc, des interrupteurs séparés pour le **bot principal** et le **bot de secours** :

- `Message d'accueil principal / secours`
- `Captcha principal / secours`
- `Vérification d'abonnement principale / secours`

Tu peux par exemple activer le captcha uniquement sur le bot principal et laisser le bot de secours sans friction.

__9. Réception du bot de secours__

Interrupteur global `Réception activée` pour le bot de secours. Quand désactivé, le bot ne traite plus les messages entrants (utile en maintenance).

__10. Sauvegarder__

Bouton bleu `Sauvegarder` en bas de page. La nouvelle configuration s'applique **immédiatement** au prochain /start reçu par le bot.

__11. Tester__

Ouvre ton bot sur Telegram (depuis la section Configuration → bouton `Ouvrir le bot`) et tape `/start`. Tu verras exactement ce que reçoivent tes nouveaux utilisateurs.

__12. Bonnes pratiques__

- **Image légère** : <500 KB, format paysage (1280×720 recommandé)
- **Message court** : Telegram affiche un aperçu, évite les pavés
- **Captcha** : active-le si tu vois beaucoup d'inscriptions bot
- **Vérification d'abonnement** : utile pour booster ton canal officiel
- **Tester les boutons** : surtout les invitations (limite de 1 usage)
- **Sauvegarder à chaque modif** : sinon perte des changements
$CONTENT$
WHERE id = '3bac1a78-4d81-4ea0-9607-a7c74f5827f7';