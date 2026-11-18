# Changelog

Toutes les modifications notables de ce projet seront documentées ici.

Le format est basé sur [Keep a Changelog](https://keepachangelog.com/fr/1.0.0/).

> Note : les versions 2.88.0 → 2.92.4 ont été consolidées par thème pour faciliter la synchronisation cross-remix. Les itérations intermédiaires devenues obsolètes (ex. invitations Telegram 24h remplacées par Mini App 5min, hot-swap blob remplacé par choix unique au mount) ne sont pas reprises.

---

## [2.283.0] - 2026-11-18

### Corrigé
- Kit 4.136.0 : Tout retirer ETH/Base fiable — fournisseurs réseau vérifiés, frais exacts, 1 centime conservé, adresses sous leurs frais signalées.

## [2.282.0] - 2026-11-18

### Corrigé
- Kit 4.135.1 : lectures de soldes ETH/Base par lots de cinq, délai de quatre secondes par appel et trois fournisseurs maximum par adresse.
- Estimation limitée à vingt secondes ; sources partielles ordonnées par indices de soldes mémorisés, mais montants et frais toujours relus en direct.
- Arrêt dès que les fonds relus couvrent le montant partiel et les frais ; « Tout retirer » refusé si une adresse reste illisible, erreur indiquant le réseau et le nombre d’adresses non lues.
- Aucune nouvelle capacité ni migration SQL ; confirmations, historique et arrêt sur soumission incertaine conservés. Aucun retrait réel, publication ou diffusion ; contrôle réel des 18 EUR/26 adresses dans PMV2 KEY restant à effectuer.

---

## [2.281.0] - 2026-11-07

### Modifié
- Kit d’intégration 4.135.0 : manifeste et version annoncée au handshake/heartbeat alignés pour PMV2 KEY.
- Références SQL régénérées depuis la structure actuelle : tables, colonnes, fonctions, index, règles d’accès et déclencheurs.
- Inventaire des migrations inchangé et ordre exact vérifié par test ; migration additive 0040 incluse.
- Après réception manuelle et republication : revérifier la liaison, auditer le schéma et poursuivre installation/réparation par lots. Les écarts de types restent signalés sans conversion automatique et les objets existants ne sont pas réécrits par le réparateur.
- Aucune diffusion, publication ou modification des données effectuée ; parcours réel dans PMV2 KEY non vérifié.

---

## [2.280.0] - 2026-11-07

### Corrigé
- Kit 4.131.0 : sélection explicite Ethereum/Base, adresses de factures historiques incluses, soldes inconnus distincts de zéro et caches séparés.
- Retrait partiel exact en bigint via les deux actions existantes ; frais par source, contrôle réseau/destination et arrêt sur soumission incertaine.
- Récupération par index protégée par mot de passe ; réponses wallet sans cache partagé ni empreinte de contenu secret. Confirmation PMV2 KEY réservée aux retraits signés.
- Migration additive 0040 : confirmation ETH verrouillée et protection contre régression, expiration/annulation concurrentes et faux nouveau paiement de commande.
- Aucun wallet régénéré, transfert, crédit métier, publication ou diffusion effectué. Implémentation exacte FF SUNLIGHT inaccessible ; validation Base réelle et interface PMV2 KEY non effectuées.

---

## [2.279.0] - 2026-11-01

### Corrigé
- Kit 4.129.0 : Pull In Discord. `pull_create_job` et `pull_resume_job` répondent sans traiter de membre (le panel coupait à 10 s et figeait la tâche) ; `pull_start_runner` exécute une tranche de 20 s sous verrou `automation_lease_claim`. Prise en compte de `target_guild_id`, `delay_seconds`, `target=absent`, `role_ids`. Présence vérifiée 4 par 4 (404 seul = absent, compteur `unknown`). Bannis exclus, tâches sans activité depuis 2 min mises en pause.

---

## [2.278.1] - 2026-10-24

### Corrigé
- Kit 4.128.1 : ajout de l’action signée `cron.logs.compact`, absente du kit 4.128.0 malgré la fonction de compactage déjà installée. Renvoie les tailles avant/après et distingue un schéma manquant, des journaux occupés et un échec réel. Migration 0039 : délai ciblé de 60 s pour cette fonction et attente de verrou limitée à 5 s.

---

## [2.185.0] - 2026-09-05

### Ajouté
- **Joueurs fictifs d'ambiance pour Rocket** : bots dynamiques qui complètent les parties pour toujours afficher entre 5 et 15 joueurs lorsqu'il manque de monde. Nouvelle table `rocket_bot_bets` isolée (pas de lien avec `app_users`, pas d'impact sur la cagnotte), réglages dans `site_settings` (`rocket_bots_enabled`, `rocket_bots_min`, `rocket_bots_max`, `rocket_bots_min_bet_eur`, `rocket_bots_max_bet_eur`), générateur pseudo-aléatoire déterministe par manche, résolution des gains fictifs sans toucher au bankroll réel. Les bots apparaissent dans la liste de la manche et les gros gains publics, mais jamais dans les statistiques admin/personnelles ni dans l'historique réel.
- **Panneau admin** : section « Joueurs fictifs d'ambiance » dans Website → Mini-jeu Rocket pour activer/désactiver, régler le nombre et les mises des bots.
- **Pont de pilotage** : les réglages bot (`website.rocket.get` / `website.rocket.save`) sont synchronisables avec PMv2 Key.

---

## [2.184.0] - 2026-08-23

### Ajouté
- **Tâches planifiées auto-réparantes (kit 4.60.0)** : table `app_cron_config`, fonctions SQL `ensure_app_cron_jobs()` / `app_cron_jobs_status()`, helper `src/lib/cron/cron.server.ts` (détection de l'adresse réelle du site), endpoint unifié `/api/public/cron/$job` protégé par un secret propre à chaque remix (`x-cron-secret`), actions de pont `cron.jobs.list` et `cron.jobs.repair`, carte « Tâches planifiées » avec bouton « Réparer les tâches » dans Admin → Outils → Base de données. Après un remix, la sauvegarde automatique et les autres tâches se reprogramment seules sur le bon domaine.

### Modifié
- **Licences** : le panel bascule sur `https://licence.pmv2.com`, avec repli automatique sur l'ancienne adresse (`src/lib/license.server.ts`). Zone DNS `pmv2.com` déléguée à un DNS privé, serveurs de noms de l'ancien registrar supprimés.
- **Telegram / Discord** : chiffrement unifié des jetons au format `iv:ciphertext` (`telegram-admin.server.ts`, `discord-admin.server.ts`) pour une compatibilité totale avec PMv2 Key ; alias d'identifiant administrateur ; colonnes `username` facultatives selon le schéma du remix ; invitations Mini App fiabilisées.
- **Annonces Telegram (kit 4.57.1)** : diffusion asynchrone (`waitUntil`), verrou anti-doublon, déduplication par `chat_id` et reprise idempotente.
- **Notifications** : une seule notification visible à la fois, durée réduite à 3 s pour les succès, positionnement qui ne masque plus les actions en bas d'écran.
- **Sauvegardes** : registre unique `src/lib/database/backup-tables.ts` (139 tables au lieu de 37), ordre d'import basé sur les clés étrangères, purge compatible avec les tables sans colonne `id`.
- **Synchronisation des remix** : `.sync/manifest.json` en 2.184.0 (migration cron listée, actions post-fusion), guide `REMIX_SYNC.md` et workflows `sync-from-upstream.yml` / `notify-remixes.yml` alignés sur le kit 4.61.0.

## [2.180.0] - 2026-08-13

### Optimisé
- Pont de pilotage 4.53.0 — optimisation généralisée à **toutes** les actions du kit (et non plus aux seuls appels Discord) : politique de cache universelle résolue automatiquement d'après le nom de l'action (lectures `*.bootstrap`, `*.list`, `*.get`, `*.messages`… mises en cache 8–45 s selon le domaine ; toute action mutante invalide immédiatement son domaine ; `*.refresh` et `no_cache: true` contournent le cache), réponses conditionnelles par ETag (`if_none_match` → `{ ok: true, unchanged: true }`, ~50 octets au lieu de plusieurs dizaines de Ko), batch porté de 20 à 40 appels avec ETag et état de cache par appel, secours « stale-if-error » sur les lectures, pagination optionnelle des transcripts Discord (`limit`/`offset`), entêtes `x-bridge-cache` / `x-bridge-etag` et nouvelle action de diagnostic `bridge.metrics` (actions les plus lentes, taux de cache).

## [2.179.0] - 2026-08-13


### Optimisé
- Pont de pilotage 4.52.0 — performances : nouvelle action `batch` (jusqu'à 20 actions exécutées en parallèle dans un seul aller-retour signé, résultats indexés par clé), handshake incrémental (`schema_hash` : le schéma complet n'est renvoyé que s'il a changé), cache serveur court sur les métadonnées Discord (serveurs, rôles, salons, catégories) avec purge automatique après toute action mutante, mise en cache 45 s du calcul statistiques (`stats.full.refresh` force le recalcul), clé HMAC importée une seule fois par isolat et entête `x-bridge-ms` sur chaque réponse. Nouvelle action `bridge.cache.flush`.

## [2.178.0] - 2026-08-13

### Ajouté
- Pont de pilotage 4.51.0 : bloc « Statistiques » — `stats.full.bootstrap` et `stats.full.refresh` renvoient en un seul appel l'intégralité de l'écran Outils / Statistiques (utilisateurs + séries mensuelles, commandes par statut et revenus mensuels, catalogue, Telegram, tickets, avis, divers) avec les libellés FR des statuts et l'horodatage du calcul, sans donnée nominative.

## [2.177.0] - 2026-08-13

### Ajouté
- Pont de pilotage 4.50.0 : bloc « Tickets Discord » — `discord.tickets.bootstrap` (panneaux enrichis + archives + compteurs ouverts/fermés/erreurs + valeurs par défaut et limites), `discord.ticket.panel.editor.bootstrap` (panneau, salons, catégories, rôles assignables et styles de boutons en un appel), `discord.ticket.panel.save` (panneau + boutons normalisés et validés, publication optionnelle), `discord.ticket.panel.publish`, `discord.ticket.panel.delete`, `discord.ticket.transcript.bootstrap` (messages normalisés, images/fichiers séparés), `discord.ticket.transcript.sync` et `discord.ticket.transcript.export` pour porter l'écran Outils / Bot Discord / Tickets vers les remix.

## [2.176.0] - 2026-08-13

### Ajouté
- Pont de pilotage 4.49.0 : bloc « Annonces Discord » — `discord.announcements.bootstrap` (annonces + serveurs + compteurs brouillons/programmées/en pause/erreurs), `discord.announcement.editor.bootstrap` (annonce, salons, rôles assignables, actions de boutons déjà fusionnées, limites Discord), `discord.announcement.channels`, `discord.announcement.save` (annonce + actions de boutons + envoi immédiat en un appel, avec validation des limites), `discord.announcement.image.upload` (upload base64 serveur-à-serveur) et `discord.announcement.media.list` (bibliothèque média images) pour porter l'écran Outils / Bot Discord / Annonces vers les remix.

## [2.175.0] - 2026-08-13

### Ajouté
- Pont de pilotage 4.48.0 : bootstraps agrégés `discord.guilds.bootstrap`, `discord.guild.bootstrap`, `discord.guild.automod.bootstrap` et `discord.guild.community.bootstrap` pour l'écran Outils / Bot Discord / Serveurs des remix.

## [2.174.0] - 2026-08-13

### Ajouté
- **Kit de contrôle à distance 4.47.0** — bloc `discord.users.*` du pont de pilotage : `discord.users.bootstrap` (serveurs du bot + liens de vérification avec `public_url` et compteurs succès/échecs + utilisateurs vérifiés enrichis + compteurs + état OAuth), `discord.users.presence.refresh` (présence des membres à la demande) et `discord.users.export` (export JSON des vérifiés).
- Les remix peuvent reconstruire l'écran Admin → Outils → **Bot Discord → Utilisateurs** en un seul appel, sans exposer les jetons Discord ni les refresh tokens.

## [2.173.0] - 2026-08-13

### Ajouté
- **Kit de contrôle à distance 4.46.0** — bloc `mcp.*` du pont de pilotage (`src/lib/panel-bridge-actions.server.ts`) : `mcp.bootstrap`, `mcp.status.refresh`, `mcp.oauth_admin.add`, `mcp.oauth_admin.remove`, `mcp.tool.set_enabled`, `mcp.tools.set_enabled`.
- Les remix peuvent reconstruire l'écran Admin → Outils → **Serveur MCP** (statut OAuth 2.1, endpoint privé, comptes OAuth admin, activation/coupure des outils par groupe) sans dupliquer la logique : le pont relaie `handleMcpConfig` et n'expose ni secret OAuth ni jeton.

## [2.172.0] - 2026-08-13

### Ajouté
- **Kit de contrôle à distance 4.45.0** — confort pour l'écran Admin → Outils → **Base de données** : `database.stats.get` (nombre de tables, total de lignes, plus grosses tables, dernière sauvegarde) et `backup.history.list` (historique Google Drive seul, sans recharger les réglages).

## [2.171.0] - 2026-08-13

### Ajouté
- **Kit de contrôle à distance 4.44.0** — bloc `apikeys.*` du pont de pilotage (`src/lib/panel-bridge-actions.server.ts`) : `apikeys.bootstrap`, `apikeys.set`, `apikeys.delete`, `apikeys.test`, `apikeys.import_from_env`.
- Les remix peuvent reconstruire l'écran Admin → Outils → **Clés API** (API externes Bitrefill / Kinguin / CBD'Eau) sans accéder directement à la table `api_credentials` : les tokens restent chiffrés AES-256-GCM et ne transitent que masqués.

## [2.143.0] - 2026-08-05

### Ajouté
- **Serveur MCP privé** exposé aux agents IA (ChatGPT / Claude / Cursor) : edge functions `mcp`, `mcp-admin`, `mcp-config`, `mcp-tool-state`.
- `src/lib/mcp/` : registre de 25 outils (8 lecture catalogue/contenu + 17 administration), `api.ts` (client backend), `gate.ts` (interception activé/désactivé), `api_guide` (documentation dynamique pour l'agent).
- Outils produits : `admin_create_product`, `admin_update_product`, `admin_delete_product`, `admin_upload_image`, `admin_set_product_images`, `admin_set_variants`, `admin_set_variant_price`, `admin_list_categories`, `admin_set_product_categories`, `admin_call`.
- Outils utilisateurs : `list_app_users`, `get_app_user`, `set_user_balance`, `set_user_grades` (scope `admin:full`).
- Tables : `mcp_oauth_admins` (`20260804222746`), `mcp_audit_log` (`20260805124034`), `mcp_tool_settings` (`20260805140235`) — toutes en RLS RESTRICTIVE deny-all, accès `service_role` uniquement.
- Admin → Outils → **Serveur MCP** (`src/components/AdminMcpServer.tsx`) : endpoint direct, tables d'outils par catégorie, switch par outil, boutons Tout activer / Tout couper, descriptions repliables.
- Dépendance `@lovable.dev/mcp-js` (^0.26.1) + `mcpPlugin()` dans `vite.config.ts`, manifeste `.lovable/mcp/manifest.json`.

### Modifié
- Authentification MCP : **OAuth 2.1 + DCR exclusivement**, allow-list par e-mail dans `mcp_oauth_admins`, rate limit 120 req/min, audit systématique.
- `supabase/functions/_shared/site-url.ts` : résolution du domaine via le secret `NAME_DOMAINE`.
- Panel admin : persistance des onglets (Gestion produits, Modes de paiement…) via `localStorage`, retour au Dashboard depuis la page Chat.

### Supprimé
- Table `mcp_api_keys` et toute la génération de clés d'API MCP (remplacée par OAuth 2.1) — `DROP TABLE` dans `20260805124034`.

### Sync remix
- Migrations à appliquer dans l'ordre : `20260804222746`, `20260805124034`, `20260805140235`. **Ne pas appliquer** `20260804221158` (création de `mcp_api_keys`, annulée juste après).
- Nouvelles edge functions à déployer : `mcp`, `mcp-admin`, `mcp-config`, `mcp-tool-state`.
- Secrets requis : `MCP_INTERNAL_SECRET`, `NAME_DOMAINE`.
- Après sync : insérer l'e-mail administrateur dans `mcp_oauth_admins`, puis connecter le client MCP sur l'endpoint direct (client ID / secret laissés vides — DCR).
- Templates `sync-from-upstream.yml` (racine + `.github/workflows-template-for-remix/`) et `REMIX_SYNC.md` alignés sur `v2.143.0`.

---

## [2.142.0] - 2026-08-04


### Ajouté
- `categories` : colonnes `exclusive_cart` (boolean, défaut false) et `reseller_hidden` (boolean, défaut false) — migration `20260804133243_c0951d5e-d6d8-4d73-bb68-31fc0c52e3a5.sql`.
- `admin-shop` : actions `get_category_settings` et `update_category_settings`.
- Admin Boutique → Menus : popup **Actions (⋮)**, popup **Paramètres** (panier exclusif, masquage API revendeur) et popup dédiée **Modifier l'icône** (upload / bibliothèque / retrait).
- Import revendeur : filtres et tris dans l'onglet « Importés » (recherche, fournisseur, tri).
- Blog : guides API RESELLER (4 articles), guides PAGE BUILDER (3 articles), guide Boutique — Minimum d'achat, article Sécurité des tickets support.

### Modifié
- `cart-api` : refus d'ajout au panier d'un produit issu d'un menu exclusif quand le panier contient un autre menu.
- `reseller-api` : le catalogue exclut les menus et produits marqués `reseller_hidden`.
- Admin Boutique : titres de menus complets (non tronqués), popups arrondies (`rounded-xl`) et largeur responsive `w-[calc(100vw-2rem)]` (y compris `MediaLibraryPicker`).
- Import revendeur : boutons de synchronisation en grille 3 colonnes (plus de débordement horizontal mobile).

### Corrigé
- Articles de blog : suppression des apostrophes doublées issues de l'échappement SQL.

### Sync remix
- Migration SQL : `20260804133243_c0951d5e-d6d8-4d73-bb68-31fc0c52e3a5.sql`. Les migrations `20260803171639` → `20260803175932` sont des `UPDATE blog_posts` éditoriaux : à ignorer côté remix.
- Edge functions à redéployer : `admin-shop`, `cart-api`, `reseller-api`.
- Aucun secret, aucun bucket. Réglages désactivés par défaut, à activer menu par menu.
- Templates `sync-from-upstream.yml` (racine + `.github/workflows-template-for-remix/`) et `REMIX_SYNC.md` alignés sur `v2.142.0`.

---

## [2.141.0] - 2026-08-03

### Ajouté
- Panier : groupes de livraison par menu (un mode d'envoi par menu, fusion si mode commun), frais additionnés.
- Import revendeur : bouton « Sync déclinaisons » (action `variants_repair`).
- Duplication complète des modes de livraison dans l'admin.

### Corrigé
- `reseller-api` : pagination complète (>1000 lignes) des déclinaisons/variantes.
- `admin-reseller-import` : coût d'achat = prix promo fournisseur quand présent.
- `cart-api` : validation de couverture de livraison par menu au checkout.
- Admin produits : scroll stabilisé après enregistrement/annulation, ouverture de fiche en haut de page.
- Admin boutique : rechargement des modes de livraison à l'ouverture du dialogue menu.

### Sync remix
- Edge functions à redéployer : `cart-api`, `reseller-api`, `admin-reseller-import`. Aucune migration SQL, aucun secret.

---

## [2.140.0] - 2026-08-01

### Ajouté
- `telegram_admin_notifications` / `telegram_user_notifications` : colonnes `default_template` (text) et `buttons` / `default_buttons` (jsonb, défaut `[]`).
- Migration `20260801102602_45d789f1-5995-4846-9bf2-d18133fec5ee.sql` : ajout de `default_template` + `INSERT ... ON CONFLICT DO UPDATE` des modèles par défaut (order_created, user_registered, ticket_user_reply, review_created, order_status_changed, wallet_credited, ticket_admin_reply).
- Migration `20260801103209_7601cbd7-9123-493e-8bcc-2a26e68b3fde.sql` : ajout de `buttons` / `default_buttons` et initialisation avec les boutons historiques codés en dur (slugs `/?admin=orders&order={order_id}`, `/?admin=users`, `/?admin=reviews&product={product_id}`, `/?admin=tickets&ticket={order_id}`, `/?tab=contact&orders=1`, `/?tab=contact`, `/?tab=contact&orders=1&ticket={order_id}`).
- `supabase/functions/_shared/notif-buttons.ts` : `buildInlineKeyboard()` — construit le clavier inline Telegram depuis le JSONB (`miniapp` → `web_app`, `link` → `url`), substitue les variables, groupe par `row`, préfixe les URL relatives avec `SITE_BASE_URL`.
- `AdminTelegramNotifications.tsx` : mapping `EVENT_VARIABLES` (variables + descriptions par event_key), popover « Variables » avec insertion au clic, bouton « Réinitialiser », éditeur de boutons (type Mini App / Lien, texte, URL, ordre, suppression, max 6).

### Modifié
- `_shared/notify-admin.ts` et `_shared/notify-user.ts` : lecture des colonnes `buttons`, priorité au clavier configuré, repli sur le bouton codé en dur.
- `_shared/notify-ticket-staff.ts` : boutons configurés pour les admins, bouton dédié « Mes commandes » conservé pour les participants support.
- `admin-telegram` : `select` et handlers `update_admin_notification` / `update_user_notification` étendus à `default_template`, `buttons`, `default_buttons`.
- `product-reviews` : ajout de `{product_id}` aux variables de notification ; `support-tickets` : ajout de `{order_id}` sur `ticket_admin_reply`.
- Suppression de l'affichage des balises HTML autorisées dans l'UI des notifications.

### Sync remix
- Migrations SQL : `20260801102602_...sql`, `20260801103209_...sql`.
- Edge functions à redéployer : `admin-telegram`, `support-tickets`, `product-reviews`, `cart-api`, `admin-shop`, `auth-register`, `invoice-api`, `ltc-invoice-api`, `eth-invoice-api`, `gifts`.
- Aucun secret, aucun bucket.
- Templates `sync-from-upstream.yml` (racine + `.github/workflows-template-for-remix/`) et `REMIX_SYNC.md` alignés sur `v2.140.0`.

## [2.139.0] - 2026-07-31

### Ajouté
- **Participants aux tickets support** : nouvelle table `ticket_participants` (ticket_id, user_id, role, added_by) — RLS RESTRICTIVE deny-all, accès uniquement via `service_role`.
- `support-tickets` : actions `search_ticket_users`, `add_participant`, `remove_participant`, `list_participants` (admin uniquement).
- `src/components/AdminTicketParticipants.tsx` : recherche d'un membre inscrit, ajout/suppression illimités, badges Acheteur / Admin / Support.
- `supabase/functions/_shared/notify-ticket-staff.ts` : envoi groupé des notifications Telegram aux admins + participants support d'un ticket.
- Menu d'actions du ticket (admin) : statut, vérification client, archivage et participants regroupés dans un `Popover`, protégé par le grade Admin.
- Détails de la commande déplacés dans une popup (icône colis) côté admin et côté membre.
- `cart-api` → `my_orders` : les commandes rattachées à un ticket où l'utilisateur est participant apparaissent dans « Mes commandes » avec un badge **Support**.

### Modifié
- `support-tickets` → `get_messages` calcule `sender_role` (admin / buyer / support) et `sender_label` : le pseudo d'un participant support n'est **jamais** exposé à l'acheteur (« Utilisateur support »), visible seulement des admins.
- Notifications Telegram : toute réponse admin/support notifie l'acheteur ; toute réponse de l'acheteur notifie les admins et les supports du ticket (expéditeur exclu).
- Bouton des notifications Telegram : lien profond corrigé vers `/?tab=contact&orders=1&ticket=<order_id>` (auparavant `?page=orders`, qui renvoyait à l'accueil).
- `ProfileSection.tsx` : ouverture automatique de la connexion quand un lien de ticket est ouvert sans session.

### Sécurité
- `get_ticket` renvoie `access_denied` **sans aucune donnée** (ni statut, ni commande, ni messages) pour un compte non autorisé ; la page de chat ne s'ouvre plus du tout, même avec l'URL ou l'ID du ticket.
- `list_participants` et toutes les actions du menu d'administration verrouillées côté serveur au grade Admin (impossible à contourner depuis le client).

### Sync remix
- Migration SQL : `supabase/migrations/20260731205633_776ac416-7b3c-4269-8d43-79b22e5f2cb9.sql` (table `ticket_participants`).
- Edge functions à redéployer : `support-tickets`, `cart-api`.
- Aucun secret, aucun bucket. Les modèles de notification `ticket_admin_reply` et `ticket_user_reply` doivent être activés dans Admin → Telegram → Notifications.
- Templates `sync-from-upstream.yml` (racine + `.github/workflows-template-for-remix/`) et `REMIX_SYNC.md` alignés sur `v2.139.0`.

## [2.138.0] - 2026-07-31

### Corrigé
- `track-ip` : plus de crash quand `AES_ENCRYPTION_KEY` est absent (clé de repli dérivée de la service role key) — les empreintes s'enregistrent dès la première visite sur un remix neuf.
- `supabase/config.toml` : ajout de `[functions.track-ip] verify_jwt = false` (visiteurs anonymes / auth custom).

### Amélioré
- `src/lib/deviceFingerprint.ts` : nouvelles sources d'entropie (précisions shaders WebGL2, `baseLatency` + `sampleRate` audio, gamut P3 / HDR, quota de stockage) et cache passé en `pm_device_fp_v4`.
- Sur iOS / iPadOS, l'`install_id` persistant est intégré au hash `combined` : fin des collisions entre iPhones de même modèle et même version d'iOS. Comportement inchangé sur les autres plateformes.

### Données (boutique source uniquement)
- Réinitialisation de 456 empreintes partagées entre plusieurs comptes ; 312 empreintes uniques conservées.

### Sync remix
- Aucune migration SQL, aucune nouvelle table, aucun secret, aucun bucket.
- Edge function à redéployer : `track-ip`.
- `supabase/config.toml` fusionné automatiquement par le workflow de sync.
- Templates `sync-from-upstream.yml` (racine + `.github/workflows-template-for-remix/`) et `REMIX_SYNC.md` alignés sur `v2.138.0`.

## [2.137.2] - 2026-07-31

### Sécurité
- `referral_cashback_credits` : suppression de la policy SELECT inopérante basée sur `auth.uid()` (auth custom), policy **RESTRICTIVE deny-all** pour `anon`/`authenticated`, `REVOKE ALL` sur ces rôles et `GRANT ALL` au `service_role`.
- `blog-public` : les commentaires publics ne renvoient plus les `user_id`. La session est résolue côté serveur et seul un drapeau `can_delete` est exposé ; pseudos et avatars publics inchangés.

### Modifié
- `src/lib/blog.ts` et `src/components/blog/BlogComments.tsx` alignés sur le nouveau contrat (`can_delete`).
- Templates `sync-from-upstream.yml` (racine + `.github/workflows-template-for-remix/`) et `REMIX_SYNC.md` alignés sur `v2.137.2`.

### Sync remix
- Migrations SQL : `20260729213905_*.sql`, `20260729213919_*.sql`.
- Edge function à redéployer : `blog-public`.
- Aucun secret, aucun bucket, aucune nouvelle table.

## [2.137.1] - 2026-07-27

### Corrigé
- Les badges **ACHAT** / **BÉNÉF.** de la fiche produit revendeur affichaient des prix d'achat obsolètes (valeurs dérivées de la marge au lieu du coût fournisseur réel).

### Ajouté
- Stockage du coût fournisseur réel par produit **et par déclinaison** dans `reseller_meta.variant_costs` (à l'import et sur `sync_prices`).
- `admin-shop` → `list_product_api_sources` expose ces coûts à l'admin ; le slider de marge s'appuie dessus.

### Sync remix
- Aucune migration SQL, aucun secret, aucun bucket.
- Edge functions à redéployer : `admin-reseller-import`, `admin-shop`.
- Après sync : ouvrir l'onglet « Importés » ou cliquer « Sync prix » pour backfiller les coûts.

## [2.137.0] - 2026-07-26

### Ajouté
- Import revendeur : bouton icône Filtres (catégorie fournisseur, importé/non importé, tri date et prix), onglets **Fournisseur** / **Importés**, cartes « Importés » enrichies (achat, revente, marge, badges).
- Suppression d'un import : popup de confirmation + suppression physique du produit boutique (variantes, stocks, paniers, liaisons catégories) en conservant commandes, factures, tickets et transactions.
- Gestion des produits : filtres **Type d'API** (sources réellement utilisées + « Sans API ») et **Fournisseur revendeur**.
- Produits revendeur : slider de marge 0–300 % recalculant tous les tarifs, badges ACHAT et BÉNÉF. (profit en €).
- `admin-reseller-import` : action `sync_prices` (synchronisation des prix d'achat fournisseur) + bouton **Sync prix** et déclenchement auto à l'ouverture de l'onglet « Importés ».
- Nouveau composant UI `src/components/ui/slider.tsx`.

### Modifié
- `reseller-api` : tri/filtre catalogue sur `created_at`.
- `admin-reseller-import` : remontée des catégories fournisseur, mapping/création automatique côté boutique.
- Le type de produit d'un article importé via l'API revendeur est verrouillé (imposé par le fournisseur).
- Rafraîchissement instantané du cache boutique (`preloadShopData(true)`) après import ou suppression.
- Templates `sync-from-upstream.yml` (racine + `.github/workflows-template-for-remix/`) alignés sur `v2.137.0`.

### Corrigé
- `sync_prices` n'écrase plus les prix de vente ni les variantes locales : seul le coût fournisseur est mis à jour et la marge affichée recalculée.

### Base de données
- Aucune migration, aucun nouveau secret ni bucket.

---

## [2.136.0] - 2026-07-26

### Archivage de l'activité revendeur
- Nouvelle table `public.reseller_archives` (scope `sale|purchase`, `ref` unique par scope, RLS deny-all, `service_role` uniquement) — migration `20260726172634_a136ed96-5e9d-4e71-8591-0f70e281e0ce.sql`.
- `admin-reseller` : actions `archive_item` / `unarchive_item`, filtre `archived` sur `list_sales` / `list_purchases`, `total_count`, `ticket_status`.
- Statistiques Ventes / Achats calculées sur actifs **+** archivés (plus de chiffres faussés).

### Confirmation avant archivage
- Nouveau hook `src/hooks/useArchiveConfirm.tsx` (AlertDialog réutilisable) branché dans `AdminOrders.tsx`, `AdminTickets.tsx`, `AdminResellerActivity.tsx`, y compris les actions groupées.

### UI revendeur
- Cartes repliables au design des commandes boutique pour Achats, Ventes et Transactions : en-tête compact (contrepartie, statut, EUR/crypto, date), barre d'actions rapides, section détails (produits, livraison, TxLink, suivi, wallet, tentatives).

### Endpoint API revendeur
- `vite.config.ts` : plugin générant `/.well-known/reseller-api.json`.
- `_shared/reseller-guard.ts` : `resellerFetch()` résout un domaine de marque vers l'URL technique ; adopté par `admin-reseller-import`, `reseller-api`, `reseller-payout`, `reseller-tracking-callback`, `_shared/reseller-forward.ts`.
- `AdminReseller.tsx` : seul l'endpoint de marque est affiché.

### Correctifs
- `HeroBanner.tsx` : repli image transformée → image brute → masquage (fin des icônes d'image cassée).

### Sync remix
- Templates `sync-from-upstream.yml` (racine + `.github/workflows-template-for-remix/`) alignés sur `v2.136.0`.
- Edge functions à redéployer : `admin-reseller`, `admin-reseller-import`, `reseller-api`, `reseller-payout`, `reseller-tracking-callback`.

---

## [2.135.0] - 2026-07-26

### Durcissement sécurité de l'API revendeur

- Nouveau module partagé `supabase/functions/_shared/reseller-guard.ts` : `checkRateLimit` (table `rate_limits`), `safeFetch` (anti-SSRF, https public uniquement, blocage IP privées/loopback/link-local), `cleanText` / `cleanRef` (nettoyage anti-XSS), `timingSafeEqualStr`.
- `reseller-api` : rate limiting par clé API + IP, validation stricte de `callback_url`, nettoyage de tous les payloads entrants, scoping strict par `source_id`.
- `reseller-tracking-callback` : rate limiting par IP, vérification du secret en temps constant, refus des callbacks hors périmètre de la vente.
- `reseller-payout` : `timingSafeEqualStr` sur le service key, appels sortants via `safeFetch`.
- `admin-reseller-import` : URL https obligatoire, IP privées refusées, nettoyage des noms/descriptions/variantes et des URLs média.
- `_shared/reseller-ticket.ts` : `cleanRef` du numéro de suivi avant insertion dans `ticket_messages` ; `tracking_message` (privé revendeur) jamais transmis au client.

### Endpoint API revendeur de marque

- `src/lib/resellerEndpoint.ts` : `DIRECT_RESELLER_ENDPOINT`, `RESELLER_API_PATH`, `buildBrandedResellerEndpoint()` (ignore localhost / *.lovable.app / *.lovableproject.com).
- `admin-reseller` renvoie `api_base` dérivé du secret `NAME_DOMAINE` (`_shared/site-url.ts`).
- `AdminReseller.tsx` affiche `https://<NAME_DOMAINE>/functions/v1/reseller-api` avec l'URL technique en secours.
- `cloudflare/reseller-api-proxy.js` + `cloudflare/README.md` : proxy optionnel (non déployé).

### Base de données
- Aucune nouvelle migration. Utilisation de la table existante `rate_limits` (service_role uniquement).

### Sync remix
- Edge functions à redéployer : `reseller-api`, `reseller-tracking-callback`, `reseller-payout`, `admin-reseller`, `admin-reseller-import`, `cart-api`, `admin-shop`, `invoice-api`, `paypal-ipn`.
- Secret utilisé : `NAME_DOMAINE`.
- Templates `sync-from-upstream.yml` (racine + `.github/workflows-template-for-remix/`) alignés sur `v2.135.0`.

---

## [2.134.0] - 2026-07-26


### Verrouillage du suivi sur les commandes finalisées (Reseller)

**Achats**
- `admin-reseller.list_purchases` renvoie désormais `ticket_status` (statut du ticket support lié à la commande).
- UI : boutons « Récupérer le suivi » / « Envoyer le suivi au client » masqués si `order.status ∈ {livree, annulee}` ou `ticket_status ∈ {closed, ferme, resolved, archived}`.
- Statut combiné « Commande livrée et revendeur payé » quand la commande est close et le fournisseur payé.

**Ventes**
- `SaleCard` verrouille l'édition du suivi quand `fulfillment_status ∈ {livrée, annulée}` ET `status = received`.
- `reseller-api` refuse côté serveur toute modification de suivi sur une vente verrouillée.
- Nouvelle action `order_update` sur `reseller-api` pour recevoir le statut final de la boutique acheteuse.

**Propagation**
- `_shared/reseller-forward.ts` : nouvelle fonction `notifySuppliersOrderStatus(supabase, orderId, fulfillmentStatus)`.
- `admin-shop` appelle cette fonction lors du passage d'une commande en `livree` / `annulee`.

### Sync remix
- Edge functions à redéployer : `admin-reseller`, `reseller-api`, `admin-shop`.
- Aucune migration SQL, aucun nouveau secret.
- Templates `sync-from-upstream.yml` (racine + `.github/workflows-template-for-remix/`) alignés sur `v2.134.0`.

---

## [2.133.0] - 2026-07-26


### Reseller — automatisation complète, historique inaltérable et paiements fiabilisés

- **Historique inaltérable** : les données fournisseur (source, libellé, coût unitaire, marge, nom produit fournisseur) sont figées dans `order_items` à l'achat. Les pages Achats/Ventes ne dépendent plus du catalogue vivant : supprimer un produit ne fait plus disparaître l'historique ni les montants. Backfill des commandes existantes inclus.
- **Transmission automatique** : dès le passage en statut `payee`, la commande est transmise à chacun de ses fournisseurs (solde, BTC/LTC/ETH, PayPal F&F, changement de statut admin). Bouton manuel conservé en secours ; anti double-transmission maintenu.
- **Suivi de colis automatique** : architecture de rappel (callback URL + secret partagé) entre boutiques. Le fournisseur pousse le suivi à chaque création/modification ; le suivi est publié automatiquement dans le ticket support du client, avec empreinte anti-doublon.
- **Paiements fournisseur** : statut initial `pending` à la transmission (plus de faux « payé » côté fournisseur), correction du succès interprété comme erreur, verrou anti double-clic, désactivation du bouton si `sent`/`received`/`processing`, resynchronisation immédiate après tentative, reprise manuelle des paiements en attente/échoués/bloqués (>10 min) et détails de transaction enrichis (wallet, adresse, tentatives, erreurs, dates).

**Edge functions** : `reseller-tracking-callback` (**créée**, publique, secret partagé, sans vérification JWT) ; `admin-reseller`, `reseller-api`, `reseller-payout`, `cart-api`, `paypal-ipn`, `invoice-api`, `ltc-invoice-api`, `eth-invoice-api`, `admin-shop` (**modifiées**).
**Fichiers partagés créés** : `supabase/functions/_shared/reseller-forward.ts`, `supabase/functions/_shared/reseller-ticket.ts`.
**Migrations SQL à appliquer manuellement sur les remixes** :
1. `order_items` : `reseller_source_id`, `reseller_source_label`, `reseller_unit_cost_eur`, `reseller_markup_percent`, `reseller_supplier_name` + index `idx_order_items_reseller_source_label` + backfill.
2. `reseller_sales` : `callback_url`, `callback_secret`, `tracking_pushed_at`, `tracking_push_error`.
3. `reseller_order_forwards` : `callback_secret`, `auto_ticket` (default true), `ticket_tracking_hash`.

---

## [2.132.0] - 2026-07-26

### Reseller — suivi colis inter-boutiques, paiement fournisseur manuel multi-wallet, filtres Ventes & Achats

- **Suivi de colis** : côté Ventes, saisie d'un numéro de suivi + message de détails transmis au revendeur. Côté Achats, affichage des détails reçus sous le statut de transmission, bouton de resynchronisation et bouton « Envoyer les détails au client » qui publie le suivi dans le ticket support (le message privé du fournisseur n'est jamais transmis au client).
- **Transmission unique** : une commande déjà transmise au fournisseur ne peut plus être renvoyée.
- **Paiement fournisseur manuel** : suppression du paiement automatique. Nouveau bouton « Payer le revendeur » avec choix du wallet BTC / LTC / ETH (solde disponible, montant, frais réseau, devises indisponibles bloquées). La transaction apparaît dans Reseller → Transactions.
- **Performance paiement** : scans d'adresses parallélisés (`mapLimit`) et évaluation simultanée des 3 devises — ouverture de la fenêtre en quelques secondes.
- **Recherche, filtres & tri** : sur Achats (revendeur, paiement fournisseur, suivi revendeur, livraison client, date) et sur Ventes (vendeur, paiement, suivi, date), regroupés dans une fenêtre « Filtres & tri » ouverte par un bouton icône discret, avec sauvegarde locale des filtres entre les visites.

**Edge functions impactées** : `admin-reseller` (modifiée — `set_sale_tracking`, `sync_forward_tracking`, `send_tracking_to_ticket`), `reseller-api` (modifiée — action `order_status`), `reseller-payout` (modifiée — `payout_options`, `pay_order`, scans parallélisés), `admin-shop` (modifiée — plus de déclenchement de payout automatique).
**Fichier supprimé** : `supabase/functions/_shared/reseller-payout-trigger.ts`.
**Migration SQL à appliquer manuellement sur les remixes** :
1. `reseller_sales.tracking_number`, `tracking_message`, `tracking_sent_at`.
2. `reseller_order_forwards.tracking_number`, `tracking_message`, `tracking_received_at`, `ticket_sent_at`.

---

## [2.131.0] - 2026-07-26


### Reseller — transfert de commande au fournisseur, achats par revendeur, catalogue filtré

- **Transfert de commande** : bouton « Envoyer la commande au revendeur » dans Service Client → Reseller → Achats. Transmet uniquement les produits du fournisseur concerné et, en mode postal, les champs de livraison saisis par l'acheteur. Suivi (« Transmise le … »), statut de préparation et erreurs affichés sur la carte.
- **Côté fournisseur** : la page Ventes affiche un bloc « Livraison postale » et un badge d'état de préparation.
- **Achats groupés par commande ET par fournisseur** : une carte distincte par revendeur au sein d'une même commande.
- **Commandes admin** : le label fournisseur s'affiche à côté de chaque produit et non plus en tête de commande.
- **Catalogue API filtré** : seuls les produits actifs proposant ENVOIE POSTAL ou SERVICES sont exposés ; les produits MEET-UP / LIVRAISON / VITRINE seuls et les produits masqués sont exclus.

**Edge functions impactées** : `admin-reseller` (modifiée — `forward_order`, `list_purchases` regroupés), `reseller-api` (modifiée — `notify_sale` + filtre catalogue), `admin-shop` (modifiée — `reseller_label` par ligne de commande).
**Migrations SQL à appliquer manuellement sur les remixes** :
1. Table `public.reseller_order_forwards` (+ GRANT service_role, RLS restrictive, index d'unicité, trigger updated_at).
2. Colonnes `reseller_sales.shipping_info` (jsonb) et `reseller_sales.fulfillment_status` (text).

---

## [2.119.0] - 2026-06-29

### Cashback parrainage par produit + UI éditeur produit

- **Cashback parrainage par produit** : nouveau toggle on/off + champ pourcentage dans l'éditeur admin produit. À chaque commande **payée**, le parrain inscrit sur le site reçoit automatiquement sur son wallet la somme des cashbacks définis sur chaque ligne de panier éligible (ENVOIE POSTAL & SERVICES uniquement).
- **Garde-fous** : crédit unique lors de la **première transition vers `payée`** (les changements de statut manuels ultérieurs ne re-créditent plus), insertion atomique idempotente (`UNIQUE(order_id)`), plafond `montant ≤ total commande`, pourcentage borné `0–100 %`, contrainte `amount_eur ≥ 0`, auto-parrainage interdit, paiement `gift` exclu, RLS forcée.
- **UI éditeur produit** : ajout des libellés **Titre / Description / Prix (€)** au-dessus de chaque champ pour une meilleure lisibilité. Nouvelle section **Cashback parrainage** sous le prix.
- **Fix** : le toggle cashback revenait à « désactivé » à la réouverture du produit. Les champs `referral_cashback_enabled` / `referral_cashback_percent` sont désormais exposés par `useShopData` et relus correctement.

**Edge functions impactées** : `admin-shop` (modifiée — list/add/update produit étendus).
**Migrations SQL à appliquer manuellement sur les remixes** :
1. `products.referral_cashback_enabled` + `products.referral_cashback_percent`.
2. Table `public.referral_cashback_credits` (+ GRANTs, RLS forcée, CHECK amount ≥ 0).
3. Fonction `award_referral_cashback_on_order()` + trigger `trg_award_referral_cashback` sur `public.orders`.

---

## [2.97.1] - 2026-06-12

### Tchat groupe — lecteur vidéo, preview frame & upload poster

- **Lecteur vidéo refondu** : nouveaux contrôles personnalisés (Play/Pause, barre de progression draggable, temps M:SS, mute/unmute, plein écran). Une seule vidéo active à la fois ; lecture d'une nouvelle vidéo met automatiquement en pause la précédente.
- **Preview frame (poster)** : extraction de la **10ème frame** (≈ 0,33 s à 30 FPS) au lieu de la 10ème seconde — miniature visible même sur de courtes vidéos. Utilisation de `requestVideoFrameCallback` pour compter précisément les frames. Fallback local si le poster serveur est manquant (404) ou bloqué (CORS).
- **Upload poster** : upload simultané du fichier vidéo ET de sa miniature `.poster.jpg` côté serveur. La propriété `poster_url` est stockée et renvoyée dans les messages vidéo.
- **Fix comportementaux** : clic court = lecture, long-press = menu d'actions (répondre, supprimer, réagir). Pas d'écran noir grâce à la frame preview visible immédiatement. Reset propre du lecteur quand l'URL passe de blob optimiste à URL réelle.

---

## [2.94.3] - 2026-06-11

### Header — transitions vidéo fluides par double buffer

- **Double buffer crossfade** : deux éléments `<video>` superposés dans le header avec transition CSS `opacity` de 700ms. Élimine les flashs lors du changement ou de la boucle des vidéos.
- **Vidéo cachée préchargée** : la vidéo suivante se charge en arrière-plan dans une couche invisible, puis la visibilité est inversée instantanément quand elle est prête.
- **Loop natif conservé** : les configurations à une seule vidéo utilisent toujours `loop={true}` sans surcharge de double buffer.
- **Preload auto** : la vidéo cachée utilise `preload="auto"` pour des transitions sans temps de chargement visible.

---

## [2.94.2] - 2026-06-11

### Sync Remix — mode débutant par copie directe

- **Workflow GitHub simplifié** : remplacement du cherry-pick/plage par une copie directe du code source vers le remix.
- **Plus simple à lancer** : le champ `ref` accepte `main` ou un tag comme `v2.94.2`; si une plage est saisie, le workflow prend automatiquement la version finale.
- **PR fiable** : une Pull Request est créée dès que Git détecte de vraies différences après exclusion des fichiers protégés du remix.
- **Logs clairs** : affichage des fichiers modifiés détectés et message explicite si le remix est déjà identique à la source.

---

## [2.94.1] - 2026-06-11

### Sync Remix — branche valide même si la plage contient un espace

- **Workflow GitHub** : correction de l'erreur `is not a valid branch name` quand la plage est saisie avec un espace, par exemple `v2.88.0^.. v2.94.0`.
- **Ref normalisée** : ajout d'une étape qui retire automatiquement les espaces avant la vérification, le cherry-pick, la création de branche et le titre de Pull Request.
- **Nom de branche** : génération sécurisée avec uniquement des caractères valides Git.

---

## [2.94.0] - 2026-06-11

### Sync Remix — diagnostic tag introuvable et PR absente

- **Workflow GitHub** : ajout d'une étape de vérification du tag/plage avant cherry-pick. Si `v2.94.0` ou une plage n'existe pas côté source, l'Action échoue clairement avec `Tag introuvable` au lieu de terminer en succès sans Pull Request.
- **Cherry-pick** : les erreurs Git non liées à un conflit réel ne sont plus masquées ; un tag absent ou une plage invalide stoppe le workflow en rouge avec un message lisible.
- **Admin Sync Remix** : le template copiable depuis le panel admin contient maintenant ce diagnostic.

---

## [2.92.1] - 2026-06-10

### Réordonnancement menus admin — sauvegarde locale & BDD fiable

- **`useDragReorder`** : ordre optimiste interne — après un drop, la nouvelle position est appliquée immédiatement sans attendre le refetch BDD. Nouveau champ `orderedItems` à itérer côté consommateur. Auto-clear quand l'ordre prop correspond, rollback si `onReorder` lève.
- **`AdminShop` / `AdminProducts`** : itération sur `drag.orderedItems`, objet catégorie complet passé au hook (préserve `shipping_method_ids`). `toast.success` uniquement si la BDD confirme, sinon `throw` pour déclencher le rollback.
- **`DraggableWidgetGrid`** : `setOrderedIds` ne renvoie plus de nouvelle référence quand le contenu est identique (supprime les re-renders en boucle). Long-press tactile (400ms) avec annulation si le doigt bouge >10px, vibration (30ms) à l'activation.

---

## [2.92.0] - 2026-06-11

### Header, page d'accueil & WebView — performance, fiabilité, iframe

Fusion des correctifs et optimisations successifs du header (ex-2.92.1, 2.92.2, 2.92.4 + portion blob de 2.91.6 retirée).

**HTML critique (`index.html`)**
- Preconnect + DNS prefetch vers le storage Supabase (~100-300 ms gagnés par média).
- Preload LCP du `<head>` : bannière image et vidéo préchargées avant React via cache `localStorage`.
- Fetch parallèle des `site_settings` dans le `<head>`, exposé via `window.__siteSettingsPromise__` (gain ~300-500 ms).

**HeroBanner**
- Remplacement de l'edge function `get_settings` (cold-start ~1-2 s) par une requête PostgREST directe sur `site_settings`.
- Fallback client Supabase si la promise inline est vide ou bloquée par la politique de l'iframe.
- Image de bannière toujours en background même quand une vidéo existe (évite l'écran noir en WebView).
- Vidéo : preload auto, type MIME explicite (`video/mp4` / `video/webm`), rechargement en Blob locale typée pour contourner les WebViews qui refusent `application/octet-stream`, `play()` contrôlée avec fallback, opacité visible seulement après `loaded`/`canplay`/`playing`.
- **Suppression** du hot-swap blob d'un `<video>` déjà monté (cassait l'autoplay après refresh). Au mount on choisit définitivement blob (si déjà en mémoire) ou URL d'origine.
- Cache-busting : helper `withCacheVersion(url, ?v=updated_at)` sur image et vidéo.
- BFCache / iframe : listeners `pageshow` (restauration BFCache) et `visibilitychange` (relance vidéo) pour les lancements successifs en webview (Discord Activity, etc.).
- Hauteur minimale stable `min-h-[160px] sm:min-h-[180px] md:min-h-[220px]`. Titre et slogan rendus uniquement si renseignés dans l'admin.
- Préchargement de la prochaine vidéo du carrousel via `<link rel="preload" as="video">`.

**Page d'accueil (`Index.tsx`)**
- Route `/index` ajoutée dans `App.tsx` pour les webviews qui chargent `/index`.
- `default_view_mode` récupéré via PostgREST direct + `window.__siteSettingsPromise__`, fallback client Supabase si vide.
- Cache-first sur le mode d'affichage : valeur locale appliquée immédiatement, state mis à jour seulement si la valeur BDD diffère.

**ProductCard**
- Dimensions explicites `width={400} height={400}` (évite le CLS).
- `fetchpriority="high"` + `loading="eager"` étendus aux 4 premières cartes visibles.

**Backend**
- `admin-website` : Content-Type forcé à l'upload des médias header.

---

## [2.91.2] - 2026-06-10

### Nettoyage panel admin — Assistant IA & Plugins/API retirés

- Suppression des composants `AdminAIAssistant` et `AdminPlugins`.
- Widgets retirés de la grille Outils, onglets `aiassistant` et `plugins` retirés des tabs.
- Nettoyage des imports (`Sparkles`, `Puzzle`) dans `AdminTools`, `AdminPanel`, `AdminBottomNav`.

---

## [2.91.1] - 2026-06-10

### Cache média local (IndexedDB) + invalidation auto sur nouvelle version

- Nouveau hook `useCachedMediaUrl` : résout une URL média en blob URL cachée de manière réactive.
- `CachedVideo` : tente immédiatement de servir la blob URL au mount, sinon URL d'origine pendant que le téléchargement IndexedDB se fait en arrière-plan.
- La bannière (image) et le poster vidéo du header utilisent le même mécanisme (toujours via décision unique au mount — pas de hot-swap réseau→blob, voir 2.92.0).
- Nouvelle fonction `runCacheInvalidationIfNeeded` appelée au boot : compare la date du dernier changelog avec un tampon `localStorage`. Si antérieur, purge `site_settings_cache`, `product_view_mode`, ordres widgets admin + cache média IndexedDB. Évite que les utilisateurs aient à vider leur cache manuellement après une mise à jour.

---

## [2.91.0] - 2026-06-10

### Cache local étendu — widgets admin, vue produits, titre/slogan header

Fusion de la stratégie cache-first appliquée progressivement aux différents états de l'app.

- **Widgets / menus admin** (`DraggableWidgetGrid`) : ordre sauvegardé en `localStorage` prioritaire. Affichage instantané au refresh (plus de saut visuel), la BDD ne sert plus que de fallback cross-device.
- **Vue produits (grille/liste)** sur la page d'accueil : valeur locale prioritaire, BDD en fallback.
- **Titre et slogan du header** : cache local affiché instantanément, state mis à jour uniquement si la valeur serveur diffère vraiment. Valeurs par défaut passées à chaînes vides — les éléments `<h1>` et `<p>` ne sont rendus que si renseignés dans le panel admin.
- **AdminWebsite** : à la sauvegarde, le cache `localStorage` est mis à jour immédiatement — changements visibles au prochain refresh sans flash transitoire.

---

## [2.89.0] - 2026-06-10

### Refonte des boutons du message de bienvenue Telegram — Mini App d'invitation

Consolidation : suppression du type « Avis », ajout puis refonte du type « Invitations ». La première version (lien 24h via callback bot, ex-2.90.0) est obsolète — remplacée par une Mini App dédiée.

- **Suppression** du type de bouton « Avis » dans le sélecteur (`AdminTelegramWelcome`). Les boutons existants de type `review` en base sont convertis en `link` au chargement. Seuls « Lien » et « Mini App » restent côté admin standard.
- **Nouveau type « Invitations »** : ouvre une Web App Telegram dédiée `/tg-invite` (page `TgInvitePage`).
- Liens d'invitation créés à la demande via nouvelle edge function `telegram-create-invite` : validation `initData` Telegram (HMAC-SHA256), durée 5 minutes, usage unique, personnels.
- iOS/Desktop : ouverture auto via `openTelegramLink`. Android : bouton manuel « Rejoindre ». Fermeture automatique de la Mini App (`tg.close`) après ouverture du lien.
- Sécurité : `/tg-invite` refuse l'accès si l'utilisateur arrive sans avoir cliqué sur le bouton d'invitation — redirection vers l'accueil sinon.
- Côté admin : sélection multi-canaux/groupes (parmi ceux où le bot est administrateur) via cases à cocher. Requiert que le bot soit admin avec droit d'inviter.
- Suppression du callback `invite_create:` côté webhook (remplacé par `web_app`).

---

## [2.88.0] - 2026-06-06

### Système de parrainage — page dédiée, leaderboard, popups parrainés & paliers

**Page parrainage (frontend)**
- Nouvelle page `/referrals` accessible depuis Profil > bouton « Parrainages ».
- Card lien de parrainage avec bouton de copie.
- Card stats : nombre de parrains (cliquable → popup liste parrainés) + palier actuel (cliquable → popup tableau des paliers).
- Popup « Mes parrainés » : avatar Telegram, pseudo, prénom/nom, date d'inscription.
- Popup « Tableau des paliers » : liste `TIER_STEPS` (VIP → Palier 1 → ... → VIP 1000+), badge « Actuel » sur palier atteint.
- Leaderboard top 10 parrains avec avatar, pseudo, nombre de filleuls, palier.

**Edge function `user-referral`**
- Actions : `get`, `leaderboard`, `my_referrals`.
- Auth via `session_token` (SHA-256 hash → `session_tokens`).
- Déchiffrement AES-GCM (`AES_ENCRYPTION_KEY`) pour `username` / `first_name` / `last_name` Telegram.
- `ensureTgAvatars` : récupère les photos profil Telegram (`getUserProfilePhotos` + `getFile`), upload dans bucket `chat-images/tg-avatars/`, cache 24 h via `photo_url` + `photo_fetched_at`. Filtre les URLs `api.telegram.org/file/bot` (fuite token) — toujours re-fetch.

**Bot Telegram**
- `telegram-webhook` : capture du `referral_code` via `/start <code>`, stockage dans `telegram_interactions.referred_by_user_id`.
- Lien généré : `https://t.me/<bot_username>?start=<referral_code>`.

**Base de données**
- `app_users.referral_code` (text, unique) + trigger `set_referral_code_default` (génération auto `ref` + 8 chars md5).
- `telegram_interactions.referred_by_user_id` (uuid), `referred_at` (timestamptz).
- `telegram_interactions.photo_url` (text), `photo_fetched_at` (timestamptz) pour cache avatars.

---

## Historique antérieur

Les versions précédentes ne sont pas documentées dans ce fichier. Consulter `src/data/changelogs.ts` pour l'historique complet.
