UPDATE public.blog_posts SET content = $CONTENT$Ce guide vous accompagne pour configurer entièrement la **Home Page** de votre site PMv2 depuis le panel admin. La section **Home Page** vous permet de choisir quels **blocs** apparaissent sur la page d'accueil, dans quel **ordre**, avec combien d'éléments affichés, ainsi que de gérer la **bannière d'annonces** défilante sous le hero.

Pour y accéder : ouvrez votre **Profil**, entrez dans le **Panel Admin**, ouvrez le widget **Website**, puis la section **Site**, et enfin **Home Page**.


**__1. À quoi sert la section Home Page__**

Cette section contrôle la **composition** de la page d'accueil publique de votre site. Vous pouvez :

- **réorganiser** les blocs par glisser-déposer
- **activer / désactiver** chaque bloc individuellement
- **fixer le nombre d'éléments** affichés par bloc (1 à 50)
- **ajouter des annonces défilantes** sous le hero banner
- **personnaliser les couleurs** de la bannière d'annonces

Toutes les modifications sont **prévisualisées côté admin** et **appliquées à tous les visiteurs** dès la sauvegarde, avec cache local instantané.


**__2. Les 6 blocs disponibles__**

La Home Page est composée de 6 blocs modulables :

- **Catégories** accès rapide aux catégories de la boutique (par défaut : 8)
- **Best-sellers** produits épinglés en tête de gondole (par défaut : 12)
- **Nouveautés** derniers produits ajoutés au catalogue (par défaut : 12)
- **Avis clients** carrousel d'avis récents laissés par les utilisateurs (par défaut : 12)
- **Promotions** produits actuellement en promo (par défaut : 10)
- **Derniers articles** derniers articles publiés sur le blog (par défaut : 10)

Chaque bloc apparaît sous forme de **carte draggable** dans le panel avec son icône, son libellé, sa description et le nombre d'éléments configurés.


**__3. Réorganiser l'ordre des blocs__**

L'ordre affiché dans le panel = l'ordre affiché sur la page publique.

1. Attrapez la **poignée** (icône `⋮⋮` à gauche de la carte)
2. **Glissez** la carte vers le haut ou le bas
3. **Déposez-la** à la position souhaitée
4. Un contour néon indique la zone de dépôt active

Fonctionne au **clic-glisser** sur desktop et au **tap long + glisser** sur mobile / tablette.


**__4. Activer ou désactiver un bloc__**

À droite de chaque carte, un bouton `œil` permet de basculer la visibilité :

- **Œil ouvert** (bordure néon) le bloc est **visible** sur la page publique
- **Œil barré** (bordure grise) le bloc est **masqué**, sa carte apparaît en semi-transparence dans le panel

Un bloc désactivé reste dans l'ordre mais ne sera **pas affiché** aux visiteurs. Idéal pour préparer un bloc à l'avance sans le publier.


**__5. Modifier le nombre d'éléments affichés__**

Le bouton `crayon` de chaque carte ouvre une **popup** de configuration :

1. Cliquez sur l'icône `Pencil` à droite de la carte
2. Saisissez une valeur entre **1** et **50** dans le champ numérique
3. Ou cliquez sur un **preset rapide** : `6`, `12`, `18` ou `24`
4. La description de la carte se met à jour en temps réel (ex : `12 produits`)

Attention : afficher trop d'éléments par bloc rallonge le premier chargement de la page. Restez raisonnable (12 à 24) pour un maximum de fluidité.


**__6. La bannière d'annonces__**

Sous les blocs se trouve la section **Bannière d'annonces** qui gère les messages **défilants** affichés sous le hero banner de la page d'accueil.

Chaque annonce supporte un **formatage léger** de type markdown :

- `**texte**` pour du **gras**
- `*texte*` pour de l'*italique*
- `[libellé](https://exemple.com)` pour un lien cliquable

Utile pour annoncer une **promotion**, une **livraison offerte**, un **nouveau produit** ou rediriger vers un article de blog.


**__7. Personnaliser les couleurs de la bannière__**

Deux réglages contrôlent l'apparence du bandeau défilant :

- **Fond** couleur d'arrière-plan du bandeau
- **Texte** couleur du texte défilant

Pour chaque couleur, vous disposez de :

1. un **sélecteur natif** (carré coloré) pour choisir visuellement
2. un **champ HEX** (`#rrggbb`) pour saisir une valeur précise
3. une **palette de 12 presets** cliquables (fonds sombres, néons, alertes, etc.)
4. un **aperçu en direct** en bas du bloc qui montre le rendu final

Les couleurs par défaut sont `#0f172a` (fond) et `#e2e8f0` (texte).


**__8. Ajouter une annonce__**

1. Cliquez sur le bouton `+ Ajouter une annonce` en bas de la section
2. Une nouvelle carte vide apparaît avec un champ texte
3. Saisissez votre message (500 caractères maximum, compteur affiché à droite)
4. Le message est **actif par défaut** (œil ouvert)

Vous pouvez ajouter jusqu'à **30 annonces**. Elles défilent en boucle dans l'ordre.


**__9. Masquer ou supprimer une annonce__**

Chaque carte d'annonce dispose de deux boutons :

- **Œil** activer / désactiver le message sans le supprimer (utile pour les campagnes récurrentes)
- **Corbeille** supprimer définitivement le message

Une annonce désactivée est ignorée par le carrousel défilant mais reste éditable dans le panel.


**__10. Sauvegarder la configuration__**

Une fois toutes vos modifications terminées :

1. Cliquez sur le bouton bleu `Enregistrer la configuration` en bas de la page
2. Un toast `Configuration enregistrée` confirme la sauvegarde
3. Les nouveaux réglages sont **publiés immédiatement** pour tous vos visiteurs
4. Le cache local `site_settings_cache` est mis à jour pour un rechargement instantané

Sans sauvegarde, toutes vos modifications sont perdues au rechargement de la page.


**__11. Bonnes pratiques__**

Pour une Home Page performante et engageante :

- Placez vos blocs les plus **stratégiques** en haut (Catégories, Best-sellers)
- **Désactivez** temporairement un bloc plutôt que de le supprimer si vous prévoyez de le remettre
- Limitez les annonces défilantes à **3 ou 4 messages** actifs pour rester lisibles
- Testez le **contraste** fond / texte de la bannière (WCAG AA minimum recommandé)
- Utilisez des **liens courts** dans les annonces (les URLs longues cassent le défilé)
- Pour un lancement, activez le bloc **Nouveautés** avec une limite élevée (18-24)

La Home Page est votre **vitrine principale** : soignez son ordre, son rythme et ses messages pour maximiser la conversion.$CONTENT$,
updated_at = now()
WHERE id = '2797814a-7a7f-4eaf-b666-6892640d6901';