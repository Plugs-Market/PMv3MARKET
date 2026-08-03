UPDATE public.blog_posts SET
excerpt = 'Un produit importé depuis une API revendeur s''édite comme les autres, avec en plus le slider de marge, les badges ACHAT et BÉNÉFICE sur chaque tarif, et un type de produit imposé par le fournisseur.',
content = 'Pour y accéder : ouvrez votre **Profil**, entrez dans le **Panel Admin**, ouvrez le widget **Boutique**, puis **Produits**, et cliquez sur le produit importé à modifier.


**__1. Reconnaître un produit importé__**

Dans la liste des produits comme dans l''éditeur, un badge bleu **API · NOM_DU_FOURNISSEUR** (ex : `API · DANNACA`) signale un produit relié à une boutique revendeur.

Vous pouvez aussi filtrer la liste sur la source **API Revendeur**, puis affiner par **fournisseur**.

Un produit importé reste **relié** à sa source : ses prix d''achat sont resynchronisables et ses ventes sont transmises automatiquement au fournisseur.


**__2. Les badges de prix : ACHAT et BÉNÉFICE__**

Sous le champ **Prix (€)**, trois informations apparaissent :

- **API · Fournisseur** — la boutique d''origine
- **ACHAT 80.00 €** — votre **coût réel** (le prix promo fournisseur est retenu quand il existe)
- **BÉNÉF. +24.00 €** — le gain en euros au prix de vente actuellement saisi
- **marge d''origine 30 %** — la marge appliquée au moment de l''import

Le bénéfice se recalcule **en direct** dès que vous modifiez un prix : c''est le repère à surveiller avant d''enregistrer.


**__3. Le slider « Marge de revente »__**

Juste en dessous, le bloc **Marge de revente (tous les tarifs)** propose un curseur de `0` à `300 %`.

- il applique la marge sur le **prix principal** et sur **toutes les déclinaisons** en une seule action
- le pourcentage courant s''affiche à droite (`30 %`)
- la base de calcul est le **prix d''achat figé à l''ouverture** de la fiche : bouger le curseur plusieurs fois ne cumule jamais les marges

C''est l''outil à utiliser pour repositionner un produit entier ; l''ajustement fin se fait ensuite tarif par tarif.


**__4. Ajuster les tarifs manuellement__**

Après avoir posé une marge globale, vous pouvez écraser n''importe quel montant à la main.

Dans la section **Types & déclinaisons de prix**, chaque palier (`1x`, `2x`, `5x`, `10x`…) dispose de deux champs :

- **PRIX** — le tarif barré / de référence
- **PROMO** — le tarif réellement payé par le client

Sous chaque champ, les badges **ACHAT** et **BÉNÉF.** se mettent à jour instantanément, y compris la version barrée quand un prix promo est actif. Un bénéfice qui passe au rouge ou proche de zéro signale une vente à perte.


**__5. Gérer les déclinaisons importées__**

Les déclinaisons (`Key Lime + Tutti Fruitti`, `Cola + cotton candy`…) sont recopiées telles quelles depuis le fournisseur.

- les **flèches** à gauche réordonnent une déclinaison ou un palier
- l''icône **copier** duplique un groupe complet
- la **corbeille** supprime un palier ou une déclinaison
- `+ Ajouter une déclinaison` crée un palier supplémentaire propre à votre boutique

Attention : une déclinaison supprimée ou ajoutée manuellement peut être **réécrite** par `Sync déclinaisons` depuis l''import revendeur. Faites vos suppressions en connaissance de cause.


**__6. Le type de produit est imposé__**

Pour un produit revendeur, la section **Type(s) de produit** affiche la mention **— imposé par le fournisseur revendeur** et un badge verrouillé (ex : `🔒 ENVOIE POSTAL`).

- le type est **synchronisé** avec la boutique source
- il conditionne les **modes de livraison** proposés au client dans le panier
- il n''est pas modifiable : c''est le fournisseur qui expédie

Si le type ne vous convient pas, la discussion se fait avec le partenaire, pas dans l''éditeur.


**__7. Les autres réglages, identiques aux produits classiques__**

- **Titre** et **Description** — libres, vous pouvez réécrire le texte du fournisseur pour votre audience
- **Cashback parrainage** — crédite un % au parrain (produits POSTAL & SERVICES, parrain inscrit)
- **Produit actif** — le désactiver le rend invisible côté boutique sans le supprimer
- **Best-Seller** — le met en avant en tête de boutique
- **Images** — vous pouvez remplacer ou compléter les visuels récupérés

Un bandeau rouge **« Produit désactivé (invisible côté boutique) »** vous rappelle en permanence l''état inactif.


**__8. Enregistrer ou annuler__**

Les deux boutons `Annuler` et `Enregistrer` sont **fixés en bas de page** et toujours accessibles.

- `Enregistrer` applique les changements et vous **ramène exactement au produit modifié** dans la liste
- `Annuler` abandonne les modifications et repositionne également la liste sur ce produit

Aucune modification n''est envoyée au fournisseur : vous ne changez que **votre** vitrine et **vos** prix.


**__9. Attention aux resynchronisations__**

Depuis **Boutique → Produits → API / Import Reseller**, onglet **Importés** :

- `Sync prix` **recalcule vos prix de vente** avec la marge enregistrée et **écrase vos ajustements manuels**
- `Sync déclinaisons` rattrape les variantes manquantes chez vous

Si vous avez soigné des tarifs à la main, notez-les : relancez la synchro seulement quand le fournisseur a réellement bougé ses prix, puis repassez sur vos exceptions.


**__10. Bonnes pratiques__**

- **Posez d''abord la marge globale**, ajustez ensuite les paliers stratégiques
- **Surveillez le badge BÉNÉFICE** sur chaque palier : c''est la seule vérité en euros
- **N''alignez pas vos prix promo** en dessous du prix d''achat fournisseur
- **Réécrivez la description** : un texte propre convertit mieux qu''un copier-coller fournisseur
- **Désactivez plutôt que supprimer** un produit temporairement indisponible chez le partenaire
- **Documentez vos tarifs manuels** avant tout `Sync prix`
- **Vérifiez le type imposé** : il détermine les modes d''envoi disponibles au panier

Bien réglé, un produit revendeur se pilote comme un produit maison : la marge se maîtrise au curseur, le bénéfice se lit d''un coup d''œil.',
updated_at = now()
WHERE id = '0bae99ab-12ee-4f0a-a098-4e338e63babd';