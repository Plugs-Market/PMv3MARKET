UPDATE public.blog_posts
SET content = $md$# Bienvenue dans PMv2 — Premiers pas dans le panel admin

Ce guide vous accompagne pour personnaliser votre application PMv2 depuis le panel admin. Nous allons couvrir deux sections essentielles : **Website / Site** puis **Website / Application**.

> Pour y accéder : ouvrez votre **Profil**, entrez dans le **Panel Admin**, puis ouvrez le widget **Website**.

---

## Étape 1 — Personnaliser votre site (Website / Site)

L'onglet **Site** regroupe tout ce qui touche à l'apparence publique de votre boutique : identité visuelle, bannière d'accueil, ambiance vidéo et affichage des produits.

### 1.1 En-tête du site

- **Titre du site** — nom affiché en grand sur la bannière et utilisé partout (onglet navigateur, partages, PWA si vide). Ex : `PLUGS MARKET`.
- **Slogan** — phrase courte affichée sous le titre dans la bannière. Ex : `DEMO TESTING APP`.

Une fois modifiés, cliquez sur **Enregistrer les modifications** en bas de page.

### 1.2 Bannière d'arrière-plan (image)

C'est l'image affichée derrière le titre en haut de la page d'accueil.

- Cliquez sur la zone pointillée **Cliquez pour uploader une image** pour envoyer un fichier depuis votre appareil.
- Ou cliquez sur **Choisir depuis la bibliothèque** pour réutiliser une image déjà uploadée.
- Formats acceptés : **JPG, PNG, WebP**, taille **max 5 Mo**.
- Une fois en place, vous pouvez **Changer**, ouvrir la **Bibliothèque** ou **Supprimer** la bannière.
- Si vous laissez vide, la bannière sera un fond uni.

### 1.3 Vidéos d'arrière-plan

Vous pouvez remplacer l'image fixe par une ou plusieurs vidéos qui défileront en boucle.

- Cliquez sur **Uploader** pour envoyer une vidéo (compression automatique).
- Ou utilisez **Bibliothèque** pour réutiliser une vidéo existante.
- Formats : **MP4, WebM, MOV, MKV**.
- Plusieurs vidéos s'enchaîneront automatiquement en boucle.
- **Les vidéos prennent le pas sur l'image de bannière** : si une vidéo est présente, elle s'affichera en priorité.
- Cliquez sur l'icône poubelle d'une miniature pour la supprimer.

### 1.4 Affichage produits par défaut

Choisissez la vue présentée aux nouveaux visiteurs avant qu'ils ne fassent leur propre choix :

- **Liste** — produits empilés verticalement, fiche complète.
- **Grille** — produits en mosaïque, compact.

> Les visiteurs peuvent ensuite basculer eux-mêmes entre les deux vues. Ce réglage ne fixe que la vue initiale.

### 1.5 Thème & couleurs (sous-section Thème)

Depuis l'écran principal **Website**, ouvrez le widget **Thème & couleurs** pour modifier :

- Couleurs **principale**, **accent**, **fond**, **texte**, **bordures**.
- **Lueurs néon** (violet/bleu) et **dégradés** (début/fin).
- Sélection rapide via **palettes prédéfinies** (Cyan & Violet, Néon Cyber, Magie Noire, Océan Profond) ou personnalisation fine avec le sélecteur de couleur.
- Bouton **Reset** pour revenir aux couleurs d'origine.

> Les changements s'appliquent en temps réel en aperçu. Pensez à **Sauvegarder** pour les rendre permanents.

### 1.6 Liens sociaux

Le widget **Liens sociaux** permet de gérer les boutons Telegram, Discord, etc. affichés sur la page d'accueil : titre, URL, description et icône (uploadable ou via icônes prédéfinies).

---

## Étape 2 — Personnaliser l'application installable (Website / Application)

L'onglet **Application** configure le comportement de votre site **lorsqu'il est installé en raccourci sur l'écran d'accueil** d'un téléphone (PWA — Progressive Web App). C'est ce qui transforme votre site web en application installable Android / iOS / Windows.

### 2.1 Icône de l'application

- Uploadez l'image qui servira d'icône sur l'écran d'accueil après installation.
- Format **carré recommandé : 512×512 px minimum**.
- Formats : JPG, PNG, WebP, **max 2 Mo**.
- Aperçu temps réel affiché à côté avec le nom de votre app.

### 2.2 Identité de l'application

Ces champs apparaissent dans la boîte d'installation (Chrome Android, Safari iOS, Edge Windows…).

- **Nom complet** (60 caractères max) — affiché dans la boîte d'installation. Si vide, le titre du site est réutilisé.
- **Nom court** (12 caractères max) — affiché sous l'icône sur l'écran d'accueil.
- **Description** (300 caractères max) — courte présentation de l'app.

### 2.3 Couleurs système

- **Couleur de thème** — colore la **barre d'état** du téléphone (Chrome Android, Edge, Safari iOS 15+).
- **Couleur de fond (splash screen)** — affichée pendant le **chargement** de l'app installée.

Chaque champ a un sélecteur de couleur et un champ texte pour saisir la valeur hex (ex : `#09090b`).

### 2.4 Affichage & comportement

**Mode d'affichage** — comment l'app s'affiche une fois lancée :
- **Standalone** *(recommandé)* — comme une app native, sans barre du navigateur.
- **Plein écran** — masque aussi la barre d'état système.
- **Minimal** — garde quelques contrôles du navigateur.
- **Navigateur** — s'ouvre comme un onglet classique.

**Orientation** — Portrait, Paysage, Libre ou Naturelle.

**Catégories** — mots-clés séparés par des virgules (`shopping, business, social`) qui aident à classer l'app dans les stores tiers compatibles.

**Icône adaptative (maskable)** — à activer si vous voulez qu'Android applique automatiquement une forme à votre icône (cercle, carré arrondi…). Désactivez si votre icône a déjà sa propre forme finie.

> N'oubliez pas le bouton **Enregistrer la configuration PWA** en bas de la section.

---

## Récapitulatif

| Section | Ce que vous personnalisez |
|---|---|
| **Site** | Titre, slogan, bannière image/vidéo, vue produits par défaut |
| **Thème & couleurs** | Palette complète du site (couleurs, lueurs, dégradés) |
| **Liens sociaux** | Boutons Telegram, Discord, etc. de la page d'accueil |
| **Application (PWA)** | Icône, nom, couleurs système, mode d'affichage, orientation |

Une fois ces deux étapes terminées, votre boutique a sa propre identité visuelle **et** se comporte comme une vraie application installable. Passez ensuite aux étapes suivantes du guide pour configurer votre boutique, vos produits et vos intégrations.
$md$,
    updated_at = now()
WHERE id = 'e6f4413f-18c2-489f-b572-480da9838b41';