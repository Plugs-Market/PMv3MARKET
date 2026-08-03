UPDATE public.blog_posts SET
excerpt = $ex$Le Page Builder permet de créer des pages complètes pour votre site : titres, textes, images, boutons, sections dynamiques de la boutique, hero banner et barre de navigation, le tout accessible via /p/votre-adresse.$ex$,
content = $ct$Pour y accéder : ouvrez votre **Profil**, entrez dans le **Panel Admin**, ouvrez le widget **Website**, puis l'onglet **Page Builder**.

Le Page Builder liste d'abord vos deux pages **Système** (Home Page et Nav Menu), puis toutes vos **pages personnalisées**. Chaque page publiée est accessible à l'adresse `/p/votre-slug`.


**__1. Créer une page__**

`Créer une nouvelle page` génère immédiatement une page « Nouvelle page » en **Brouillon** et ouvre l'éditeur plein écran.

Trois champs d'identité en haut de l'éditeur :

- **Titre de la page** — le nom affiché dans le panel et dans l'onglet du navigateur
- **Adresse (slug)** — la partie après `/p/` : lettres minuscules et tirets uniquement (`promo-ete`, `livraison`, `qui-sommes-nous`)
- **Description (SEO)** — le texte affiché dans les moteurs de recherche et les aperçus de partage

Le badge en haut à droite rappelle en permanence l'état : **Brouillon** ou **Publiée**.


**__2. Publier ou garder en brouillon__**

L'interrupteur **Page publiée** rend la page visible par les visiteurs. Tant qu'il est éteint, la page existe mais reste invisible du public : c'est le mode de travail recommandé pendant la construction.

Depuis la liste, l'icône **œil barré** bascule aussi l'état de publication en un clic.


**__3. Les blocs de contenu__**

Le contenu se construit par empilement de blocs. Six blocs de base :

- **Titre** (`H1`) — niveaux **H1 / H2 / H3**
- **Texte** (`T`) — zone de texte, **markdown supporté**
- **Image** — une ou plusieurs images
- **Bouton** — un ou plusieurs boutons d'action
- **Séparateur** — un trait de séparation
- **Espace** — un vide réglable de **8 à 120 px** au curseur

Chaque bloc dispose d'une poignée de tri, des flèches **↑ ↓** pour changer sa place, et d'une **corbeille**. Les blocs Titre, Texte, Image et Bouton offrent en plus un alignement **Gauche / Centre / Droite**.

**3.1 · Le bloc Image**

- collez une **URL** ou utilisez `Choisir depuis la bibliothèque` (votre bibliothèque média)
- ajoutez **plusieurs images** : elles s'affichent en **grille** côté visiteur, avec lecture en **carrousel plein écran** au clic
- réordonnez-les avec les flèches **← →** sur chaque vignette, supprimez-les avec la corbeille

**3.2 · Le bloc Bouton**

Un bloc peut contenir **plusieurs boutons**. Pour chacun : un **libellé** et une **URL** (lien interne comme `/p/contact` ou externe en `https://`). `Ajouter un bouton` empile les actions dans le même bloc.


**__4. Les blocs de la Home Page__**

La section **Blocs de la Home Page** ajoute à votre page les mêmes sections dynamiques que la page d'accueil :

**Catégories · Best-sellers · Nouveautés · Avis clients · Promotions · Derniers articles**

Chaque section dynamique se règle finement :

- **Nombre d'éléments affichés** — curseur de 1 à 50
- **Titre affiché** — un intitulé personnalisé (vide = titre par défaut)
- **Icône affichée** — au choix dans la grille d'icônes (vide = icône par défaut)
- **Catégories** — restreindre l'affichage à certaines catégories
- **Produits** — composer une sélection manuelle, **prioritaire** sur le filtre catégories (qui devient grisé)

C'est ce qui permet de créer une page « Promos du mois » ou « Nouvelle collection » entièrement autonome de la Home Page.


**__5. L'en-tête de page__**

Deux blocs spéciaux, toujours placés **en haut** de la page quoi qu'il arrive :

- **Hero Banner** — la même bannière visuelle que la page d'accueil
- **Annonces défilantes** — un bandeau de messages défilants, avec le même formatage `**gras**`, `*italique*` et `[lien](https://…)`

Leur position est verrouillée : inutile d'essayer de les déplacer, le builder les remonte automatiquement.


**__6. La Nav-Bar en bas de page__**

`Ajouter une Nav-Bar` fixe la barre de navigation flottante en bas de votre page. Elle est **toujours le dernier bloc** et reprend le menu défini par défaut dans **Nav Menu (system)**.

Sans ce bloc, le visiteur n'aura aucun moyen de navigation depuis votre page : pensez à l'ajouter sur toute page destinée au public.


**__7. L'aperçu__**

Le panneau **Aperçu**, en bas de l'éditeur, restitue le rendu réel de vos blocs au fur et à mesure. Il se met à jour instantanément, avant enregistrement.


**__8. Enregistrer__**

Les boutons **Annuler** et **Enregistrer** sont fixés en bas de l'écran :

- **Annuler** ferme l'éditeur sans appliquer les modifications
- **Enregistrer** sauvegarde la page et revient à la liste

Si le **slug** est déjà utilisé par une autre page, un message d'erreur vous le signale : choisissez-en un autre.


**__9. Gérer vos pages depuis la liste__**

Chaque carte affiche le titre, l'adresse `/p/slug`, le nombre de blocs et le badge **Publiée / Brouillon**, avec quatre actions :

- **Modifier** — rouvrir l'éditeur
- **œil barré** — publier / dépublier
- **flèche sortante** — ouvrir la page réelle dans un nouvel onglet
- **copie** — dupliquer la page entière (blocs compris), idéale pour créer une variante
- **corbeille** — supprimer définitivement, avec confirmation


**__10. Bonnes pratiques__**

- **Travaillez toujours en brouillon** et ne publiez qu'une fois l'aperçu satisfaisant
- **Un slug court et lisible** : `/p/livraison` vaut mieux que `/p/informations-livraison-2026`
- **Remplissez la description SEO** : c'est elle qui s'affiche sur Google et dans les partages
- **Un seul H1 par page**, puis des H2/H3 pour la structure
- **Ajoutez toujours la Nav-Bar** sur les pages publiques, sinon le visiteur est bloqué
- **Utilisez Espace et Séparateur** pour aérer : une page dense décourage la lecture mobile
- **Dupliquez une page réussie** plutôt que de repartir de zéro
- **Reliez vos pages** depuis le Nav Menu ou depuis un bloc Bouton : une page sans lien entrant n'est jamais vue

Bien utilisé, le Page Builder vous permet de créer landing pages, pages promo et pages d'information sans jamais toucher au code.$ct$,
updated_at = now()
WHERE id = '074d4cbf-5b99-43b4-bcf1-5be67f751b11';