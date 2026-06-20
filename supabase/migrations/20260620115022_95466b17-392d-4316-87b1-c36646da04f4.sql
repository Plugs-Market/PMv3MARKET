UPDATE public.blog_posts SET content = $md$# Guide complet — Boutique / Paramètres / Modes d'envoi

Ce guide explique pas à pas comment configurer la section **Admin → Boutique → Paramètres → Modes d'envoi** : créer, modifier, réorganiser et lier les méthodes d'expédition de ta boutique, et personnaliser le formulaire que le client remplit au moment du paiement.

---

## __1. À quoi sert la section Modes d'envoi__

Les modes d'envoi sont les options d'expédition proposées au client lors du passage de commande (par exemple **Lettre suivie**, **Colissimo**, **Chronopost**). Chaque méthode possède :

- un **titre** (affiché au client)
- une **description** (détails facultatifs)
- un **prix** en euros (ajouté au total)
- un **délai de livraison** indicatif
- un **formulaire client** personnalisable (adresse, code postal, instructions, etc.)
- un **statut actif/désactivé**
- un **ordre d'affichage**

Une fois créées, ces méthodes peuvent être **liées à un menu de la boutique** (voir le guide Menus / Catégories) pour ne proposer que les modes pertinents selon le type de produit.

---

## __2. Ajouter un mode d'envoi__

1. Clique sur le bouton **`+ Ajouter une méthode d'envoi`** en haut de la liste.
2. Une fenêtre s'ouvre. Remplis les champs :
   - **Titre** *(obligatoire)* — ex. `Colissimo suivi`
   - **Description** — ex. `Livraison à domicile avec signature`
   - **Prix (€)** — ex. `6.90` (`0` pour la gratuité)
   - **Délai de livraison** — ex. `2-3 jours ouvrés`
3. Configure le **formulaire client** (voir section 3).
4. Clique sur **`Créer`** pour enregistrer.

> Le bouton **`Créer`** reste désactivé tant que le titre est vide.

---

## __3. Configurer le formulaire client__

Le bloc **Formulaire client** définit les informations demandées au client lors de la commande quand il choisit cette méthode d'envoi.

### Ajouter un champ
- Clique sur **`+ Champ`** en haut à droite du bloc Formulaire client.
- Une nouvelle ligne apparaît avec :
  - **Titre du champ** — ex. `Adresse complète`
  - **Placeholder** — texte indicatif affiché en grisé, ex. `12 rue des Lilas, 75011 Paris`
  - **Type** — `Texte`, `Email`, `Téléphone`, `Nombre`, ou `Zone de texte`
  - **Requis** — interrupteur pour rendre le champ obligatoire

### Supprimer un champ
- Clique sur l'icône **poubelle** rouge à droite du champ. La suppression est immédiate (effective à l'enregistrement).

### Bonnes pratiques de formulaire
- **Nom complet** → type `Texte`, requis
- **Adresse** → type `Zone de texte`, requis
- **Code postal** → type `Texte` ou `Nombre`, requis
- **Téléphone** → type `Téléphone`, requis pour les transporteurs avec suivi
- **Instructions de livraison** → type `Zone de texte`, optionnel

---

## __4. Modifier un mode d'envoi__

- Clique sur l'icône **crayon** à droite de la méthode.
- La même fenêtre s'ouvre avec les valeurs préremplies.
- Modifie ce que tu veux et clique sur **`Enregistrer`**.

---

## __5. Activer / désactiver un mode d'envoi__

- Utilise l'**interrupteur** (switch) à droite de la méthode.
- Une méthode **désactivée** :
  - apparaît grisée dans l'admin avec le badge `Désactivé`
  - n'est **plus proposée au client** lors de la commande
  - reste conservée (tu peux la réactiver à tout moment)

Pratique pour suspendre temporairement une méthode sans la supprimer (rupture de stock chez le transporteur, période de fêtes, etc.).

---

## __6. Réorganiser les modes d'envoi__

L'ordre dans la liste admin est l'ordre proposé au client.

- Saisis la **poignée `⋮⋮`** à gauche de la méthode.
- Glisse-dépose vers le haut ou le bas.
- Fonctionne aussi en **tactile** sur mobile/tablette.
- L'ordre est sauvegardé automatiquement (toast `Ordre mis à jour`).

> Conseil : place en premier la méthode la plus populaire ou la moins chère.

---

## __7. Supprimer un mode d'envoi__

- Clique sur l'icône **poubelle** rouge à droite.
- Une **confirmation** est demandée.
- La suppression est définitive : les commandes passées conservent leurs données, mais la méthode disparaît du catalogue.

> Si tu hésites, **désactive** plutôt que de supprimer.

---

## __8. Lier un mode d'envoi à un menu__

Par défaut, **toutes** les méthodes actives sont proposées au client. Pour restreindre les modes d'envoi selon le type de produit :

1. Va dans **Admin → Boutique → Produits → Menus**.
2. Sur le menu concerné, clique sur l'icône **camion** (`Truck`).
3. Coche uniquement les modes d'envoi compatibles avec ce menu.
4. Enregistre.

Exemple : un menu **Produits frais** lié uniquement à `Chronopost 24h`, un menu **Accessoires** lié à `Lettre suivie` et `Colissimo`.

---

## __9. Bonnes pratiques__

- **3 à 5 modes max** : trop d'options paralyse le client.
- **Titres courts et clairs** : `Colissimo 48h` plutôt que `Livraison à domicile Colissimo en 48 heures avec signature`.
- **Délai réaliste** : indique un délai légèrement supérieur au délai réel pour éviter les réclamations.
- **Formulaire minimal** : ne demande que ce dont tu as besoin pour expédier — chaque champ supplémentaire diminue le taux de conversion.
- **Toujours un mode par défaut actif** : sinon le client ne peut pas commander.

---

## __10. Dépannage__

- **Le client ne voit pas la méthode** → vérifie qu'elle est **active** et, si tu utilises les liens menu, qu'elle est bien cochée pour le menu du produit.
- **Le formulaire ne s'affiche pas** → assure-toi qu'au moins un champ est défini.
- **Le glisser-déposer ne fonctionne pas** → utilise bien la poignée `⋮⋮` (pas le titre).
- **Erreur "Titre requis"** → le champ titre est vide, c'est le seul champ obligatoire.
- **Le prix n'est pas ajouté au total** → vérifie que le prix est bien saisi en euros avec un point (`6.90`, pas `6,90`).
$md$, updated_at = now()
WHERE id = 'e6e8a0f9-2171-4601-98de-99e37d7161a6';