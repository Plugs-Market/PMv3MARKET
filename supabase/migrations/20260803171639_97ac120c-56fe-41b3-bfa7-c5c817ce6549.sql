UPDATE blog_posts SET
excerpt = 'La section API Reseller vous permet d''ouvrir votre catalogue à une boutique partenaire : vous générez une clé revendeur, choisissez la remise fournisseur et les catégories accessibles, puis transmettez votre endpoint. Le partenaire importe vos produits et chaque vente vous revient automatiquement.',
content = $CT$Pour y accéder : ouvrez votre **Profil**, entrez dans le **Panel Admin**, ouvrez le widget **Boutique**, puis **Paramètres**, et enfin **API Reseller**.


**__1. À quoi sert l'API Reseller__**

L'API Reseller transforme votre boutique en **fournisseur** pour d'autres boutiques du même écosystème.

- vous créez une **clé revendeur** unique par boutique partenaire
- le partenaire **importe votre catalogue** (produits, images, déclinaisons, prix)
- il revend à ses propres tarifs et **vous transmet la commande** automatiquement
- vous gérez le **suivi colis**, il vous **règle en crypto** (BTC, LTC, ETH)

Chaque clé est indépendante : remise, catégories autorisées et activation se règlent boutique par boutique.


**__2. Communiquer votre endpoint__**

En haut de la page, un encart affiche l'**endpoint à communiquer à la boutique revendeuse**.

- si le secret `NAME_DOMAINE` est configuré, l'URL est affichée sur **votre domaine** (URL de marque)
- sinon, l'URL technique du backend est affichée
- le bouton `copier` place l'adresse dans le presse-papier

Transmettez cette URL **et** la clé revendeur au partenaire : ce sont les deux seuls éléments dont il a besoin.


**__3. Créer une clé revendeur__**

Le bloc `Nouvelle clé revendeur` contient quatre réglages :

1. **Nom du revendeur** — libellé interne obligatoire (ex : `Boutique Partenaire 74`)
2. **Remise revendeur (%)** — de `0` à `95`
3. **Catégories autorisées** — cliquez sur les catégories à ouvrir
4. **Notes** — champ libre optionnel (contact, conditions, rappel)

Cliquez ensuite sur `Générer la clé`.


**__4. Comprendre la remise revendeur__**

La remise définit le **prix fournisseur** que vous facturez au partenaire :

`Prix fournisseur = Prix public − remise %`

- avec un produit à `100 €` et une remise de `20 %`, le partenaire vous paie `80 €`
- le partenaire applique ensuite **sa propre marge** sur son site
- la remise s'applique à **toutes les déclinaisons** du catalogue autorisé
- elle reste **modifiable à tout moment** depuis la fiche de la clé

Une remise trop faible décourage le partenaire, trop forte rogne votre marge : `15 %` à `30 %` est la fourchette la plus courante.


**__5. Restreindre les catégories__**

Sous **Catégories autorisées**, chaque catégorie sélectionnée s'affiche en néon.

- **aucune sélection** = **tout le catalogue** est accessible
- une ou plusieurs sélections = le partenaire ne voit **que** ces catégories
- les produits hors périmètre sont **invisibles** à l'import comme à la commande

Pratique pour réserver certaines gammes à votre boutique ou tester un partenariat sur une seule catégorie.


**__6. Récupérer la clé générée__**

Après génération, un encart ambre affiche la clé complète.

1. Cliquez sur le bouton `copier` à droite du code
2. Transmettez-la au partenaire par un canal **privé et chiffré**
3. Cliquez sur `J'ai copié la clé` pour refermer l'encart

La clé n'est **jamais réaffichée** : seul son préfixe reste visible dans la liste. En cas de perte, révoquez-la et générez-en une nouvelle.


**__7. Gérer les clés existantes__**

Chaque clé apparaît dans une carte listant son nom, son préfixe et son état.

- **Badge `Active` / `Révoquée`** — état courant de la clé
- **Interrupteur** — coupe ou rétablit l'accès instantanément
- **Champ Remise (%)** — modifiez la valeur puis cliquez hors du champ pour enregistrer
- **Périmètre** — `Tout le catalogue` ou nombre de catégories ouvertes
- **Dernière utilisation** — date du dernier appel API, ou `Jamais utilisée`
- **Bouton `Révoquer` / `Réactiver`** — équivalent de l'interrupteur
- **Bouton `Supprimer`** — efface définitivement la clé après confirmation

Révoquer bloque immédiatement tout nouvel appel, sans supprimer l'historique des ventes.


**__8. Suivre l'activité du partenaire__**

Une fois la clé active, l'activité se consulte dans le panel **Service clients**, catégorie **Reseller** :

- **Ventes** — commandes reçues de vos partenaires, ajout du **suivi colis** et d'un **message de détails**
- **Achats** — commandes que vous avez transmises à vos propres fournisseurs
- **Transactions** — historique des règlements crypto entre boutiques

Le suivi saisi côté **Ventes** est transmis automatiquement au partenaire, puis relayé à son client final dans le **ticket support** de la commande.


**__9. Sécurité de l'API__**

Plusieurs garde-fous protègent vos échanges inter-boutiques :

- authentification par **clé secrète hachée** (jamais stockée en clair)
- **rate limiting** par clé et par IP sur chaque appel
- **nettoyage anti-XSS** de tous les champs transmis entre boutiques
- protections **anti-SSRF** sur les callbacks de suivi
- toute requête sans clé valide est **rejetée** avant lecture du catalogue

Ne partagez jamais une clé publiquement et créez **une clé distincte par partenaire** pour pouvoir en révoquer une sans impacter les autres.


**__10. Bonnes pratiques__**

Pour un partenariat revendeur sain et durable :

- **Une clé par boutique** — jamais de clé partagée entre plusieurs partenaires
- **Nommez clairement** vos clés et utilisez les notes pour consigner les conditions
- **Démarrez restreint** : une ou deux catégories, puis élargissez selon les résultats
- **Vérifiez la remise** avant transmission : elle conditionne directement votre marge
- **Surveillez `Dernière utilisation`** pour repérer les clés dormantes à révoquer
- **Renseignez le suivi rapidement** côté Ventes : le client final du partenaire l'attend dans son ticket
- **Révoquez plutôt que supprimer** en cas de doute : l'historique des ventes reste consultable

L'API Reseller démultiplie votre distribution sans effort marketing : soignez la remise, la réactivité sur le suivi et la sélection des partenaires.$CT$,
updated_at = now()
WHERE slug = 'guide-api-reseller-ajouter-un-reseller';