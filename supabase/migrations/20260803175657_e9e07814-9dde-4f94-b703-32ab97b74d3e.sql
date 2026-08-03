UPDATE public.blog_posts SET
excerpt = $ex$La Home Page est la page système du Page Builder : elle pilote l'ordre, l'affichage et le contenu des blocs de votre page d'accueil, ainsi que la bannière d'annonces défilantes.$ex$,
content = $ct$Pour y accéder : ouvrez votre **Profil**, entrez dans le **Panel Admin**, ouvrez le widget **Website**, puis l'onglet **Page Builder** et enfin la page **Home Page (system)**.

La Home Page est une page **système** : elle ne peut être ni supprimée ni renommée, mais tout son contenu est configurable. C'est la première page que voient vos visiteurs — elle mérite dix minutes de réglage soigné.


**__1. Comprendre la page__**

L'écran se divise en deux parties :

- en haut, la **liste des blocs** de la page d'accueil, réorganisables par glisser-déposer
- en bas, la **bannière d'annonces** (messages défilants sous le hero banner) avec ses couleurs

Rien n'est appliqué tant que vous n'avez pas cliqué sur **Enregistrer la configuration** en bas de page.


**__2. Les blocs disponibles__**

- **Catégories** — accès rapide aux catégories de la boutique
- **Best-sellers** — les produits marqués `Best-Seller` dans la fiche produit
- **Nouveautés** — les derniers produits ajoutés au catalogue
- **Promotions** — les produits possédant un prix promo actif
- **Avis clients** — carrousel des avis publiés et validés
- **Derniers articles** — les publications récentes du blog

Chaque bloc n'apparaît sur le site que s'il a du contenu : un bloc Promotions sans produit en promo reste invisible côté visiteur.


**__3. Réorganiser l'ordre des blocs__**

Saisissez la **poignée** (icône points à gauche) et faites glisser le bloc à la position voulue. L'ordre à l'écran est exactement l'ordre d'affichage sur la page d'accueil.

- fonctionne au **doigt sur mobile** comme à la souris
- le bloc déplacé s'éclaircit, la cible s'entoure d'un liseré lumineux
- pensez à **Enregistrer** : le glisser-déposer seul ne sauvegarde rien

*Conseil : placez en premier ce qui déclenche l'achat (Best-sellers ou Promotions), et laissez le blog en fin de page.*


**__4. Afficher ou masquer un bloc__**

L'icône **œil** à droite bascule le bloc entre **actif** et **masqué**. Un bloc masqué s'affiche en transparence dans la liste et disparaît totalement du site public.

Masquer vaut mieux que supprimer : vous récupérez le bloc et ses réglages d'un simple clic.


**__5. Éditer un bloc (icône crayon)__**

Le **crayon** déplie le panneau de réglages du bloc.

**5.1 · Nombre d'éléments affichés**

Champ numérique de **1 à 50**, avec les raccourcis **6 / 12 / 18 / 24**. Le résumé sous le titre du bloc rappelle en permanence la valeur choisie (ex. « Produits épinglés · 24 produits »).

**5.2 · Filtrer par catégorie**

- sur le bloc **Catégories** : sélectionnez les catégories à mettre en avant. Aucune sélection = **toutes** les catégories
- sur **Best-sellers**, **Nouveautés** et **Promotions** : restreignez l'affichage aux produits d'une ou plusieurs catégories

**5.3 · Choisir des produits précis**

Sur les blocs produits, le **sélecteur de produits** permet de composer une sélection manuelle. Important :

- une sélection manuelle est **prioritaire** sur le filtre catégories, qui devient alors grisé
- videz la sélection produits pour revenir au remplissage **automatique**

C'est l'outil idéal pour une mise en avant éditoriale (nouvelle collection, opération du week-end).


**__6. La bannière d'annonces__**

Les annonces sont les messages **défilants** affichés juste sous le hero banner.

**6.1 · Créer un message**

`Ajouter une annonce` crée un message vide (30 maximum). Chaque message accepte **500 caractères** et le formatage suivant :

- `**gras**`
- `*italique*`
- `[texte du lien](https://…)`

Exemple : `**Livraison offerte** dès 50€ ! [En savoir plus](https://…)`

**6.2 · Gérer les messages**

- l'icône **œil** active ou désactive un message sans le perdre
- l'icône **corbeille** le supprime définitivement
- un message **vide** est automatiquement retiré à l'enregistrement

**6.3 · Couleurs**

Deux réglages, **Fond** et **Texte** : pipette de couleur, saisie hexadécimale manuelle, ou palette de 12 teintes prêtes à l'emploi. L'**aperçu** juste en dessous montre le rendu réel avant enregistrement.

*Veillez au contraste : un texte clair sur fond sombre reste le plus lisible sur mobile.*


**__7. Enregistrer et vérifier__**

Le bouton **Enregistrer la configuration** sauvegarde blocs, annonces et couleurs en une seule fois. La configuration est aussi mise en cache localement : la page d'accueil se met à jour **immédiatement**, sans rechargement.

Après enregistrement, ouvrez la page d'accueil et vérifiez l'ordre, le nombre d'éléments et la lisibilité de la bannière sur mobile.


**__8. Réutiliser ces blocs ailleurs__**

Les mêmes blocs sont disponibles dans vos **pages personnalisées** du Page Builder : vous pouvez donc créer une page « Promos » ou « Nouveautés » qui reprend exactement la même mécanique de contenu, sans toucher à la Home Page.


**__9. Bonnes pratiques__**

- **Pas plus de 4 blocs actifs** : une page d'accueil courte convertit mieux qu'une page interminable
- **12 à 24 produits** par bloc : au-delà, le visiteur décroche
- **Une annonce à la fois** de préférence : trop de messages défilants tue le message
- **Mettez à jour la bannière** à chaque opération commerciale, et désactivez-la quand elle n'a plus rien à dire
- **Contrôlez le rendu mobile** après chaque modification : la majorité de votre trafic est sur téléphone
- **Utilisez la sélection manuelle de produits** pour les temps forts, et repassez en automatique ensuite

Bien réglée, la Home Page fait le tri à votre place : elle montre en trois écrans ce que vous avez de mieux à vendre.$ct$,
updated_at = now()
WHERE id = '47528916-66dc-48ee-9673-07d1dc24c257';