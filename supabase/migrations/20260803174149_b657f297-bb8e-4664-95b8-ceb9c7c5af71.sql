UPDATE public.blog_posts SET
title = 'Guide - API RESELLER - Services clients',
excerpt = 'La rubrique Service clients → Reseller regroupe trois pages : Achats (vos commandes chez vos fournisseurs), Ventes (ce que vos revendeurs vous achètent) et Transactions (les paiements crypto reçus et envoyés).',
content = 'Pour y accéder : ouvrez votre **Profil**, entrez dans le **Panel Admin**, ouvrez le widget **Service clients**, puis la catégorie **Reseller**.


**__1. Les trois pages en un coup d''œil__**

- **Achats** — les commandes de vos clients portant sur des produits **importés d''un fournisseur** : à transmettre, à suivre, à payer
- **Ventes** — les commandes que **vos revendeurs** passent chez vous via vos clés API : à expédier et à suivre
- **Transactions** — l''historique des **paiements crypto** reçus et envoyés entre boutiques

Les trois pages partagent la même ergonomie : **statistiques en tête**, **bouton filtres** (icône curseurs), **basculement archives** (icône carton) et **cartes dépliables** via la chevron.


**__2. ACHATS — Vous achetez chez un fournisseur__**

*Vous êtes le revendeur : un client a commandé chez vous un produit importé.*

**2.1 · Ce que la page affiche**

Deux statistiques en tête : **Coût fournisseurs** (ce que vous devez) et **Marge estimée** (votre gain sur ces commandes). Chaque carte reprend la commande client, le **fournisseur** concerné, les produits et déclinaisons, le montant à régler.

**2.2 · Transmettre la commande**

Tant que la commande n''est pas transmise, le bouton `Envoyer la commande au revendeur` apparaît en bas de la carte.

- la transmission est en principe **automatique** à l''achat du client
- en cas d''échec, la date et l''erreur s''affichent en rouge : relancez manuellement
- un toast confirme le nombre de produits envoyés

**2.3 · Récupérer et relayer le suivi**

Une fois transmise, la carte affiche le bloc de suivi :

- `Récupérer le suivi du revendeur` interroge le fournisseur et remonte le **numéro de suivi** et son **message privé** (visible admin uniquement)
- `Envoyer le suivi au client (ticket)` publie l''information dans le **ticket support** du client
- la date du dernier envoi est rappelée sous les boutons

Si le fournisseur modifie son suivi avant livraison, il est **retransmis automatiquement** au client.

**2.4 · Payer le fournisseur**

En bas de carte, `Payer le revendeur (montant)` ouvre la sélection de wallet :

- **BTC**, **LTC**, **ETH** — chaque ligne affiche le montant crypto estimé et les frais réseau
- une devise est grisée si votre **solde est insuffisant** ou si le fournisseur ne l''accepte pas
- si aucun wallet commun n''est disponible, un message rouge l''indique

Statuts possibles : `Paiement en cours…`, `Revendeur payé en BTC`, ou **« Commande livrée et revendeur payé »**.

**2.5 · Verrouillage**

Quand la commande est **livrée** (ou le ticket clos) **et** le fournisseur payé, les actions de suivi disparaissent : seul le statut final reste. C''est volontaire, pour éviter de renvoyer des informations inutiles au client.


**__3. VENTES — Un revendeur achète chez vous__**

*Vous êtes le fournisseur : une autre boutique vend vos produits.*

**3.1 · Ce que la page affiche**

Deux statistiques : **Ventes revendeurs** (nombre) et **Chiffre encaissé**. Chaque carte indique la **boutique acheteuse** (ou le libellé de la clé API utilisée), les produits, les déclinaisons et les champs de livraison transmis.

**3.2 · Renseigner le suivi**

Le bouton en bas de carte ouvre le formulaire de suivi :

1. **Numéro de suivi** — la référence transporteur
2. **Message de détails** — texte libre à destination du revendeur (transporteur, délai, remarque)

Au moins un des deux champs est requis. `Envoyer` transmet l''information au revendeur, qui pourra la relayer à son client dans son ticket support.

Vous pouvez **modifier le suivi** tant que la commande n''est pas finalisée : la mise à jour est repoussée automatiquement.

**3.3 · Verrouillage côté vendeur**

Dès que la commande est **livrée et payée** chez votre revendeur, le formulaire est verrouillé et un **badge de statut** vous en informe. Plus rien à faire : la vente est close.


**__4. TRANSACTIONS — Les paiements crypto__**

**4.1 · Ce que la page affiche**

Deux statistiques : **Reçu** et **Envoyé**, en euros. Chaque ligne est un mouvement crypto entre votre boutique et une boutique partenaire.

- **Encaissé** — un revendeur vous a réglé
- **En attente / En cours / Envoyé / Validation requise / Échec / Annulé** — le cycle d''un paiement sortant

**4.2 · Le détail d''un paiement**

La chevron déplie la ligne et affiche : la **crypto** utilisée, l''**adresse de destination**, le **txid**, les **frais réseau estimés**, le nombre de **tentatives** et le **message d''erreur** éventuel.

**4.3 · Relancer un paiement**

Un paiement en **échec** ou en **validation requise** (montant au-dessus de votre plafond auto) peut être **relancé** depuis sa fiche, avec choix de la devise comme dans la page Achats. Un paiement déjà envoyé pour cette commande est refusé : pas de double règlement possible.


**__5. Filtres, recherche et archives__**

Sur les trois pages :

- le bouton **filtres** ouvre la popup **Filtres & tri** : recherche libre (commande, produit, boutique, clé API), filtre par **partenaire** et par **statut**
- un point lumineux signale un filtre actif ; la croix réinitialise
- l''icône **carton** bascule entre les éléments **actifs** et **archivés**
- l''icône **archive** sur chaque carte range l''élément traité, avec **popup de confirmation** pour éviter les clics accidentels

Archiver ne supprime rien : tout reste consultable dans la vue Archives.


**__6. Bonnes pratiques__**

- **Traitez les Achats du plus ancien au plus récent** : le suivi client est ce qui génère le plus de tickets
- **Relayez le suivi dans le ticket** dès réception : le client n''a pas à réclamer
- **Payez vos fournisseurs rapidement** : c''est ce qui garantit votre priorité d''expédition
- **Côté Ventes, remplissez toujours le message de détails** : votre revendeur le transmet à son client
- **Vérifiez vos soldes wallets** avant de lancer une série de paiements
- **Contrôlez la page Transactions** après chaque envoi : un paiement en échec reste silencieux si vous ne le regardez pas
- **Archivez les commandes closes** pour garder une liste de travail lisible

Bien tenue, cette rubrique est le poste de pilotage de toute votre activité inter-boutiques : rien ne doit y rester en attente plus de 24 h.',
updated_at = now()
WHERE id = '8ca078c2-f7c5-4e32-ba5d-36fa17502822';