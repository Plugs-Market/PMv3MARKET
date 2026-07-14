UPDATE public.blog_posts SET content = $guide$La section **Montant minimum de commande** vous permet d'imposer un **sous-total minimum** au panier avant qu'un utilisateur puisse valider et payer sa commande. Utile pour rentabiliser la préparation, la logistique et les frais fixes.

Pour y accéder : ouvrez votre **Profil**, entrez dans le **Panel Admin**, ouvrez le widget **Boutique**, puis **Modes de paiement**, et enfin le bouton `Configurer le montant minimum de commande` en haut de la page.


**__1. À quoi sert le minimum d'achat__**

Le minimum d'achat **bloque la validation du panier** tant que le sous-total est **inférieur** au montant configuré.

- s'applique à **toute la boutique** (tous les produits, toutes les catégories)
- vérifié **côté client** (bouton de paiement désactivé) et **côté serveur** (edge functions de paiement)
- ne s'applique **pas** au rechargement de solde ni aux tickets meet-up
- basé sur le **sous-total produits** (hors frais de livraison éventuels)

Idéal pour éviter les micro-commandes non rentables ou fixer un panier moyen minimum.


**__2. Ouvrir la popup de configuration__**

Depuis le panel `Modes de paiement`, cliquez sur le bouton vert néon en haut :

`⚙ Configurer le montant minimum de commande`

Une popup s'ouvre avec deux réglages : un **interrupteur d'activation** et un **champ montant**.


**__3. Activer le minimum d'achat__**

En haut de la popup se trouve l'option :

- **Activer le minimum d'achat** — `Applicable à toute la boutique`

Basculez l'interrupteur pour **activer** (néon) ou **désactiver** (gris) la règle.

Lorsque désactivé, le champ montant reste éditable mais la contrainte n'est **pas appliquée** aux visiteurs — vous pouvez ainsi préparer la valeur avant un lancement.


**__4. Définir le montant minimum__**

Le champ **Montant minimum (€)** accepte une valeur numérique décimale.

1. Saisissez la valeur en euros (ex : `50`, `100`, `29.90`)
2. La valeur doit être **strictement supérieure à 0 €** pour être enregistrée
3. Si vous saisissez `0` ou une valeur invalide, un toast d'erreur `Saisissez un montant minimum supérieur à 0 €` bloque la sauvegarde

Vous pouvez enregistrer un montant même lorsque l'interrupteur est désactivé.


**__5. Enregistrer la configuration__**

Une fois vos réglages saisis :

1. Cliquez sur le bouton bleu `Enregistrer` en bas de la popup
2. Un toast de confirmation valide la sauvegarde
3. Les nouveaux réglages sont **publiés immédiatement** pour tous les visiteurs
4. Le bouton `Annuler` referme la popup **sans sauvegarder**

Sans clic sur `Enregistrer`, toutes vos modifications sont perdues à la fermeture.


**__6. Comportement côté utilisateur__**

Lorsque la règle est active et que le sous-total du panier est **inférieur** au montant configuré :

- un **encart d'avertissement** apparaît en bas du panier : `Minimum d'achat : XX.XX €`
- le bouton **Valider / Payer** est **désactivé** (grisé, non cliquable)
- l'utilisateur doit **ajouter des produits** jusqu'à atteindre le seuil pour continuer
- une fois le seuil atteint, l'avertissement disparaît et le paiement redevient possible

La règle est également revalidée **au moment du paiement** côté serveur pour empêcher tout contournement.


**__7. Cas d'usage recommandés__**

Quelques scénarios typiques :

- **Boutique premium** : seuil élevé (`100 €` à `200 €`) pour cibler les gros paniers
- **Rentabilité logistique** : seuil aligné sur vos coûts fixes de préparation (ex : `30 €`)
- **Lancement produit** : temporairement désactivé pour maximiser la conversion
- **Période de fêtes** : abaissé pour stimuler les commandes d'appoint

Adaptez la valeur à votre positionnement et à vos marges.


**__8. Bonnes pratiques__**

Pour un minimum d'achat efficace sans frustrer vos clients :

- **Communiquez** clairement le seuil dans une **annonce défilante** de la Home Page
- Fixez un montant **cohérent** avec le prix moyen de vos produits (2 à 3 fois le prix unitaire moyen)
- **Testez** différents seuils sur quelques semaines et suivez le **taux d'abandon panier**
- Utilisez la **désactivation temporaire** pendant les promotions plutôt que de repasser le montant à zéro
- Combinez avec un **coupon de livraison offerte** au-delà du seuil pour renforcer l'incitation
- **Prévenez** vos utilisateurs récurrents avant tout relèvement significatif du minimum

Le minimum d'achat est un levier simple mais puissant : ajustez-le finement pour équilibrer **volume de commandes** et **panier moyen**.$guide$, updated_at = now() WHERE id = '03323b0c-ba5c-4317-8673-677e21b6b865';