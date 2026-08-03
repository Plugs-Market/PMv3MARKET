UPDATE public.blog_posts SET
title = 'Guide - API RESELLER - Importer des produits à votre boutique',
excerpt = 'La page Boutique → Produits → API / Import Reseller permet de charger le catalogue d''une boutique fournisseur, d''appliquer votre marge, d''importer les produits avec toutes leurs déclinaisons, puis de garder prix et variantes synchronisés.',
content = 'Pour y accéder : ouvrez votre **Profil**, entrez dans le **Panel Admin**, ouvrez le widget **Boutique**, puis **Produits** et enfin le bouton **API / Import Reseller**.


**__1. À quoi sert cette page__**

C''est l''écran d''**import de catalogue** : il récupère les produits d''une boutique **fournisseur** déjà reliée et les crée dans votre boutique avec **votre marge**.

- vous chargez le **catalogue distant** d''un fournisseur
- vous appliquez une **marge de revente** et une **catégorie cible**
- vous importez les produits **un par un**, avec **toutes leurs déclinaisons**
- vous gardez ensuite les **prix** et les **variantes** synchronisés

Prérequis : le fournisseur doit déjà être enregistré dans **Outils → Clé API Revendeur** (endpoint + clé `rsk_live_…`). Sans fournisseur, la page affiche simplement le message d''invitation à en ajouter un.


**__2. Charger le catalogue__**

En haut, l''onglet **Fournisseur** contient le sélecteur **Fournisseur** : choisissez la boutique source, puis cliquez sur `Charger le catalogue`.

- un toast confirme le nombre de produits récupérés (ex : `18 produits récupérés`)
- la ligne **Remise fournisseur accordée : X %** rappelle la remise que le partenaire vous consent sur son prix public
- si rien ne remonte : testez la connexion depuis **Outils → Clé API Revendeur**, la clé est peut-être révoquée

Le catalogue est chargé **en entier** (pagination automatique) : les boutiques à gros volume remontent tous leurs produits et toutes leurs variantes.


**__3. Régler la marge et la catégorie cible__**

Deux réglages apparaissent dès que le catalogue est chargé :

1. **Ta marge (%)** — pré-remplie avec la marge par défaut du fournisseur (`30` typiquement). Elle s''applique à **tous les tarifs** du produit importé.
2. **Catégorie cible** — où ranger les produits dans votre boutique : `Aucune`, une **catégorie fournisseur** (recréée chez vous), ou une de **vos catégories** existantes.

Le calcul affiché sur chaque carte est transparent :

`Revente = Achat + marge %`

Un produit à `80 €` d''achat avec `30 %` de marge s''affiche `Revente 104.00 €`. Modifiez la marge **avant** d''importer : elle est figée au moment de l''import (elle reste ajustable ensuite via le **slider de marge** dans l''éditeur de produit).


**__4. Filtrer et trier le catalogue__**

Le compteur `X produits sur Y` est accompagné du bouton icône **filtres** (curseurs) à droite. Il ouvre la popup **Filtres & tri** :

- **Recherche** — par nom de produit
- **Catégorie** — filtre sur les catégories du fournisseur
- **Import** — `tous`, `Non importés`, `Déjà importés`
- **Tri** — `Ordre du fournisseur`, `Nouveautés d''abord`, `Plus anciens d''abord`, `Prix : moins cher`, `Prix : plus cher`

Un point lumineux sur le bouton signale qu''un filtre est actif ; la croix à côté réinitialise tout d''un clic. Le bouton `Voir X produits` referme la popup.

Astuce : le filtre **Non importés** est le plus efficace pour reprendre un import en cours sur un gros catalogue.


**__5. Inspecter un produit avant de l''importer__**

Chaque carte affiche la vignette, le nom, les prix (`Public`, `Achat`, `Revente`) et un badge du nombre de **variantes**. Deux boutons icônes permettent de vérifier avant d''importer :

- **étiquettes** → popup **Variantes** : chaque déclinaison (`Key Lime`, `Cola`…) avec ses paliers de quantité (`1x`, `2x`, `5x`, `10x`) et pour chacun `Public`, `Achat` et éventuellement `Promo`
- **i** → popup **Infos** : description, images et détails du produit distant

Le **prix promo fournisseur**, quand il existe, est retenu comme **coût d''achat réel** : votre bénéfice affiché est donc juste.


**__6. Importer un produit__**

Le bouton `Importer` crée le produit dans votre boutique :

- nom, description, images et **toutes les déclinaisons** sont recopiés
- chaque tarif de chaque variante reçoit **votre marge**
- le produit est rattaché à la **catégorie cible** choisie
- un lien fournisseur est enregistré : c''est lui qui permettra la synchro et la transmission des ventes

Un toast confirme : `« Produit » importé à 104.00 €`. Le compteur de l''onglet **Importés** s''incrémente immédiatement.

L''import est **produit par produit** : c''est volontaire, pour garder la main sur ce que vous mettez en vente.


**__7. L''onglet Importés__**

L''onglet **Importés (n)** liste tout ce qui vient d''une API fournisseur. Chaque carte rappelle le **nom du fournisseur** et la **marge appliquée**, avec les mêmes boutons variantes et infos.

Trois actions en tête de liste :

- `Sync prix` — récupère les tarifs à jour chez le fournisseur et recalcule vos prix de vente avec la marge enregistrée
- `Sync déclinaisons` — rattrape les **variantes manquantes** et signale celles qui n''existent plus chez le fournisseur
- `Actualiser` — recharge simplement la liste

L''icône **lien barré** rouge **détache** le produit du fournisseur et le supprime de la boutique, après confirmation.


**__8. Garder son catalogue à jour__**

Un fournisseur fait vivre son catalogue : nouveaux paliers, promos, retraits.

- lancez `Sync prix` **régulièrement** : un prix d''achat qui monte sans resynchro mange votre marge
- lancez `Sync déclinaisons` après chaque **ajout de variantes** annoncé par le partenaire
- rechargez le catalogue et filtrez sur **Non importés** pour repérer les **nouveautés**
- vérifiez le badge `BÉNÉFICE` dans l''éditeur produit : il affiche le gain réel en euros

Une déclinaison supprimée chez le fournisseur reste chez vous : retirez-la manuellement pour éviter de vendre un produit indisponible.


**__9. Ce qui se passe après une vente__**

Un produit importé n''est pas une simple copie : il reste **relié** à la boutique source.

1. le client commande → la vente est **transmise automatiquement** au fournisseur
2. le fournisseur saisit le **suivi colis** → il est relayé au client dans son **ticket support**
3. vous **réglez le fournisseur** en crypto (BTC, LTC, ETH), manuellement ou automatiquement

Tout se suit dans **Service clients → Reseller** : `Ventes`, `Achats`, `Transactions`.


**__10. Bonnes pratiques__**

- **Réglez la marge avant d''importer**, pas après : vous éviterez une resynchro complète
- **Utilisez une catégorie cible** dès le premier import pour ne pas mélanger vos gammes
- **Ouvrez la popup variantes** avant d''importer un produit à nombreux paliers : c''est là qu''on repère les promos
- **Importez par lots courts** et vérifiez le rendu en boutique avant de continuer
- **Programmez un `Sync prix`** hebdomadaire minimum
- **Ne détachez un produit** qu''une fois les commandes en cours livrées
- **Gardez du solde** sur vos wallets crypto pour régler vos fournisseurs sans retard

Bien exploité, l''import revendeur vous donne un catalogue complet sans stock ni trésorerie immobilisée : la clé, c''est la rigueur sur la marge et la synchronisation.',
updated_at = now()
WHERE id = '7eeca28f-57b0-4ead-bf11-9213809076bc';