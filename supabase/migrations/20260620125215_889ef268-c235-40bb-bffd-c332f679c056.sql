UPDATE public.blog_posts
SET
  excerpt = $$Ce guide vous accompagne pour configurer le wallet Bitcoin de votre boutique PMv2 : génération de la seed, sauvegarde, suivi du solde, adresses dérivées, transactions et retraits.$$,
  content = $md$Pour y accéder : ouvrez votre **Profil**, entrez dans le **Panel Admin**, ouvrez le widget **Boutique**, puis **Paramètres**, ensuite **Modes de paiement**, et enfin sélectionnez **Bitcoin**.

**__1. À quoi sert le Wallet Bitcoin__**

Le wallet Bitcoin permet à votre boutique d'encaisser automatiquement les paiements en BTC de vos clients. Chaque commande génère une **adresse de réception unique** dérivée depuis votre seed (HD wallet BIP84). Vous restez le seul détenteur des fonds : la seed est chiffrée côté serveur et n'est jamais exposée en clair.

**__2. Générer un nouveau wallet__**

Si aucun wallet n'existe encore, cliquez sur **Générer un wallet**. Le système crée :
- une **phrase de récupération (seed)** de 12 mots BIP39,
- une **clé privée** maître,
- une **adresse Bitcoin** principale (format `bc1...`, SegWit natif).

⚠️ **Sauvegardez immédiatement la seed et la clé privée** affichées à l'écran : elles ne seront **plus jamais ré-affichées** sans confirmation. Notez-les sur papier, hors-ligne, dans un endroit sûr. Sans elles, vous perdrez définitivement l'accès aux fonds en cas de problème serveur.

**__3. Vérifier que le wallet est actif__**

Une fois généré, l'encart **Wallet actif** (pastille verte) affiche :
- l'**adresse Bitcoin** principale,
- la **clé publique** correspondante.

Les deux disposent d'une icône **Copier** pour les coller facilement ailleurs.

**__4. Consulter le solde__**

Le bloc **💰 Solde du wallet** affiche :
- le solde total en **BTC** (somme de toutes les adresses dérivées),
- la conversion en **EUR** au taux actuel,
- le taux **1 BTC = X €** et le nombre d'**adresses scannées**.

Cliquez sur l'icône **🔄** pour forcer un rafraîchissement immédiat.

**__5. Retirer des BTC__**

Cliquez sur **Retirer des BTC** pour envoyer une partie ou la totalité du solde vers une adresse externe. Renseignez :
- l'**adresse de destination** (vérifiez deux fois, une transaction Bitcoin est **irréversible**),
- le **montant** en BTC,
- le **fee rate** (sat/vB) — plus il est élevé, plus la transaction est confirmée vite.

Confirmez avec votre **mot de passe admin**. La transaction est diffusée sur le réseau et apparaîtra dans l'historique.

**__6. Afficher la seed et la clé privée__**

Le bouton **Afficher la seed & clé privée** permet de re-consulter vos secrets après authentification. Utilisez-le uniquement :
- pour vérifier votre sauvegarde,
- pour importer le wallet dans un logiciel externe (Electrum, Sparrow, etc.).

Ne partagez **jamais** ces informations. Toute personne possédant la seed peut vider le wallet.

**__7. Lister les adresses dérivées__**

Cliquez sur **Lister les adresses dérivées** pour voir toutes les adresses générées par le wallet :
- onglet **Réception** : adresses utilisées pour encaisser les paiements clients,
- onglet **Change** : adresses internes utilisées lors de retraits.

Chaque ligne affiche l'**index de dérivation**, le **chemin BIP32** (`m/84'/0'/0'/0/i`) et l'**adresse**.

**__8. Voir les transactions blockchain__**

Le bouton **Voir les transactions blockchain** affiche l'historique on-chain du wallet :
- entrées (paiements reçus),
- sorties (retraits effectués),
- nombre de confirmations,
- lien direct vers l'explorateur (mempool.space).

**__9. Supprimer le wallet__**

Le bouton rouge **Supprimer le wallet** efface définitivement la configuration côté serveur. À n'utiliser **que** si :
- vous avez sauvegardé la seed,
- vous avez vidé le solde (ou acceptez de le perdre),
- vous voulez régénérer un wallet propre.

Une double confirmation est demandée.

**__10. Bonnes pratiques__**

- Sauvegardez la seed sur **papier**, dans deux endroits distincts.
- Ne stockez **jamais** la seed en numérique (cloud, photo, email).
- Faites des **retraits réguliers** vers un wallet hardware (Ledger, Trezor) pour ne pas laisser de gros montants sur le serveur.
- Vérifiez régulièrement que les paiements clients arrivent bien (onglet **Transactions**).
- Activez le mode BTC dans **Modes de paiement** pour qu'il soit proposé au checkout.

**__11. Dépannage__**

- **Solde à 0 alors qu'un client a payé** : attendez 1 confirmation réseau (~10 min), puis cliquez sur 🔄.
- **Adresse refusée par un wallet externe** : vérifiez que vous copiez bien l'adresse complète `bc1...`.
- **Retrait bloqué** : vérifiez le fee rate (trop bas = transaction non confirmée) et le solde disponible.
- **Seed perdue** : aucun recours possible — c'est pourquoi la sauvegarde initiale est critique.
$md$,
  updated_at = now()
WHERE id = '0c56c041-6d13-472e-abd6-271cde9ad84f';