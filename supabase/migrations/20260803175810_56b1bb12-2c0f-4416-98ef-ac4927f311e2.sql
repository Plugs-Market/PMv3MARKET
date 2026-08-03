UPDATE public.blog_posts SET
excerpt = $ex$La page Nav Menu du Page Builder pilote la barre de navigation flottante de votre site : boutons, icônes, liens, ordre, et gestion de plusieurs menus dont un défini par défaut.$ex$,
content = $ct$Pour y accéder : ouvrez votre **Profil**, entrez dans le **Panel Admin**, ouvrez le widget **Website**, puis l'onglet **Page Builder** et enfin la page **Nav Menu (system)**.

Le Nav Menu est la **barre flottante en bas de l'écran** que vos visiteurs voient sur toutes les pages utilisateur. C'est votre outil de navigation principal : chaque bouton y compte.


**__1. La liste des menus__**

L'écran d'accueil affiche tous vos menus. Chaque carte indique :

- le **nom** du menu
- le **nombre de boutons** qu'il contient
- un **aperçu des icônes** dans l'ordre réel d'affichage
- le badge **Par défaut** sur le menu actuellement utilisé par le site

Sous chaque carte : `Modifier`, l'icône **✓** (définir par défaut), l'icône **copie** (dupliquer) et l'icône **corbeille** (supprimer).

*Le menu par défaut ne peut pas être supprimé : définissez d'abord un autre menu comme défaut.*


**__2. Créer un nouveau menu__**

`Créer un nouveau menu` génère un menu nommé « Nouveau menu » **pré-rempli avec les 5 boutons standard** de la boutique :

- **Home** (onglet accueil produits)
- **Avis** (onglet avis)
- **Tchat** (page `/chat`)
- **Infos** (page `/infos`)
- **Profil** (onglet profil)

L'éditeur s'ouvre immédiatement. Vous partez donc toujours d'une base fonctionnelle, jamais d'une page blanche.


**__3. Dupliquer un menu__**

L'icône **copie** crée une copie complète du menu (nom, boutons, icônes, liens). C'est la bonne méthode pour **tester une variante** sans toucher au menu en production : dupliquez, modifiez la copie, puis définissez-la par défaut quand elle vous convient.


**__4. L'éditeur de menu__**

**4.1 · Nom du menu**

Champ libre en haut. Donnez des noms parlants : « Menu principal », « Menu promo Noël », « Menu sans tchat ».

**4.2 · Aperçu en direct**

Juste en dessous, l'**aperçu** reproduit la barre flottante réelle (forme pilule, halo néon) avec vos icônes dans l'ordre. Il se met à jour à chaque modification, avant même l'enregistrement.

**4.3 · La liste des boutons**

Chaque bouton est une carte comportant :

- **Libellé** — le nom du bouton
- **Icône** — une grille de plus de 35 icônes sélectionnables d'un clic
- **Type de lien** — Onglet accueil / Page du site / Lien externe
- **Destination** — variable selon le type choisi
- les flèches **↑ ↓** pour changer l'ordre, et la **corbeille** pour supprimer le bouton

`Ajouter un bouton` crée une nouvelle entrée. **8 boutons maximum** : au-delà, un message d'erreur s'affiche.


**__5. Les trois types de lien__**

**5.1 · Onglet accueil**

Bascule vers une section de la page d'accueil sans changer de page. Trois destinations possibles :

- **Accueil (produits)** — le catalogue
- **Avis** — la section avis clients
- **Profil** — l'espace utilisateur

**5.2 · Page du site**

Un chemin interne de votre site. Exemples : `/chat`, `/infos`, `/gifts`, `/referrals`, `/blog`, ou une page créée dans le Page Builder : `/p/mon-slug`.

**5.3 · Lien externe**

Une URL complète commençant par `https://` (Telegram, Discord, site partenaire). Elle s'ouvre hors de l'application.


**__6. Choisir les bonnes icônes__**

La grille propose des icônes classées par usage : navigation (Home, Compass, Grid), boutique (ShoppingCart, ShoppingBag, Tag, Package), communauté (MessageCircle, Users, Send), contenu (Newspaper, BookOpen, Image), compte (User, Wallet, Settings, LifeBuoy).

*Règle simple : une icône universellement comprise vaut mieux qu'une icône originale. Le visiteur ne lit pas les libellés sur mobile — il reconnaît les formes.*


**__7. Enregistrer__**

En bas de l'éditeur, deux boutons fixes :

- **Annuler** — ferme l'éditeur sans appliquer les changements
- **Enregistrer** — sauvegarde le menu et revient à la liste

Si le menu enregistré est le menu **par défaut**, la modification est visible **immédiatement** sur tout le site.


**__8. Définir le menu par défaut__**

L'icône **✓** sur une carte applique ce menu à l'ensemble des pages utilisateur. Un seul menu peut être par défaut à la fois : le badge se déplace automatiquement.

C'est ce mécanisme qui vous permet de **basculer instantanément** d'un menu à l'autre (période promo, ouverture d'un nouveau service, fermeture temporaire du tchat).


**__9. Bonnes pratiques__**

- **5 boutons est l'idéal**, 6 au maximum : au-delà, les icônes deviennent trop serrées sur un écran de téléphone
- **Gardez Home en premier et Profil en dernier** : c'est la convention que vos visiteurs connaissent
- **Placez au centre** ce que vous voulez pousser (tchat, promos, blog)
- **Dupliquez avant de modifier** un menu en production
- **Vérifiez chaque destination** après enregistrement : un chemin mal saisi mène à une page 404
- **Testez sur mobile réel** : l'aperçu est fidèle, mais rien ne remplace un vrai pouce sur un vrai écran
- **Conservez un menu de secours** (« Menu principal — sauvegarde ») pour revenir en un clic en cas de fausse manœuvre

Une barre de navigation courte, lisible et stable est l'un des leviers les plus rentables de votre boutique : c'est le seul élément visible sur 100 % des pages.$ct$,
updated_at = now()
WHERE id = 'bdb808f9-9a63-40bb-a927-34cba23bb3e3';