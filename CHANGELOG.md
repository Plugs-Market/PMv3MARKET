# Changelog

Toutes les modifications notables de ce projet seront documentées ici.

Le format est basé sur [Keep a Changelog](https://keepachangelog.com/fr/1.0.0/).

---

## [2.92.4] - 2026-06-11

### Fix affichage du header et de la page d'accueil dans les webviews iframe

- **Route `/index` dans App.tsx** : les webviews et iframes (Lovable preview, etc.) qui chargent `/index` affichent désormais correctement la page d'accueil au lieu d'une page vide.
- **Fallback client Supabase dans HeroBanner** : si le fetch inline de `index.html` échoue ou retourne `null` (bloqué par la politique de sécurité de l'iframe), le composant relance automatiquement une requête via le client Supabase pour récupérer les settings du header (image, vidéo, titre, slogan).
- **Même fallback dans Index.tsx** : le mode d'affichage des produits et les settings du site sont récupérés via le client Supabase si la promise inline est vide, garantissant que la page d'accueil s'affiche toujours même dans un contexte restreint.
- **Gestion BFCache et visibilité dans HeroBanner** : correction du header invisible lors des lancements successifs dans les webviews iframe (Discord Activity, etc.). Ajout des listeners `pageshow` (restauration depuis BFCache) et `visibilitychange` (relance de la vidéo au retour visible) pour garantir un affichage fiable à chaque ouverture.

---

## [2.92.3] - 2026-06-10

### Fix réordonnancement menus admin — sauvegarde locale & BDD fiable

- **`useDragReorder` — ordre optimiste interne** : après un drop, la nouvelle position est appliquée immédiatement à l'affichage sans attendre le refetch réseau. Fini le « snap-back » visuel du menu vers son ancienne position pendant l'aller-retour BDD.
- **Nouveau champ `orderedItems`** retourné par le hook : reflète l'ordre courant (optimiste ou prop). Les consommateurs (AdminShop catégories & sous-catégories) itèrent désormais `drag.orderedItems` au lieu de la prop brute.
- **Auto-clear de l'ordre optimiste** : se vide quand l'ordre prop (refetch BDD) correspond à l'ordre optimiste, OU quand le set d'items change (ajout/suppression).
- **Rollback sur échec** : si `onReorder` lève, l'ordre optimiste est annulé pour refléter l'état réel de la BDD.
- **`AdminProducts` — feedback fiable** : les callbacks `onReorderCats` / `onReorderSubs` vérifient le retour de `callAdmin`. `toast.success` uniquement si la BDD a confirmé, `throw` sinon pour déclencher le rollback optimiste.
- **`AdminShop` — objet complet passé au hook** : `useDragReorder(categories, …)` au lieu d'un sous-ensemble `{id,name,subcategories}` — préserve `shipping_method_ids` et tout champ futur.
- **`DraggableWidgetGrid` — sync items stable** : `setOrderedIds` ne renvoie plus une nouvelle référence array quand le contenu est identique, supprimant les re-renders en boucle qui pouvaient réinitialiser visuellement la grille du dashboard.
- **`DraggableWidgetGrid` — long-press tactile (400ms)** : le drag mobile démarre seulement après un appui long, avec annulation si le doigt bouge de plus de 10px avant activation. Fini les reorders accidentels pendant le scroll, et vibration (30ms) pour confirmer l'activation.

---

## [2.92.2] - 2026-06-10

### Optimisations de performance — header et page d'accueil

- **Preconnect + DNS prefetch** dans `index.html` vers le storage Supabase : le handshake TLS démarre avant le bundle JS (~100-300ms gagnés par média).
- **Preload LCP dans le `<head>`** : la bannière image et la vidéo du header sont préchargées dès le HTML (avant React) via le cache `localStorage`.
- **Requête `fetch` parallèle** des `site_settings` dans le `<head>` : les settings sont récupérés en parallèle du téléchargement du bundle JS, gain ~300-500ms sur la 1ère visite.
- **Promise partagée `window.__siteSettingsPromise__`** : `HeroBanner` et `Index.tsx` réutilisent la requête déjà en cours au lieu de relancer un double round-trip PostgREST.
- **Remplacement edge function par PostgREST** : suppression de l'appel à `get_settings` (cold-start ~1-2s) au profit d'une requête directe `supabase.from("site_settings")` dans `HeroBanner` et `Index.tsx`.
- **Cache-busting des médias du header** : les URLs image/vidéo portent un paramètre `?v=updated_at` pour forcer le rechargement après modification dans le panel admin.
- **Préchargement de la prochaine vidéo du carrousel** : un `<link rel="preload" as="video">` est injecté pour la vidéo suivante, garantissant des transitions instantanées.
- **Fiabilité vidéo cross-navigateur** : type MIME explicite (`video/mp4` ou `video/webm`) sur la balise `<source>`, `play()` contrôlée avec fallback, listeners `focus` et `visibilitychange` pour relancer la lecture quand l'onglet revient au premier plan.
- **Hauteur minimale préservée** : le header garde `min-h-[160px] sm:min-h-[180px] md:min-h-[220px]` même quand le titre et le slogan sont vides.
- **Titre et slogan vides par défaut** : affichés uniquement si renseignés dans le panel admin — plus de valeurs par défaut en dur.
- **ProductCard optimisé** : dimensions explicites `width={400} height={400}` pour éviter le CLS, `fetchpriority="high"` et `loading="eager"` étendus aux 4 premières cartes visibles.

---

## [2.92.1] - 2026-06-10

### Fix header media noir dans la WebView + cache-busting + hauteur stable

- La photo de bannière reste toujours en background, même quand une vidéo existe, pour éviter l'écran noir si la WebView bloque ou tarde à démarrer la vidéo.
- **Cache-busting des médias du header** : ajout du helper `withCacheVersion(url, version)` qui ajoute `?v=updated_at` aux URLs image et vidéo.
- **Hauteur minimale stable du header** : ajout de `min-h-[160px] sm:min-h-[180px] md:min-h-[220px]` pour garantir que le header ne s'écrase pas quand le titre et le slogan sont vides.
- Preload auto vidéo, relance `play()` contrôlée au changement de source, opacité visible seulement après `loaded`/`canplay`/`playing`, fallback image si erreur média.
- Compatibilité WebView : la vidéo utilise maintenant une balise `<source>` avec type `video/mp4` ou `video/webm` explicite.
- Contournement durable : le header recharge la vidéo en Blob locale typée avant lecture, pour éviter que les WebViews refusent les anciens fichiers servis en `application/octet-stream`.

---

## [2.92.0] - 2026-06-10

### Fix vidéo header invisible après refresh (cache)

- **CachedVideo** : on ne swap plus la `src` d'un `<video>` déjà monté du réseau vers blob. Le hot-swap interrompait la lecture et l'autoplay ne redémarrait pas (politique navigateur), ce qui rendait la vidéo du header noire/figée après un refresh.
- Au mount on choisit une fois pour toutes : blob si déjà en mémoire (peek synchrone), sinon URL d'origine pour tout le cycle de vie. Le warm IndexedDB continue en arrière-plan pour la **prochaine** visite.

---

## [2.91.7] - 2026-06-10

### Invalidation auto du cache local sur nouvelle version

- Nouvelle fonction `runCacheInvalidationIfNeeded` appelée au boot de l'app : compare la date du dernier changelog avec un tampon stocké en `localStorage`.
- Si le cache local de l'utilisateur est antérieur à la dernière mise à jour publiée, purge automatique : caches `localStorage` cibles (`site_settings_cache`, `product_view_mode`, ordres widgets admin) + cache média IndexedDB (images/vidéos).
- Corrige le problème observé après le passage au cache IndexedDB : la vidéo et la photo de la navbar ne s'affichaient plus tant que l'utilisateur n'avait pas vidé son cache manuellement.
- Première visite : aucune purge, on pose simplement le tampon de version.

---

## Historique antérieur

Les versions précédentes ne sont pas documentées dans ce fichier. Consulter `src/data/changelogs.ts` pour l'historique complet.
