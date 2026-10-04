# 🔄 Guide de synchronisation cross-remix

Ce projet (**Plugs Market v2**) sert de **source** pour plusieurs remix dans le workspace.
Ce fichier décrit **comment** un remix doit absorber les mises à jour, et **quoi** copier ou ignorer.

> Deux méthodes existent. **Privilégier la méthode GitHub** (fidèle à 100 %).
> La méthode chat n'est qu'un fallback quand GitHub n'est pas connecté.

---

## ⚠️ Règle — aucune synchronisation automatique ni retour en arrière

- Le workflow récepteur n'a **aucune vérification programmée** (cron supprimé).
- Sans version explicite (`ref`), il ne fait rien : plus de repli sur « le dernier tag ».
- Si la version source est plus ancienne que celle installée (`.sync/manifest.json`), la mise à jour est refusée (sauf `force=true`).
- La copie racine `sync-from-upstream.yml` doit rester identique à `.github/workflows/sync-from-upstream.yml`.

## 🆕 v2.223.0 — Panel Rocket complet (kit 4.87.0)

- Audit du bloc 4.87.0 : `website.rocket.get/save`, `rocket.stats.get`, `rocket.bankroll.get/adjust` étaient déjà conformes (champs `avg_crash`, `real_margin_percent`, `capped_count`, ledger complet, erreur stable `insufficient_bankroll`).
- Valeurs Rocket = points entiers malgré les colonnes `*_eur`. Aucune conversion.
- `BRIDGE_KIT_VERSION = "4.87.0"`. `BRIDGE_CAPABILITIES` inchangé (dérivé des clés de `BRIDGE_ACTIONS`). Aucune migration.

## 🆕 v2.220.0 — Correction du blocage GitHub « Invalid format '0' »

- Le compteur `RESTORED_IMPORTS` écrivait une valeur sur deux lignes dans `$GITHUB_ENV`
  (`grep -c ... || echo 0` : grep affiche `0` **et** sort en échec), ce qui faisait échouer
  l'étape de copie dès la 12ᵉ seconde sur TOUS les remix.
- Le compteur est désormais normalisé en un entier sur une seule ligne avant écriture.
- Règle : ne jamais utiliser `VAR=$(cmd || echo defaut)` avant un `>> $GITHUB_ENV`.

## 🆕 v2.219.0 — Mises à jour fiables (plus d'erreurs de build après sync)

- `src/integrations/supabase/**` est intégralement PROTÉGÉ : jamais écrasé (rsync `--exclude`), jamais supprimé (garde dans la boucle de nettoyage), complété uniquement si un fichier manque (`rsync --ignore-existing`).
  - Corrige `Missing Supabase environment variable(s): SUPABASE_SERVICE_ROLE_KEY` (fichiers générés écrasés) et `Failed to load url ./previewAuthStorage` (fichier généré supprimé).
- Garde-fou « imports cassés » : tout fichier supprimé mais encore importé dans `src/` est restauré depuis `git show HEAD:<fichier>` ; le compteur est exposé via `RESTORED_IMPORTS`.
- Fusion automatique bloquée si `build_ok != true` ou `RESTORED_IMPORTS != 0` : la PR repasse en brouillon, un commentaire et un résumé indiquent la raison.

## 🆕 v2.218.0 — Synchronisation des remix réparée

- Le dépôt source conserve uniquement le workflow émetteur `notify-remixes.yml`.
- Chaque remix doit posséder `.github/workflows/sync-from-upstream.yml` sur sa branche principale ; `REMIX_TARGETS` et `REMIX_DISPATCH_TOKEN` ne servent que dans le dépôt source.
- Chaque remix utilise `UPSTREAM_TOKEN` pour lire le dépôt source privé et pousser sa propre mise à jour.
- L’émetteur contrôle désormais la présence du récepteur avant l’envoi, retente les erreurs temporaires et affiche un bilan par dépôt.
- Le récepteur refuse de copier `main` silencieusement si la liste des versions ne peut pas être lue.
- PMV2 KEY reste sur le contrat de pont `4.86.0` et reçoit le même workflow récepteur. Aucune migration.

## 🆕 v2.217.0 — Cadeaux par déclinaison + menus actifs partout (kit 4.86.0)

- `gifts.search_products` renvoie pour chaque variante `group_id`, `group_name`, `group_sort_order` (plus `variant_groups` en complément) ; `gifts.bootstrap` / `gifts.list` renvoient `group_id` et `group_name` sur le `variant` du cadeau.
- `shop.category.add` ajoute l'id du menu créé au `category_ids` de **tous** les moyens de contact (`telegram_contact_links`), sans doublon et sans toucher aux autres champs. Échec ⇒ le menu est supprimé et une erreur explicite est renvoyée (pas de succès partiel). Réponse : `{ success, category, contacts_updated }`.
- Les sous-menus (`shop.subcategory.add`) ne sont jamais propagés.
- `BRIDGE_KIT_VERSION = "4.86.0"`. Aucune migration.

## 🆕 v2.216.0 — Sauvegardes fiabilisées (kit 4.84.0)


- `backup.settings.update` fait un **UPSERT** de l'unique ligne de réglages (créée si absente — cause des échecs sur les remix neufs), applique une mise à jour **partielle**, relit la ligne et renvoie `{ success, settings }`. Un champ reçu mais non écrit renvoie une erreur explicite.
- Bornes : `frequency_hours` 1..720, `retention_count` 1..365, `drive_folder_name` non vide (sinon « Backups PMv2 »), `media_buckets` = tableau de noms (vide = tous).
- `backup.run.now` est **synchrone** et peut renvoyer `continuing: true` : rappeler **`backup.run.continue({ history_id })`** jusqu'à `continuing` absent/faux. Plus de champ `accepted`.
- Erreurs Google Drive avec codes stables : `drive_not_connected`, `drive_token_expired`, `drive_folder_missing`, `drive_quota_exceeded`, `drive_permission_denied`.
- Watchdog : une exécution sans mise à jour depuis 3 minutes passe en `error`.
- `BRIDGE_KIT_VERSION = "4.84.0"`, `backup.run.continue` déclaré dans `BRIDGE_CAPABILITIES`. Aucune migration.

## 🆕 v2.215.0 — Sauvegardes manuelles réparées + UI mobile (kit 4.83.0)


- `backup.run.now` et `backup.media.run` **attendent désormais le travail** et renvoient le résultat final (plus de tâche de fond, que l'hébergement tuait dès la réponse envoyée). Prévoir un appel long côté client.
- `backup.media.run` renvoie `{ continuing, pending, history_id }`. Tant que `continuing` est vrai, rappeler **`backup.media.continue({ history_id })`** jusqu'à `continuing: false`.
- Les exécutions réellement interrompues sont clôturées après 3 minutes sans mise à jour (au lieu de 10).
- UI : boutons en pleine largeur sur mobile (`grid-cols-1 sm:grid-cols-2`), cartes `p-4 sm:p-5`, marge basse augmentée.
- Aucune migration. Après fusion : **Publier**, puis « Revérifier » dans PMv2 KEY pour charger le kit 4.83.0.

## 🆕 v2.214.0 — Sauvegardes base/médias séparées (kit 4.82.0)

- La sauvegarde automatique et le bouton principal sauvegardent uniquement la base, avec export parallèle et progression regroupée.
- Les médias se sauvegardent uniquement à la demande via `backup.media.run`. Les fichiers identiques déjà indexés sur Drive sont ignorés.
- `backup.media.buckets` liste les dossiers disponibles ; `backup.settings.update` conserve leur sélection dans `media_buckets` (tableau vide = tous).
- Les historiques portent `kind: "db" | "media"`. Appeler `backup.progress.get({ kind: "db" })` et `backup.progress.get({ kind: "media" })` pour afficher deux progressions indépendantes.
- 🗄️ Migration obligatoire : `supabase/migrations/20260915231119_1a24e16b-1781-4fc8-adc0-f4f4cdf5df25.sql`.
- Après fusion : **Publier** dans Lovable, puis cliquer sur **« Revérifier »** dans PMv2 KEY pour charger les capacités du kit 4.82.0.

## 🆕 v2.184.0 — Tâches planifiées auto-réparantes + licence.pmv2.com (kit 4.61.0)

- Les tâches automatiques (sauvegarde de la base, purge des médias du tchat, confirmation des paiements crypto, ticks Discord) se reconfigurent seules sur le domaine du remix : plus aucun redéploiement à demander après une copie.
- Nouveau point d'entrée `/api/public/cron/$job` protégé par un secret propre à chaque boutique (`x-cron-secret`), carte « Tâches planifiées » dans Admin → Outils → Base de données et actions de pont `cron.jobs.list` / `cron.jobs.repair`.
- Panel de licence sur `https://licence.pmv2.com` (repli automatique sur l'ancienne adresse).
- Chiffrement unifié des jetons Telegram/Discord (`iv:ciphertext`), annonces Telegram asynchrones avec anti-doublon, alias d'ID admin et colonnes `username` facultatives.
- Sauvegarde et export couvrant 139 tables via `src/lib/database/backup-tables.ts`.
- Notifications : une seule à la fois, 3 s pour les succès.
- 🗄️ Migration SQL incluse : `20260821110111_*.sql`. Après fusion : **Publier** dans Lovable, cliquer sur **« Réparer les tâches »**, puis **« Revérifier »** dans PMv2 Key.

## 🆕 v2.182.0 — Pont de pilotage 4.57.0 + webhooks Telegram par bot

- Pilotage à distance complet du panel (boutique, services clients, médias, blogs, Discord, outils) et échanges beaucoup plus rapides (actions groupées, cache, réponses conditionnelles).
- Détails de commande enrichis (coordonnées de contact, clés délivrées, articles normalisés) et pièces jointes de tickets fiabilisées.
- Chaque bot Telegram a son propre lien de réception et son propre secret ; le déploiement se fait automatiquement à l'enregistrement du jeton, avec détection de l'adresse réelle de la boutique.
- Correctif remix : plus aucune adresse de boutique codée en dur — la bannière ne disparaît plus au rechargement.
- Aucune migration SQL. Après fusion : **Publier** dans Lovable, puis « Revérifier » dans PMv2 Key.

## 🆕 v2.155.0 — My Licence : webhook et clés d'API dans le panel admin



- Nouvel onglet **My Licence** dans Admin → Website : statut de licence, annonces, URL de webhook de l'installation (copiable) et état des secrets (sans jamais afficher leurs valeurs).
- L'URL du webhook est calculée depuis le **domaine courant** (`https://VOTRE-DOMAINE/api/public/licence`) : correcte pour chaque revendeur, aucun domaine en dur.
- La route `src/routes/api/public/licence.ts` **est bien copiée** par le sync : les exclusions rsync sont ancrées à la racine (`/public/**`) et ne concernent pas `src/routes/api/public/`. Rien à modifier dans les dépôts GitHub des remix.
- Aucune migration SQL, aucune Edge Function nouvelle ou modifiée.

🚀 **Action requise après la sync** : ajouter les secrets `LICENSE_API_KEY` et `LICENSE_WEBHOOK_SECRET` dans le projet, puis coller l'URL de webhook affichée dans My Licence sur la fiche de l'app du panneau de licence.

## 🆕 v2.154.0 — Bannière propre à chaque boutique

- Toute bannière (image ou vidéo) hébergée par le stockage d'un **autre projet** est ignorée, sur tous les domaines (lovable.app comme domaine personnalisé).
- Si une bannière héritée de Plugs Market v2 est encore enregistrée dans un remix, elle est **effacée automatiquement en base** au premier chargement : l'admin téléverse la sienne depuis Admin → Website.
- Aucune migration SQL ni Edge Function : mise à jour 100 % code, fusionnable automatiquement.

## 🆕 v2.153.3 — Fusion forcée : aucune Pull Request à accepter manuellement

**Aucune migration SQL**, **aucune table créée/modifiée**, **aucune fonction Cloud ajoutée ou supprimée**.

- La PR n'est plus jamais créée en brouillon et est repassée en « prête » avant fusion.
- Build, test de fumée et `risk` n'empêchent plus la fusion : ils sont seulement rapportés.
- La sécurité repose sur la publication manuelle dans Lovable.

⚠️ Copier une dernière fois le workflow **2.153.3** sur `main` de chaque remix, puis relancer la notification source.

## 🆕 v2.153.2 — Fusion automatique persistante + réparation MCP non bloquante

**Aucune migration SQL**, **aucune table créée/modifiée**, **aucune fonction Cloud ajoutée ou supprimée**.

- Un manifeste MCP hérité d'une autre boutique est maintenant **supprimé puis régénéré automatiquement** pendant le build. Ce cas ne bloque plus WORLD DISPENSARY ni les remix partis d'une ancienne version.
- La fusion attend le calcul GitHub et les contrôles de la PR, puis retente automatiquement la fusion standard avant le recours administrateur.
- Si GitHub refuse réellement la fusion, le workflow est rouge et explique la cause : il ne présente plus un faux succès vert avec une PR encore ouverte.
- La synchronisation est **cumulative** : elle copie l'état complet de la cible et accepte tout remix en **v2.147.0 ou ultérieure**, notamment 2.151.0 et 2.152.0.

⚠️ Copier une dernière fois le workflow **2.153.2** sur `main` de chaque remix, puis relancer la notification source. Après cette étape, aucune fusion manuelle ne doit être nécessaire pour une version `risk: normal` dont les tests passent.

## 🆕 v2.153.1 — Correctif de la copie du code source (workflow)

**Aucune migration SQL**, **aucune table créée/modifiée**, **aucune fonction Cloud ajoutée ou supprimée**.

- L'étape « Copier le code source » contenait une **ligne vide au milieu de la commande `rsync`** : la commande était coupée, la copie n'avait jamais lieu et le job s'arrêtait sur `rsync error: syntax or usage error (code 1)` → `exit code 1`.
- Correction dans `sync-from-upstream.yml` et `.github/workflows/sync-from-upstream`.
- **Nouveau garde-fou** : si `package.json` est absent après la copie, le workflow s'arrête tout de suite avec un message explicite.

⚠️ **Avant de relancer la notification** : chaque remix doit recevoir la version **2.153.1** de `.github/workflows/sync-from-upstream.yml` sur `main` (le workflow exécuté est celui déjà présent sur le remix).

## 🆕 v2.153.0 — Fusion réellement automatique + identité MCP par boutique


**Aucune migration SQL**, **aucune table créée/modifiée**, **aucune fonction Cloud ajoutée ou supprimée**.

- `.sync/manifest.json` repasse en `risk: normal` → **fusion automatique** (plus de PR à valider à la main).
- Le catalogue MCP (`.lovable/mcp/**`) et le bundle `supabase/functions/mcp/index.ts` **ne sont plus copiés** : chaque remix garde son identité (fin de l'erreur « Publishing failed »).
- L'émetteur OAuth du serveur MCP est **calculé depuis l'environnement** (plus aucune référence de projet en dur).
- Nouveau **contrôle bloquant** : si le catalogue MCP ne correspond pas au projet du remix, la livraison s'arrête.

⚠️ **Avant de lancer la notification** : chaque remix doit d'abord recevoir la version 2.153.0 de `.github/workflows/sync-from-upstream.yml` (le workflow qui s'exécute est celui déjà présent sur `main` du remix).



## 🆕 v2.152.0 — Socle serveur réparé + livraison vérifiée avant fusion

**Aucune migration SQL**, **aucune table créée/modifiée**, **aucune fonction Cloud ajoutée ou supprimée** (`supabase/config.toml` inchangé).

Fichiers : `src/start.ts` (nouveau), `src/lib/ssr-storage-shim.ts` (nouveau), `src/components/DefaultRouteError.tsx` (nouveau), `src/server.ts`, `vite.config.ts`, `src/router.tsx`, `src/routes/__root.tsx`, `src/routes/index/index.tsx`, `src/components/QueryPersistence.tsx`, `package.json`, `sync-from-upstream.yml`, `.sync/manifest.json`.

### Ce que ça corrige

Le point d'entrée serveur maison n'était pas déclaré au build : ni le substitut de stockage local, ni la capture d'erreurs, ni les réglages globaux (`src/start.ts` était **absent**) n'étaient actifs. Résultat sur certains remix après la 2.151.0 : **erreurs 500 sur toutes les pages**. Cette version rétablit le socle, ajoute un écran d'erreur et un 404 lisibles, sort les modules navigateur du rendu serveur, transforme `/index` en redirection permanente vers `/` et remet les versions du framework en cohérence.

### Nouveaux garde-fous de synchronisation

- Les fichiers du socle serveur (`src/server.ts`, `src/start.ts`, `src/lib/ssr-storage-shim.ts`, `src/lib/error-page.ts`, `src/lib/error-capture.ts`) sont contrôlés à la copie.
- Le workflow refuse une livraison dont le point d'entrée serveur n'est pas déclaré dans `vite.config.ts`.
- **Test de fumée** : l'artefact de production est réellement démarré et `/`, `/cart`, `/banned`, `/robots.txt` doivent répondre. Une page en erreur ⇒ **pas de fusion automatique**, PR laissée en brouillon.

⚠️ Version marquée **sensible** dans `.sync/manifest.json` : fusion manuelle, puis republier l'app.

---

## v2.151.0 — Synchronisation automatique (plus aucune action manuelle sauf « Publier »)


**Aucune migration SQL**, **aucune table créée/modifiée**, **aucune fonction Cloud ajoutée ou supprimée** (`supabase/config.toml` inchangé).

Fichiers : `notify-remixes.yml` (nouveau, côté **source**), `.sync/manifest.json` (nouveau, côté **source**), `sync-from-upstream.yml` (mis à jour, côté **remix**), `src/components/AdminSyncTemplate.tsx`.

### Le flux

1. Un tag `v*` est poussé sur la source → `notify-remixes.yml` prévient tous les remix listés dans `REMIX_TARGETS` (`repository_dispatch`).
2. Le remix résout la version, la compare à `.sync-version` et ignore une version déjà absorbée.
3. Il lit `.sync/manifest.json` de la source pour connaître le niveau de risque.
4. Copie du code (fichiers protégés du remix toujours exclus) → `bun run build` → **test de fumée sur l'app compilée**.
5. Build vert + test de fumée vert + risque normal + pas de conflit → **fusion automatique sur `main`**.
6. `SUPABASE_DB_URL` présent → **migrations SQL appliquées automatiquement**.
7. **Récapitulatif** affiché dans l'onglet Actions du remix (résumé du run). Seul geste restant : **cliquer sur Publier dans Lovable**.

Filet de sécurité : vérification programmée toutes les 6 h, et lancement manuel toujours possible.

### 🔐 Secrets (une seule fois)

| Repo | Secret | Rôle |
| --- | --- | --- |
| Remix | `UPSTREAM_TOKEN` | **Obligatoire** — PAT classique scope `repo`, accès source + remix |
| Remix | `SUPABASE_DB_URL` | Optionnel — active l'application automatique des migrations SQL |
| Source | `REMIX_DISPATCH_TOKEN` | PAT scope `repo` autorisé à notifier les remix |
 | Source | `REMIX_TARGETS` | Liste des 14 dépôts ci-dessous, un par ligne |

Valeur à coller dans le secret `REMIX_TARGETS` du repo source :

```text
Plugs-Market/lvk13
Plugs-Market/deliplug
Plugs-Market/farmzapp
Plugs-Market/ffsunlight
Plugs-Market/cookiesruntzxdryhcentre51
Plugs-Market/dannaca
Plugs-Market/socialclub76
Plugs-Market/iceterps
Plugs-Market/murakamiworldz
Plugs-Market/luffyshop
Plugs-Market/hazz33
Plugs-Market/wwdispensary
Plugs-Market/thewizardicehash
Plugs-Market/thebabylone
```

### 🛡️ Garde-fous

Aucun secret n'est transporté entre dépôts. Une version marquée **sensible** dans le manifeste, un build rouge, un **test de fumée rouge** (page en erreur sur l'app compilée) ou un conflit ⇒ **pas de fusion** : une PR en brouillon reste à relire. Le branding, le SEO, les bannières et la config Cloud du remix ne sont jamais écrasés.

Republier l'app après merge.

---

## 🆕 v2.150.0 — Outil SEO & ANTI-SEO (Admin › Website › SEO)

**1 migration SQL à appliquer** : `supabase/migrations/20260809190056_*.sql` → crée `public.seo_settings` (ligne unique, RLS **deny all**, accessible uniquement côté serveur via `service_role`, trigger `updated_at`).
**Aucune fonction Cloud ajoutée ou supprimée** (`supabase/config.toml` inchangé). Nouvelles routes applicatives livrées par la copie de code : `src/routes/robots[.]txt.ts` et `src/routes/sitemap[.]xml.ts` (robots.txt + sitemap dynamiques), plus l'injection des balises SEO dans `src/routes/__root.tsx`.

Contenu : configuration complète du référencement depuis le panel admin (titre, modèle de titre, description, og:image, canonique, JSON-LD, jetons de vérification, sitemap sélectif), **mode discret** (noindex/nofollow/noarchive + blocage robots.txt avec exceptions), blocage des robots d'IA / d'aspiration / sociaux, et aperçu en temps réel du rendu servi.

### ⚠️ Les valeurs SEO sont propres à CHAQUE remix

La sync transporte **uniquement le code** (outil d'édition, validation, robots/sitemap dynamiques). Elle ne transporte **jamais** les valeurs : la migration amorce la ligne avec des champs **vides** (`INSERT ... (id) VALUES (1) ON CONFLICT DO NOTHING`), et un champ vide retombe sur `src/config/site-seo.ts` — fichier **protégé**, jamais écrasé. Après merge, chaque boutique règle son SEO dans **Admin › Website › SEO**.

### 🔒 Sécurité

Écriture réservée aux admins (`requireAdmin` côté serveur) · URL restreintes à `http(s)` (`javascript:` / `data:` rejetés) · jetons de vérification en charset strict · `og:type` et aperçu d'image en listes fermées · `robots_extra` filtré ligne par ligne (directives connues, 40 lignes max) · métas nettoyées et JSON-LD échappé (anti-XSS) · audit de chaque enregistrement dans `mcp_audit_log`.

### ✅ Aucun impact sur les APIs

Le mode discret est **purement déclaratif** (robots.txt + balises) : aucun filtrage par User-Agent, aucune route bloquée. `/api/`, `/.well-known/`, `/sw.js` et `/manifest` restent toujours autorisés — **MCP, API Reseller et webhooks (Telegram, Discord, PayPal, crypto) ne sont jamais impactés**.

Republier l'app après merge.

---

## 🆕 v2.149.0 — Tchat, médias Cloud, avatars Telegram, tickets & scroll admin

**Aucune migration SQL**, **aucune table créée/modifiée**, **aucune fonction Cloud ajoutée ou supprimée** (`supabase/config.toml` inchangé).
Nouvelle route serveur applicative `src/routes/api/public/tg-avatar.ts` (relais des photos de profil Telegram) : livrée par la copie de code, rien à configurer.
Contenu : actions du tchat de groupe réparées (répondre / modifier / supprimer), suppression **physique** des médias du tchat dans le Storage, avatars Telegram servis en direct depuis Telegram (plus de copie dans le bucket), blocage de la création de ticket sur commande annulée (UI + serveur), conservation des cadeaux lors d'une modification de prix/déclinaisons, et restauration de la position de scroll (listes produits, commandes, tickets, tickets Telegram).
**Correctif ajouté à v2.149.0** : au retour d'un ticket ou d'une commande, l'identifiant de l'élément visité est conservé et sa carte exacte est recentrée après le rendu, même lorsque les hauteurs de la liste changent. Cela remplace le retour approximatif en haut ou à une position de scroll obsolète et couvre aussi le scroll interne du panel admin.
Opération data optionnelle après merge : remettre à `NULL` les `avatar_url` pointant vers `tg-avatars/` dans `app_users`.
Republier l'app après merge.

---

## 🆕 v2.148.1 — Correctif webview (plantages / aperçu figé)

Aucune migration SQL, aucune fonction Cloud. Le SDK `telegram-web-app.js` n'est chargé que dans un vrai contexte Telegram (hors Telegram il parasitait la fenêtre parente : webview Lovable, iframe → plantages et aperçus figés) et le Service Worker ne met plus en cache que les fichiers de build à empreinte (`pm-assets-v2`). Republier l'app après merge.

---

## v2.148.0 — Bannière, branding remix, API Reseller

Aucune migration SQL, aucune fonction Cloud ajoutée ou supprimée. Le workflow ne transfère plus **aucun** fichier `public/defaults/` (hero banner du remix préservée), `src/config/site-seo.ts` est **créé uniquement s'il manque** (corrige l'échec `bun run build` en CI), et l'erreur « Invalid redirect value » de l'API Reseller est corrigée. Republier l'app après merge.

---

## 🚨 Remix encore sous Vite Classic (≤ v2.146.x) → v2.147.0

Aucune étape manuelle préalable : lance simplement le workflow `sync-from-upstream.yml` (version à jour) avec `main` ou le tag `v2.150.0`. Il détecte le socle Classic et effectue **toute la migration en une seule PR** :

- suppression du socle Vite Classic (`index.html`, `tailwind.config.ts`, `postcss.config.js`, `tsconfig.app.json`, `tsconfig.node.json`, `wrangler.jsonc`, `vitest.config.ts`, `src/main.tsx`, `src/App.tsx`, `src/App.css`, `src/index.css`, `src/vite-env.d.ts`, `src/test/`) et des lockfiles périmés ;
- reprise automatique du **thème du remix** : les variables CSS de l'ancien `src/index.css` sont réinjectées dans le nouveau `src/styles.css` (Tailwind v4), avec sauvegarde brute dans `src/legacy-theme.css.bak` ;
- suppression des fichiers `src/` disparus côté source (anciennes pages React Router, clients d'edge functions) qui casseraient le build ;
- garde-fou bloquant si `.lovable/project.json` ne déclare pas le socle TanStack ou si une route/module critique manque ;
- vérification `bun install` + `bun run build` en CI — **PR créée en brouillon si le build échoue**.

Après merge : appliquer les migrations SQL, **republier l'app**, vérifier `NAME_DOMAINE`, ré-enregistrer les tokens Telegram, mettre à jour Discord / PayPal / callbacks revendeurs, puis contrôler le rendu du thème.

---


## 🥇 MÉTHODE 1 — Sync GitHub (RECOMMANDÉE, 100 % fidèle)

Une seule mise en place puis chaque sync = 2 commandes git. Aucun risque que l'IA paraphrase ou oublie un fichier.

### Setup (une seule fois)

1. **Côté source (ce projet Plugs Market v2)** :
   - ✅ Tags déjà créés : `v2.88.0` → `v2.227.0` (dernière version : **v2.227.0** — le kit d'intégration du panel admin arrive complet : ses migrations `drizzle/migrations/*.sql` sont appliquées automatiquement, contrôle d'intégrité des 6 fichiers du kit avant fusion, vérification de la version du kit après fusion).
   - ℹ️ Pour que le schéma du kit s'applique tout seul, chaque dépôt remix doit posséder le secret GitHub `SUPABASE_DB_URL` (à créer une seule fois). Sans lui, la sync reste fonctionnelle mais le récapitulatif signale la boutique « kit incomplet » avec la liste exacte des fichiers à appliquer.
   - À chaque **nouvelle version future**, créer un tag sur le commit de cette version :
     ```bash
     git tag -a v2.144.0 -m "Nouvelle feature X"
     git push --tags
     ```
   - ⚠️ Un tag ne déclenche plus aucune diffusion : l'envoi aux remix est **manuel uniquement** (Actions → « notify-remixes » → Run workflow, avec la version à propager).

2. **Côté chaque remix** :
   - Plus (+) → **GitHub → Connect project** → créer son propre repo (ex. `mon-remix-shop`).
   - En local, ajouter le repo source comme `upstream` :
     ```bash
     git clone https://github.com/<toi>/mon-remix-shop.git
     cd mon-remix-shop
     git remote add upstream https://github.com/<toi>/plugs-market-v2.git
     git fetch upstream --tags
     ```

### Sync d'une nouvelle version (workflow récurrent)

Côté remix, en local :

```bash
git fetch upstream --tags

# Option A — version unique (toujours safe)
git cherry-pick v2.144.0

# Option B — plage de versions (fonctionne seulement si les tags
# pointent vers des commits DISTINCTS, c.-à-d. pour les versions
# taguées APRÈS la mise en place de ce système)
git cherry-pick v2.143.0^..v2.144.0
```

> **Pour l'historique existant (v2.88.0 → v2.92.1)** : les 7 premiers tags pointent vers le même commit consolidé. Utilise plutôt la **méthode chat IA** (cf. §2) ou compare manuellement avec `git diff upstream/main -- src/` pour synchroniser un remix qui n'a pas encore ces versions.

En cas de conflit sur fichiers PROTÉGÉS :
```bash
git checkout --ours -- src/data/products.ts src/index.css public/ src/assets/
git add -A && git cherry-pick --continue
```

Push GitHub → Lovable Cloud du remix sync automatiquement.
- ✅ Frontend `src/**`
- ✅ Edge functions `supabase/functions/**` (redéploiement forcé via marqueur `.lovable-redeploy` généré par `sync-from-upstream.yml`)
- ✅ Migrations SQL `supabase/migrations/**` : les fichiers sont copiés dans la PR, puis le workflow GitHub lance automatiquement `apply-migrations` après merge sur `main` si le secret GitHub `SUPABASE_DB_URL` existe dans le repo remix. À configurer une seule fois par repo remix.
- ✅ `supabase/config.toml` (déclarations de fonctions, `verify_jwt`)
- ✅ Templates `.github/workflows-template-for-remix/**` dont `deploy-edge-functions.yml` pour backend Supabase externe

### Ce que GitHub NE sync PAS (à faire manuellement après push)

Pour chaque entrée consolidée, ouvrir le bloc `🚀 DÉPLOIEMENT REQUIS` de `src/data/changelogs.ts` et appliquer côté remix :

1. **Secrets** (Cloud → Secrets du remix) — ex. `TELEGRAM_BOT_TOKEN`, `AES_ENCRYPTION_KEY`, BTCPay/ETH/LTC, etc.
2. **Buckets storage** s'ils n'existent pas déjà (Cloud → Storage).
3. **Données métier** (catalogue, comptes admin, FAQ, méthodes de livraison) — propres au remix.

---

## 🥈 MÉTHODE 2 — Sync via chat IA (fallback si pas de GitHub)

```
@Plugs Market v2

Synchronise mon projet avec les dernières mises à jour de Plugs Market v2.
1. Lis src/data/changelogs.ts des deux côtés.
2. Identifie les entrées plus récentes que ma version actuelle.
3. Pour CHAQUE entrée, applique selon son `scope` :
   - "safe-remix"       → copie tous les files.created/modified, supprime files.deleted, rejoue les migrations SQL
   - "requires-config"  → idem, PUIS liste-moi les secrets/config à mettre à jour manuellement
   - "breaking"         → STOP, demande-moi confirmation avant d'appliquer
   - "source-only"      → IGNORE, ne copie rien
4. Respecte la liste des fichiers PROTÉGÉS ci-dessous (jamais à écraser).
5. Rejoue les migrations SQL listées dans files.created (supabase/migrations/*).
6. Applique le bloc "🚀 DÉPLOIEMENT REQUIS" de chaque entrée consolidée (edge functions à redéployer, migrations, config.toml, secrets, buckets).
7. Mets à jour src/data/changelogs.ts du remix pour refléter la nouvelle version.
```

---

## 🚫 Fichiers PROTÉGÉS (ne jamais écraser depuis le source)

Ces fichiers contiennent le branding ou les données propres au remix :

- `src/data/products.ts` — catalogue de démo / produits spécifiques
- `src/config/site-seo.ts` — **titre, description et image de partage (og:image / twitter:image) du remix**
- Table `seo_settings` (données) — **réglages SEO/ANTI-SEO propres au remix : jamais transférés, seule la structure et le code le sont**
- `public/defaults/` — **hero banner par défaut (image + vidéo) du remix**
- `src/index.css` *(uniquement la palette `--primary`, `--accent`, gradients du remix)*
- `tailwind.config.ts` *(si la palette diffère)*
- `index.html` *(title, meta description, favicon)*
- `public/` (logos, favicons, OG images, robots.txt, placeholders)
- `src/assets/` (images de branding)
- `supabase/config.toml` *(project_id différent — auto-géré par Lovable Cloud)*

## 🔒 Fichiers auto-générés (ne JAMAIS copier)

- `src/integrations/supabase/client.ts`
- `src/integrations/supabase/types.ts`
- `.env`

Ces fichiers sont régénérés automatiquement par Lovable Cloud sur le remix.

## 🧪 Validation anti-remix incomplet

Le workflow `sync-from-upstream.yml` vérifie maintenant que les fonctions critiques existent (`admin-telegram`, `admin-discord`, `discord-verify`, `telegram-webhook`, `admin-api-credentials`, `cart-api`, `track-ip`, auth, etc.) et génère un fichier `supabase/functions/<name>/.lovable-redeploy` dans chaque fonction copiée.

Objectif : éviter les remixes où le panel admin existe mais où l'enregistrement des tokens Telegram/Discord/API échoue car la fonction backend n'a jamais été redéployée.

---

## ✅ Toujours safe à copier

- `src/components/**` (sauf composants liés au branding listés au-dessus)
- `src/hooks/**`
- `src/pages/**`
- `src/lib/**`
- `supabase/functions/**` (edge functions — le workflow ajoute `.lovable-redeploy` dans chaque fonction pour forcer le redéploiement)
- `supabase/migrations/**` (rejouer dans l'ordre via `supabase--migration`)

---

## 🏷️ Sémantique du champ `scope`

| Scope             | Signification                                                                 | Action remix                                  |
|-------------------|-------------------------------------------------------------------------------|-----------------------------------------------|
| `safe-remix`      | Sécurité, refacto, UI générique, fix de bug — sans impact config              | Application automatique                       |
| `requires-config` | Nouvelle feature qui demande un secret, un token, ou une config admin         | Application + checklist post-déploiement      |
| `breaking`        | Schéma DB non rétro-compatible, suppression d'API publique, gros refacto      | Confirmation explicite avant application      |
| `source-only`     | Spécifique à Plugs Market v2 (branding, produits, contenu métier)             | **Ignorer** — ne pas migrer                   |

Si le champ `scope` est absent → considérer comme `safe-remix` par défaut.

---

## 🔢 Versionnage (semver)

- **patch** (`2.71.2 → 2.71.3`) : fix de bug ou sécurité — toujours `safe-remix`
- **minor** (`2.71.2 → 2.72.0`) : nouvelle feature — souvent `requires-config`
- **major** (`2.x → 3.0.0`) : breaking change — toujours `breaking`

---

## ⚙️ Secrets et config par remix (checklist manuelle)

Après une sync `requires-config`, vérifier que ces secrets existent côté remix :

- `AES_ENCRYPTION_KEY` — obligatoire pour sessions, tokens bot Telegram/Discord et clés API chiffrées
- `TELEGRAM_BOT_TOKEN` — token du bot Telegram du remix (fallback/env ; préférer la sauvegarde DB via panel admin)
- `TENOR_API_KEY` — clé Tenor pour les GIFs (partageable)
- `LOVABLE_API_KEY` — auto-fourni si Lovable AI utilisé
- Clés BTCPay / ETH / LTC wallets — propres à chaque remix
- Webhooks plugins — URLs propres à chaque remix

Et ces configs admin (panel) :
- Compte admin principal du remix
- Message de bienvenue Telegram
- Méthodes de livraison, coupons, FAQ
- Thème (couleurs, logo)

---

## 📦 Ordre d'application d'un batch de versions

Lors d'une sync multi-versions (ex: remix à v2.65 → source à v2.71.2), appliquer **dans l'ordre chronologique** (du plus ancien au plus récent), une version à la fois :

1. Exécuter les migrations SQL de la version N
2. Copier les fichiers frontend de la version N
3. Vérifier que le build passe
4. Passer à la version N+1

Cela évite les conflits SQL (table créée puis modifiée en deux versions séparées).


## v2.250.0 — kit 4.94.5 : résilience clé serveur

Si une boutique affiche « SUPABASE_SERVICE_ROLE_KEY manquante » après une synchronisation, republiez-la ou demandez à Lovable de reconnecter la base. Aucune donnée n'est perdue ; la vitrine reste affichée en attendant.
