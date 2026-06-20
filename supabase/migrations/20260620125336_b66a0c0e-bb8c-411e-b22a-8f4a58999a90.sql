UPDATE public.blog_posts
SET
  excerpt = $$Ce guide vous accompagne pour configurer le wallet Ethereum de votre boutique PMv2 : génération de la seed, sauvegarde, suivi du solde, adresses dérivées, transactions et retraits.$$,
  content = $md$Pour y accéder : ouvrez votre **Profil**, entrez dans le **Panel Admin**, ouvrez le widget **Boutique**, puis **Paramètres**, ensuite **Modes de paiement**, et enfin sélectionnez **Ethereum**.

**__1. À quoi sert le Wallet Ethereum__**

Le wallet Ethereum permet à votre boutique d'encaisser automatiquement les paiements en ETH de vos clients. Chaque commande génère une **adresse de réception unique** dérivée depuis votre seed (HD wallet BIP44, chemin `m/44'/60'/0'/0/i`). Vous restez le seul détenteur des fonds : la seed est chiffrée côté serveur et n'est jamais exposée en clair.

**__2. Générer un nouveau wallet__**

Si aucun wallet n'existe encore, cliquez sur **Générer un wallet**. Le système crée :
- une **phrase de récupération (seed)** de 12 mots BIP39,
- une **clé privée** maître,
- une **adresse Ethereum** principale (format `0x...`).

⚠️ **Sauvegardez immédiatement la seed et la clé privée** affichées à l'écran : elles ne seront **plus jamais ré-affichées** sans confirmation. Notez-les sur papier, hors-ligne, dans un endroit sûr. Sans elles, vous perdrez définitivement l'accès aux fonds en cas de problème serveur.

**__3. Vérifier que le wallet est actif__**

Une fois généré, l'encart **Wallet actif** (pastille verte) affiche :
- l'**adresse Ethereum** principale,
- la **clé publique** correspondante.

Les deux disposent d'une icône **Copier** pour les coller facilement ailleurs.

**__4. Consulter le solde__**

Le bloc **💰 Solde du wallet** affiche :
- le solde total en **ETH** (somme de toutes les adresses dérivées),
- la conversion en **EUR** au taux actuel,
- le taux **1 ETH = X €** et le nombre d'**adresses scannées**.

Cliquez sur l'icône **🔄** pour forcer un rafraîchissement immédiat.

**__5. Retirer des ETH__**

Cliquez sur **Retirer des ETH** pour envoyer une partie ou la totalité du solde vers une adresse externe. Renseignez :
- l'**adresse de destination** (vérifiez deux fois, une transaction Ethereum est **irréversible**),
- le **montant** en ETH,
- le **gas price** (gwei) — plus il est élevé, plus la transaction est confirmée vite.

Confirmez avec votre **mot de passe admin**. La transaction est diffusée sur le réseau et apparaîtra dans l'historique.

**__6. Afficher la seed et la clé privée__**

Le bouton **Afficher la seed & clé privée** permet de re-consulter vos secrets après authentification. Utilisez-le uniquement :
- pour vérifier votre sauvegarde,
- pour importer le wallet dans un logiciel externe (MetaMask, Rabby, etc.).

Ne partagez **jamais** ces informations. Toute personne possédant la seed peut vider le wallet.

**__7. Lister les adresses dérivées__**

Cliquez sur **Lister les adresses dérivées** pour voir toutes les adresses générées par le wallet. Chaque ligne affiche l'**index de dérivation**, le **chemin BIP44** (`m/44'/60'/0'/0/i`) et l'**adresse** `0x...`.

**__8. Voir les transactions blockchain__**

Le bouton **Voir les transactions blockchain** affiche l'historique on-chain du wallet :
- entrées (paiements reçus),
- sorties (retraits effectués),
- nombre de confirmations,
- lien direct vers l'explorateur (Etherscan).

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
- Surveillez les **frais de gas** : effectuez les retraits aux heures creuses pour réduire les coûts.
- Activez le mode ETH dans **Modes de paiement** pour qu'il soit proposé au checkout.

**__11. Dépannage__**

- **Solde à 0 alors qu'un client a payé** : attendez quelques confirmations réseau (~1-2 min), puis cliquez sur 🔄.
- **Adresse refusée par un wallet externe** : vérifiez que vous copiez bien l'adresse complète `0x...` (42 caractères).
- **Retrait bloqué (pending)** : gas price trop bas — augmentez-le ou attendez une baisse du réseau.
- **Seed perdue** : aucun recours possible — c'est pourquoi la sauvegarde initiale est critique.
$md$,
  updated_at = now()
WHERE id = '1b165d9b-ef63-4801-9110-057e0c249924';