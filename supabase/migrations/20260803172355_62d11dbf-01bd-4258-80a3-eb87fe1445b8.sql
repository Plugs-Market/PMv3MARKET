UPDATE public.blog_posts SET
excerpt = 'La page Outils → Clé API Revendeur permet de relier une boutique fournisseur à la vôtre : vous renseignez son endpoint et sa clé revendeur, définissez votre marge de revente, testez la connexion, puis activez le paiement automatique en crypto de vos achats.',
content = $md$Pour y accéder : ouvrez votre **Profil**, entrez dans le **Panel Admin**, ouvrez le widget **Outils**, puis **Clé API Revendeur**.


**__1. À quoi sert cette page__**

Cette page est le **côté acheteur** de l''API Reseller : elle relie votre boutique aux boutiques **fournisseurs** dont vous revendez le catalogue.

- vous enregistrez une **boutique fournisseur** (endpoint + clé revendeur)
- vous importez ensuite son catalogue depuis **Boutique → Produits → Import revendeur**
- chaque vente est **transmise automatiquement** au fournisseur
- vous le **réglez en crypto** (BTC, LTC, ETH), manuellement ou automatiquement

À l''inverse, la page **Boutique → Paramètres → API Reseller** sert quand c''est **vous** le fournisseur.


**__2. Ce que le fournisseur doit vous donner__**

Deux informations, et deux seulement :

1. **L''endpoint API** — ex : `https://votre-fournisseur.fr/functions/v1/reseller-api`
2. **La clé revendeur** — elle commence par `rsk_live_…`

Le fournisseur les trouve dans son panel : **Boutique → Paramètres → API Reseller**. Si son secret `NAME_DOMAINE` est configuré, l''endpoint sera sur **son propre domaine** : c''est normal, la découverte automatique s''en charge.


**__3. Ajouter une boutique fournisseur__**

Le bloc `Ajouter une boutique fournisseur` contient quatre champs :

1. **Nom du fournisseur** — libellé interne obligatoire (ex : `DANNACA`)
2. **Endpoint API du fournisseur** — l''URL communiquée par le partenaire
3. **Clé API revendeur** — la clé `rsk_live_…`, stockée **chiffrée** et jamais réaffichée
4. **Marge par défaut (%)** — votre marge de revente, `30` par défaut

Cliquez sur `Enregistrer` : la boutique apparaît immédiatement dans la liste en dessous, avec le **préfixe de sa clé** affiché en badge.


**__4. Comprendre la marge par défaut__**

La marge est appliquée automatiquement à **tous les produits importés** de ce fournisseur :

`Prix de vente = Prix fournisseur + marge %`

- un produit acheté `80 €` avec une marge de `30 %` sera proposé `104 €`
- elle s''applique à **toutes les déclinaisons** du produit
- elle est **modifiable à tout moment** depuis la fiche du fournisseur (champ `Marge par défaut (%)`, enregistré dès que vous sortez du champ)
- elle reste **ajustable produit par produit** via le **slider de marge** dans l''éditeur de produit

Modifier la marge par défaut n''écrase pas les prix déjà importés : relancez `Sync prix` depuis l''import revendeur pour les recalculer.


**__5. Tester la connexion__**

Le bouton `Tester la connexion` vérifie la validité du couple endpoint + clé.

- **succès** — un message vert affiche le **nom de la boutique** fournisseur et la **remise** qu''elle vous accorde
- **échec** — un message rouge indique la cause : clé invalide, clé révoquée, endpoint injoignable

Testez toujours **avant** d''importer un catalogue : un import lancé sur une clé invalide ne remontera aucun produit.


**__6. Paiement auto du fournisseur__**

L''interrupteur **Paiement auto du fournisseur** déclenche l''envoi crypto du **prix d''achat** dès qu''une commande passe en « livrée ».

- à l''activation, les **adresses crypto** du fournisseur sont récupérées automatiquement
- les adresses détectées s''affichent en badges : `BTC`, `LTC`, `ETH`
- le bouton `Synchroniser les adresses crypto` les rafraîchit à tout moment
- **Plafond auto par paiement (€)** — au-delà de ce montant, le paiement **attend une validation manuelle**

Laissez l''interrupteur **désactivé** si vous préférez régler chaque commande à la main depuis **Service clients → Reseller → Achats** avec le bouton `Payer le revendeur`.


**__7. Suivre les paiements fournisseurs__**

La section **Paiements fournisseurs**, en bas de page, liste chaque règlement envoyé.

Chaque ligne affiche le fournisseur, le montant en euros, la commande concernée, la date, la crypto utilisée, l''adresse de destination, le `txid` et les frais réseau estimés.

Les statuts possibles :

- **En attente** — paiement mis en file, pas encore envoyé
- **En cours** — transaction en cours de diffusion
- **Envoyé** — transaction confirmée avec son `txid`
- **Validation requise** — montant au-dessus du plafond, à valider manuellement
- **Échec** — solde insuffisant, adresse absente ou erreur réseau
- **Annulé** — paiement abandonné manuellement

Le bouton `Actualiser` recharge la liste ; un paiement en échec peut être **relancé** ou **annulé**.


**__8. Supprimer un fournisseur__**

L''icône **corbeille** rouge supprime la boutique fournisseur après confirmation.

- la clé chiffrée est **effacée définitivement**
- les **produits déjà importés restent** dans votre boutique, mais ne se synchronisent plus
- l''historique des **achats et paiements** reste consultable

Pour couper temporairement une source, préférez retirer les produits de la vente plutôt que supprimer le fournisseur.


**__9. Et ensuite : importer le catalogue__**

Une fois la connexion validée, le flux complet est le suivant :

1. **Boutique → Produits → Import revendeur** : choisissez le fournisseur et importez les produits souhaités
2. `Sync prix` met à jour les tarifs d''achat, `Sync déclinaisons` rattrape les variantes manquantes
3. Un client commande → la vente est **transmise au fournisseur** automatiquement
4. Le fournisseur saisit le **suivi colis** → il est relayé au client dans son **ticket support**
5. Vous **réglez le fournisseur** en crypto, manuellement ou automatiquement

Tout se suit dans **Service clients → Reseller** : `Ventes`, `Achats`, `Transactions`.


**__10. Bonnes pratiques__**

- **Testez la connexion** systématiquement après avoir ajouté ou modifié une clé
- **Ne partagez jamais** la clé reçue : elle engage votre compte chez le fournisseur
- **Gardez un plafond raisonnable** sur le paiement auto pour éviter tout envoi crypto involontaire
- **Vérifiez votre solde wallet** avant d''activer le paiement automatique
- **Contrôlez la marge** avant mise en vente : le badge `BÉNÉFICE` de l''éditeur produit affiche le gain réel en euros
- **Relancez `Sync prix`** régulièrement : un fournisseur peut modifier ses tarifs
- **Demandez une nouvelle clé** au fournisseur en cas de doute plutôt que de continuer avec une clé exposée

Bien configurée, une boutique fournisseur vous ouvre un catalogue entier sans stock ni avance de trésorerie : soignez la marge, la réactivité sur le suivi et le règlement rapide de vos fournisseurs.$md$,
updated_at = now()
WHERE id = '0e032add-f923-44ea-9e62-58a243b25583';