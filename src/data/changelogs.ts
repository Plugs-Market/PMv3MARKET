/**
 * Portée d'application d'un changelog pour la synchronisation cross-remix :
 * - `safe-remix`    : peut être appliqué tel quel à n'importe quel remix (UI, sécurité, refacto)
 * - `requires-config` : le code est copié intégralement comme pour `safe-remix`, mais une action
 *                       manuelle (ajout d'un secret, création d'un bucket, config admin) est
 *                       nécessaire APRÈS la sync pour que la feature fonctionne.
 *                       ⚠️ Ne JAMAIS retirer ou exclure de fichiers à cause d'un scope
 *                       `requires-config`. Toujours livrer 100 % du code et lister les étapes
 *                       manuelles dans un bloc "🚀 ACTION REQUISE" des `changes[]`.
 * - `breaking`      : changement non rétro-compatible (schéma DB incompatible, suppression d'API)
 * - `source-only`   : spécifique au projet source (branding, contenu métier) — NE PAS migrer
 */
export type ChangelogScope = "safe-remix" | "requires-config" | "breaking" | "source-only";

export interface ChangelogEntry {
  version: string;
  date: string;
  title: string;
  /** Portée — guide l'IA lors d'une sync cross-projet (cf. REMIX_SYNC.md). Défaut : safe-remix */
  scope?: ChangelogScope;
  changes: string[];
  /** Fichiers créés, modifiés ou supprimés pour cette version */
  files: {
    created?: string[];
    modified?: string[];
    deleted?: string[];
  };
}

/**
 * Changelog statique du projet — mis à jour automatiquement par l'IA.
 * Chaque remix hérite de ce fichier et peut voir les nouveautés.
 * Les entrées sont classées de la plus récente à la plus ancienne.
 * Le champ `files` permet de savoir exactement quels fichiers comparer lors d'une mise à jour cross-projet.
 */
export const changelogs: ChangelogEntry[] = [

  {
    version: "2.110.0",
    date: "2026-06-25",
    title: "Admin Utilisateurs — popup appareil 3 onglets, copie IP & scroll infini 50/50",
    scope: "requires-config",
    changes: [
      "━━━━━━━━━━ 🧬 FINGERPRINT MATÉRIEL (NOUVEAU) ━━━━━━━━━━",
      "Empreinte d'appareil calculée côté navigateur (Canvas + WebGL + Audio) combinée en un hash unique, persistante même quand l'utilisateur change d'IP, vide ses cookies ou se reconnecte.",
      "Le fingerprint est rattaché automatiquement aux comptes Site, Telegram (Mini App) et Discord, et stocké dans l'historique des sessions.",
      "━━━━━━━━━━ 👁️ LISTING UTILISATEURS — FINGERPRINT VISIBLE ━━━━━━━━━━",
      "Nouvelle ligne « FINGERPRINT » sous l'IP dans les 3 listings (Site / Telegram / Discord), avec hash tronqué + bouton copier + badge ⚠️ comptes partageant la même empreinte.",
      "Fusion automatique des visiteurs : les sessions visiteur (non connectées) partageant un fingerprint avec un compte existant sont désormais regroupées sous ce compte au lieu d'apparaître dupliquées.",
      "Recherche : on peut filtrer un utilisateur par son fingerprint ou son visitor UID en plus du nom/IP.",
      "━━━━━━━━━━ 🕵️ APPAREILS PARTAGÉS — POPUP REFONDUE ━━━━━━━━━━",
      "Le bouton « Voir toutes les sessions » sur un utilisateur (Site / Telegram / Discord) ouvre désormais directement la popup transverse par fingerprint quand celui-ci est connu — beaucoup plus utile que l'ancien listing de sessions par compte.",
      "Popup à 3 onglets : 📇 Comptes (tous les comptes — site, Telegram, visiteurs — qui partagent l'appareil), 🌐 IPs (historique complet de toutes les adresses IP utilisées par ce fingerprint), 📱 Appareils (types d'appareils/navigateurs différents détectés).",
      "Agrégation backend complète : les IPs et appareils ne sont plus limités aux sessions ayant un fingerprint, mais incluent TOUTES les sessions des comptes liés (ex. plugs market passe de 3 à 131+ IPs visibles).",
      "Bouton « Copier » à côté de chaque IP et de chaque appareil dans les 3 onglets de la popup.",
      "━━━━━━━━━━ 📋 LISTING UTILISATEURS — COPIE IP & ORDRE ━━━━━━━━━━",
      "Nouveau bouton 📋 « Copier l'IP » à côté de chaque adresse IP dans les listings Site / Telegram / Discord.",
      "Suppression du « clic long pour copier » qui bloquait la copie sur mobile — un simple clic sur l'IP ouvre toujours la popup d'infos (lookup).",
      "Ordre harmonisé : Adresse IP → badge nombre de comptes partageant l'IP → icône Copier (identique au layout fingerprint).",
      "Popup « Sessions utilisateur » : nouveau bouton copier + badge nombre de sessions distinctes.",
      "━━━━━━━━━━ 📜 SCROLL INFINI 50/50 ━━━━━━━━━━",
      "Les 3 listings (Site, Telegram, Discord) affichent désormais 50 utilisateurs à la fois au lieu de tout charger — bien plus fluide sur les comptes avec 300+ utilisateurs Telegram.",
      "Chargement automatique des 50 suivants à l'approche du bas de la liste, avec petit spinner « Chargement des suivants… ». Aucune action requise de l'utilisateur.",
      "Le compteur visible se réinitialise automatiquement quand on tape dans la recherche ou rafraîchit la liste.",
      "━━━━━━━━━━ 🎨 DISCORD — CARTE BANNIÈRE ━━━━━━━━━━",
      "Correction d'affichage : l'avatar des utilisateurs Discord sans bannière était mal positionné. La bande de bannière a maintenant toujours la même hauteur (couleur d'accent ou fond secondaire si absente), pour un layout d'avatar identique à tous les utilisateurs.",
      "━━━━━━━━━━ 🚀 ACTION REQUISE ━━━━━━━━━━",
      "Exécuter la migration SQL `20260625013002` (ajoute `visitor_uid`, `fp_canvas_hash`, `fp_webgl_hash`, `fp_audio_hash`, `fp_combined_hash` + 2 index sur `user_session_history`).",
      "Redéployer les edge functions : `admin-users` (lookup_device enrichi), `track-ip` (stockage fingerprint), `admin-telegram` & `discord-verify` (enrichissement fingerprint dans les listings).",
    ],
    files: {
      created: [
        "src/lib/deviceFingerprint.ts",
        "supabase/migrations/20260625013002_c5d933fe-a3ba-4f38-95b3-375e10594c53.sql",
      ],
      modified: [
        "src/components/AdminUsersList.tsx",
        "src/components/SharedDeviceDialog.tsx",
        "src/components/UserSessionsDialog.tsx",
        "src/components/IpTracker.tsx",
        "src/integrations/supabase/types.ts",
        "supabase/functions/admin-users/index.ts",
        "supabase/functions/admin-telegram/index.ts",
        "supabase/functions/discord-verify/index.ts",
        "supabase/functions/track-ip/index.ts",
      ],
    },
  },


  {
    version: "2.109.0",
    date: "2026-06-24",
    title: "Tarifs VIP GOLD réels CBD'EAU, marge auto & masquage accueil corrigé",
    scope: "requires-config",
    changes: [
      "━━━━━━━━━━ 💰 CBD'EAU — TARIFS VIP GOLD ━━━━━━━━━━",
      "La recherche de produits CBD'EAU affiche désormais les vrais tarifs revendeur VIP GOLD (récupérés automatiquement depuis le flux CSV officiel) au lieu d'un calcul approximatif basé sur le prix public.",
      "Nouveau champ « Remise additionnelle (%) — optionnelle » : la remise VIP GOLD est appliquée automatiquement, et tu peux ajouter une remise supplémentaire si besoin.",
      "Marge auto-préremplie : à l'ouverture d'un produit, le pourcentage entre le prix public et le prix VIP GOLD (ex. -66%) est calculé et préfilled dans le champ Marge.",
      "━━━━━━━━━━ 🏠 PAGE D'ACCUEIL ━━━━━━━━━━",
      "Correction : les produits dont l'option « Afficher sur l'accueil » est désactivée sont maintenant bien masqués pour TOUS les comptes (y compris admin) quand aucun menu n'est sélectionné. Auparavant les admins continuaient à les voir.",
      "━━━━━━━━━━ 🚀 ACTION REQUISE ━━━━━━━━━━",
      "Redéployer l'edge function `admin-cbdeau`.",
    ],
    files: {
      modified: [
        "src/components/AdminCBDEau.tsx",
        "src/pages/Index.tsx",
        "supabase/functions/admin-cbdeau/index.ts",
      ],
    },
  },

  {
    version: "2.108.1",
    date: "2026-06-24",
    title: "Pagination « Afficher 40 de plus » dans la recherche Kinguin & Bitrefill",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ ⚙️ POUR L'ADMIN ━━━━━━━━━━",
      "La recherche de produits Kinguin et Bitrefill ne plafonne plus à 40 résultats : un bouton « Afficher 40 de plus » apparaît sous la grille pour charger la page suivante, et ainsi de suite jusqu'à épuisement des résultats.",
      "Kinguin : compteur « X / Y produits » affiché sous le bouton.",
      "Bitrefill : pagination via le paramètre `skip` de l'API officielle.",
      "━━━━━━━━━━ 🚀 ACTION REQUISE ━━━━━━━━━━",
      "Redéployer l'edge function `admin-bitrefill`.",
    ],
    files: {
      modified: [
        "src/components/AdminBitrefill.tsx",
        "src/components/AdminKinguin.tsx",
        "supabase/functions/admin-bitrefill/index.ts",
      ],
    },
  },



  {
    version: "2.108.0",
    date: "2026-06-24",
    title: "Livraison Kinguin automatisée, persistance des liaisons & faille « achat gratuit » corrigée",
    scope: "requires-config",
    changes: [
      "━━━━━━━━━━ ✨ NOUVEAUTÉS KINGUIN ━━━━━━━━━━",
      "Livraison automatique Kinguin alignée sur Bitrefill : à la validation du paiement, la clé est achetée via l'API Kinguin et postée directement dans le ticket de support de la commande.",
      "Notification claire dans le ticket sur le statut de la livraison Kinguin (succès avec clé, échec, relivraison en cours) — fini les tickets vides en cas de problème.",
      "Bouton « Relivrer » côté admin sur les tickets Kinguin : permet de relancer la livraison si elle a échoué (ex. solde Kinguin API insuffisant au moment du paiement).",
      "━━━━━━━━━━ 🛠️ ÉDITION PRODUITS KINGUIN ━━━━━━━━━━",
      "Les variantes liées à un produit Kinguin conservent désormais leur liaison même après modification du produit (prix, nom, ordre…). Plus besoin de tout reconfigurer.",
      "Nouveau badge violet cliquable sous chaque variante liée : « 🔗 Lié à Kinguin #ID » avec le pourcentage de marge configuré et un lien direct vers la fiche Kinguin officielle.",
      "━━━━━━━━━━ 🔒 SÉCURITÉ ━━━━━━━━━━",
      "Faille critique corrigée : il était possible d'obtenir une clé Kinguin ou un code Bitrefill gratuitement en appelant directement les fonctions de livraison avec un identifiant de commande non payée. Désormais le statut « payée » est vérifié systématiquement et seules les fonctions internes peuvent déclencher la livraison.",
      "━━━━━━━━━━ 👤 POUR LES UTILISATEURS ━━━━━━━━━━",
      "Le bouton « Relivrer » n'est jamais visible côté utilisateur, y compris pour les comptes Admin consultant leur propre ticket.",
      "━━━━━━━━━━ 🚀 ACTION REQUISE ━━━━━━━━━━",
      "Redéployer les edge functions `kinguin-fulfill`, `bitrefill-fulfill`, `admin-shop` et `support-tickets`.",
    ],
    files: {
      modified: [
        "src/components/AdminProductsSection.tsx",
        "src/hooks/useShopData.ts",
        "supabase/functions/admin-shop/index.ts",
        "supabase/functions/bitrefill-fulfill/index.ts",
        "supabase/functions/kinguin-fulfill/index.ts",
        "supabase/functions/support-tickets/index.ts",
      ],
    },
  },



  {
    version: "2.107.0",
    date: "2026-06-23",
    title: "Intégration Bitrefill complète, archivage commandes/tickets & réordonnancement variantes",
    scope: "requires-config",
    changes: [
      "━━━━━━━━━━ ✨ NOUVEAUTÉ MAJEURE : INTÉGRATION BITREFILL ━━━━━━━━━━",
      "Nouvel outil « Bitrefill API » dans le panel Admin > Outils permettant de configurer le token de la Personal API Bitrefill et de profiter de la liaison à la boutique.",
      "Nouvelle page Admin Bitrefill : recherche du catalogue Bitrefill (cartes cadeaux, recharges, eSIM, etc.), filtre par pays, aperçu des produits avec image, pays, nombre de montants disponibles et indicateur de rupture.",
      "Import d'un produit Bitrefill dans la boutique en un clic, avec création automatique des déclinaisons de prix correspondant aux packages disponibles (chaque montant = une variante).",
      "Livraison automatique : nouvelle Edge Function `bitrefill-fulfill` qui, dès qu'un paiement est validé sur un produit synchronisé Bitrefill, achète le code/PIN/lien via l'API (`payment_method: balance`) et le poste dans le ticket de support de la commande.",
      "Création (ou réutilisation) automatique d'un ticket support à la livraison Bitrefill, avec le code/PIN/lien envoyé au client dans la conversation.",
      "Bouton « Relivrer » côté admin sur les tickets : permet de relancer la livraison Bitrefill si elle a échoué (ex. solde insuffisant au moment du paiement).",
      "Bouton « Edit » à côté du Refresh sur la page Admin Bitrefill : ouvre un dialog pour cocher/décocher les packages à importer et ajuster la marge, puis recrée les variantes du produit importé.",
      "Bouton Refresh sur les produits importés : resynchronise le prix du produit ET de toutes ses variantes selon les tarifs Bitrefill du moment + marge configurée.",
      "━━━━━━━━━━ ✨ AUTRES NOUVEAUTÉS ━━━━━━━━━━",
      "Système d'archivage complet pour les commandes et les tickets : un élément archivé disparaît des listes actives et se retrouve dans une section dédiée.",
      "Possibilité de réordonner les déclinaisons de prix (types et variantes) directement sur la page d'ajout/modification d'un produit, via flèches haut/bas.",
      "━━━━━━━━━━ 👤 POUR LES UTILISATEURS ━━━━━━━━━━",
      "Les tickets affichent systématiquement un message clair sur le statut de livraison Bitrefill (succès avec code, échec, relivraison en cours) au lieu de rester vides en cas de problème.",
      "Le bouton « Relivrer » n'est jamais visible côté utilisateur, même pour les comptes Admin consultant leur propre ticket.",
      "━━━━━━━━━━ ⚙️ POUR L'ADMIN ━━━━━━━━━━",
      "Nouvelles sections « Commandes archivées » et « Tickets archivés » dans Service Client, avec widgets dédiés et boutons Archiver / Désarchiver sur chaque ligne et dans l'en-tête du chat.",
      "Ouvrir un ticket depuis « Mes commandes » donne désormais accès aux mêmes fonctions admin que depuis « Mes tickets » (vue unifiée via AdminTickets).",
      "━━━━━━━━━━ 🐛 CORRECTIONS BITREFILL ━━━━━━━━━━",
      "Page Admin Bitrefill réparée : bug du `<Select>` pays (valeur vide interdite) corrigé via une valeur sentinelle `any`.",
      "Prix Bitrefill enfin corrects en EUR : la Personal API renvoie dans la devise du compte (souvent BTC en satoshis). Le backend récupère la devise via `/account` et convertit en EUR avant import/sync.",
      "Images des produits Bitrefill enfin affichées : l'API renvoie un slug Cloudinary, désormais converti en URL complète côté backend, avec fallback gradient néon et plusieurs noms de champ supportés.",
      "Jointure cassée dans `bitrefill-fulfill` (FK `products:product_id` inexistante) corrigée : la livraison automatique n'échoue plus silencieusement avant d'écrire dans le ticket.",
      "━━━━━━━━━━ 🐛 AUTRES CORRECTIONS ━━━━━━━━━━",
      "Navigation incohérente entre Mes commandes ↔ Mes tickets corrigée (mêmes contrôles partout).",
      "━━━━━━━━━━ 🚀 ACTION REQUISE ━━━━━━━━━━",
      "Appliquer les migrations SQL fournies (table de config Bitrefill + colonnes `archived_at` sur `orders` et `support_tickets` + index).",
      "Ajouter le secret `BITREFILL_API_TOKEN` (ou configurer le token depuis la page Admin > Outils > Bitrefill API).",
      "Redéployer les edge functions `admin-bitrefill`, `bitrefill-fulfill`, `admin-shop`, `support-tickets`.",
    ],
    files: {
      created: [
        "src/components/AdminBitrefill.tsx",
        "supabase/functions/admin-bitrefill/index.ts",
        "supabase/functions/bitrefill-fulfill/index.ts",
        "supabase/migrations/20260623023314_9e0f03f9-893d-46b7-a2b4-a87c0d37391d.sql",
        "supabase/migrations/20260623040311_4f7b19f0-fe67-448c-a885-81fb28e787ba.sql",
      ],
      modified: [
        "src/components/AdminBottomNav.tsx",
        "src/components/AdminCustomerService.tsx",
        "src/components/AdminOrders.tsx",
        "src/components/AdminPanel.tsx",
        "src/components/AdminProductsSection.tsx",
        "src/components/AdminTickets.tsx",
        "src/components/AdminTools.tsx",
        "src/integrations/supabase/types.ts",
        "supabase/functions/admin-shop/index.ts",
        "supabase/functions/support-tickets/index.ts",
      ],
    },
  },


  {
    version: "2.106.0",
    date: "2026-06-21",
    title: "Solde de points & récompenses de parrainage",
    scope: "requires-config",
    changes: [
      "━━━━━━━━━━ ✨ NOUVEAUTÉ ━━━━━━━━━━",
      "Les utilisateurs disposent désormais d'un solde de points sur leur compte (commence à 0) et peuvent gagner des points en atteignant les paliers de parrainage.",
      "━━━━━━━━━━ 👤 POUR LES UTILISATEURS ━━━━━━━━━━",
      "Nouveau widget « Solde de points » sur la page Profil, présenté comme le solde du wallet.",
      "Le solde du wallet et le solde de points se rafraîchissent automatiquement à chaque retour sur la page Profil, sans rechargement.",
      "Sur la page Parrainage, dès qu'un nouveau palier est atteint, un bouton « Récupérer mes gains » se débloque pour ajouter les points au solde.",
      "Les gains non récupérés se cumulent : si plusieurs paliers sont franchis sans réclamation, tout est versé en une seule fois lors de la récupération.",
      "Chaque palier ne peut être réclamé qu'une seule fois (anti double-récupération).",
      "Les utilisateurs Telegram non liés à un compte du site ne peuvent pas réclamer leurs gains tant qu'ils n'ont pas associé leur profil à un compte utilisateur.",
      "━━━━━━━━━━ 🎨 UI ━━━━━━━━━━",
      "Barre de progression des paliers : seules les icônes des paliers sont affichées (les titres débordaient les uns sur les autres).",
      "Le nombre d'invitations requis pour chaque palier est affiché sous son icône.",
      "Le bouton « Gagner » du widget points est remplacé par un bouton « Gifts (bientôt) » avec une icône cadeau, désactivé (fonctionnalité à venir).",
      "━━━━━━━━━━ ⚙️ POUR L'ADMIN ━━━━━━━━━━",
      "Dans le panel admin Parrainage, chaque palier dispose désormais d'un champ « Points » permettant de paramétrer la récompense attribuée à l'utilisateur lorsqu'il atteint ce palier.",
      "━━━━━━━━━━ 🚀 ACTION REQUISE ━━━━━━━━━━",
      "Appliquer la migration SQL fournie : ajout de la colonne `points_balance` sur les profils, de la colonne `reward_points` sur les paliers de parrainage, et de la table `referral_claims` pour tracer les récupérations.",
      "Redéployer les edge functions `admin-referral-tiers`, `user-referral` et `auth-login`.",
    ],
    files: {
      created: [
        "supabase/migrations/20260621130240_191ffb96-5f13-4027-a3fd-a0ac476fdf69.sql",
      ],
      modified: [
        "src/components/AdminReferrals.tsx",
        "src/components/ProfileSection.tsx",
        "src/hooks/useAuth.tsx",
        "src/pages/ReferralsPage.tsx",
        "supabase/functions/admin-referral-tiers/index.ts",
        "supabase/functions/auth-login/index.ts",
        "supabase/functions/user-referral/index.ts",
      ],
    },
  },



  {
    version: "2.105.6",
    date: "2026-06-21",
    title: "Popup d'installation PWA mobile",
    scope: "requires-config",
    changes: [
      "━━━━━━━━━━ ✨ NOUVEAUTÉ ━━━━━━━━━━",
      "Une nouvelle popup peut proposer automatiquement aux visiteurs sur mobile d'installer l'application sur leur écran d'accueil.",
      "━━━━━━━━━━ 📱 POUR LES VISITEURS ━━━━━━━━━━",
      "Sur Android, un bouton « Installer maintenant » permet l'installation en un clic quand le navigateur le supporte.",
      "Sur iPhone et iPad, les instructions s'adaptent au navigateur utilisé (Safari, Chrome, Firefox, Edge) pour guider l'ajout à l'écran d'accueil.",
      "La popup est ignorée pour les visiteurs déjà dans l'application installée, ceux qui utilisent Telegram, et ceux qui l'ont fermée récemment (7 jours).",
      "━━━━━━━━━━ ⚙️ POUR L'ADMIN ━━━━━━━━━━",
      "Dans le panel admin, onglet Website → Application, une nouvelle option « Popup d'installation » permet d'activer ou de désactiver cette notification.",
      "Cette option est désactivée par défaut : rien ne change pour tes visiteurs tant que tu ne l'actives pas.",
      "━━━━━━━━━━ 🚀 ACTION REQUISE ━━━━━━━━━━",
      "Appliquer la migration SQL `20260621025823_*.sql` (ajoute la colonne `pwa_install_prompt_enabled` sur `site_settings`).",
      "Redéployer l'edge function `admin-website` (lecture/écriture du nouveau réglage).",
    ],
    files: {
      created: [
        "src/components/PwaInstallPrompt.tsx",
        "supabase/migrations/20260621025823_a1dde5d9-9520-493c-9022-346e896b642c.sql",
      ],
      modified: [
        "src/App.tsx",
        "src/components/AdminWebsite.tsx",
        "src/hooks/useSiteMeta.ts",
        "src/integrations/supabase/types.ts",
        "supabase/functions/admin-website/index.ts",
      ],
    },
  },


  {
    version: "2.105.5",
    date: "2026-06-20",
    title: "Sync Remix — template admin réaligné sur le workflow réel (v2.104.0 → v2.105.4)",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 🐛 CORRECTION ━━━━━━━━━━",
      "Le bouton « Copier le workflow » du panel admin Sync Remix livrait une version obsolète du fichier `sync-from-upstream.yml` (8 lignes en retard sur le template officiel utilisé en interne).",
      "Conséquence : les remix qui copiaient le workflow depuis l'admin n'installaient pas le second workflow optionnel `deploy-edge-functions.yml` et lisaient des commentaires d'en-tête incorrects sur le redéploiement des edge functions.",
      "━━━━━━━━━━ ✅ CE QUI EST CORRIGÉ ━━━━━━━━━━",
      "Le fichier copié depuis l'admin est désormais strictement identique au template officiel : il inclut la copie automatique de `deploy-edge-functions.yml` à chaque sync.",
      "Les instructions affichées dans l'admin sont réécrites pour couvrir tout ce qui a changé entre v2.104.0 et v2.105.4 : fusion intelligente de config.toml, suppression des edge functions retirées, synchronisation des pointeurs `.asset.json`, règle des CSS globales dans `src/styles/global-overrides.css`, étape « ouvrir l'éditeur Lovable » pour redéployer les edge functions sur Lovable Cloud, application manuelle des migrations SQL.",
      "L'admin affiche maintenant explicitement la plage de versions couverte par le template à côté du dernier tag disponible.",
      "━━━━━━━━━━ ✅ AUCUNE ACTION REQUISE ━━━━━━━━━━",
      "Au prochain Run du workflow, la version corrigée sera automatiquement installée dans le remix. Pour les remix qui copient à la main : recopier le workflow depuis l'admin une fois.",
    ],
    files: {
      modified: [
        "sync-from-upstream.yml",
        "src/components/AdminSyncTemplate.tsx",
        "src/data/changelogs.ts",
      ],
    },
  },

  {
    version: "2.105.4",
    date: "2026-06-20",
    title: "Admin Blog : recherche, filtres et catégorie hiérarchique",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 🔎 RECHERCHE ━━━━━━━━━━",
      "Nouvelle barre de recherche dans la liste des articles du panel admin : filtre instantané par titre, extrait ou slug avec bouton pour effacer.",
      "━━━━━━━━━━ 🎛️ FILTRES ━━━━━━━━━━",
      "Filtre Statut (Tous / Publiés / Brouillons) et Tri (Plus récents, Plus anciens, Titre A→Z, Titre Z→A, Vues décroissantes) regroupés sur une même ligne avec libellés clairs.",
      "Filtre Catégorie déplacé sur sa propre ligne avec pastilles rapides « Toutes » et « Sans catégorie ».",
      "━━━━━━━━━━ 🗂️ HIÉRARCHIE ━━━━━━━━━━",
      "Sélecteur de catégorie en cascade identique à celui de l'éditeur d'article : navigation niveau par niveau, chemin complet affiché sous forme de fil d'Ariane.",
      "Sélectionner une catégorie parente liste maintenant tous les articles de la catégorie ET de toutes ses sous-catégories descendantes.",
      "━━━━━━━━━━ 🧰 CONFORT ━━━━━━━━━━",
      "Compteur « X / Y articles » et bouton « Réinitialiser » apparaissant dès qu'un filtre est actif, pour repartir d'un état neutre en un clic.",
      "Encadré dédié regroupant recherche et filtres pour une lecture plus claire sur mobile.",
    ],
    files: {
      modified: [
        "src/components/AdminBlog/AdminBlogPosts.tsx",
      ],
    },
  },

  {
    version: "2.105.3",
    date: "2026-06-19",
    title: "Blog : accès direct via /blog et recherche d'articles",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 🌐 NAVIGATION ━━━━━━━━━━",
      "L'accueil du blog est désormais accessible directement via l'URL /blog.",
      "━━━━━━━━━━ 🔎 RECHERCHE ━━━━━━━━━━",
      "Ajout d'une barre de recherche sur la page d'accueil du blog, placée entre les catégories et les derniers articles.",
      "La recherche filtre instantanément par titre, extrait et nom de l'auteur, avec un bouton pour effacer la saisie.",
    ],
    files: {
      modified: [
        "src/pages/blog/BlogHomePage.tsx",
      ],
    },
  },

  {
    version: "2.105.2",
    date: "2026-06-19",
    title: "Forums & Blogs : guide démarrage, UI admin améliorée et retour hiérarchique",
    scope: "source-only",
    changes: [
      "━━━━━━━━━━ ✨ CONTENU BLOG ━━━━━━━━━━",
      "L'article « Démarrage — 1ère Étape » a été enrichi d'un guide complet pour utiliser le panel admin avec PMv2.",
      "Étape 1 : personnalisation du site web dans Website / Site (titre, slogan, bannière, vidéos, vue produits, thème, liens sociaux).",
      "Étape 2 : personnalisation de l'application installable dans Website / Application (icône PWA, nom, description, couleurs système, mode d'affichage).",
      "━━━━━━━━━━ 🛠️ PANEL ADMIN — ARTICLES ━━━━━━━━━━",
      "Les boutons Publier/Masquer, Modifier et Supprimer des articles sont plus grands et mieux espacés pour une utilisation mobile plus confortable.",
      "La liste des articles affiche désormais directement la catégorie et l'arborescence complète de l'article (catégories parentes et sous-catégories) sans ouvrir l'édition.",
      "━━━━━━━━━━ 🛠️ PANEL ADMIN — CATÉGORIES ━━━━━━━━━━",
      "Les catégories et sous-catégories peuvent être réordonnées par glisser-déposer (cliquer et glisser), comme les autres listes du panel admin.",
      "Chaque catégorie parente dispose de son propre bloc visuel ; ses sous-catégories sont regroupées et liées à l'intérieur de ce bloc.",
      "Les lignes de catégories sont plus hautes et la poignée de drag plus large pour faciliter le déplacement sur mobile.",
      "━━━━━━━━━━ 🌐 NAVIGATION PUBLIQUE ━━━━━━━━━━",
      "Sur la page d'une catégorie, le bouton retour remonte maintenant vers la catégorie parente (ou l'accueil du blog si c'est une racine), au lieu de toujours revenir à l'accueil du blog.",
      "━━━━━━━━━━ 🚀 ACTION REQUISE ━━━━━━━━━━",
      "Appliquer la migration SQL `20260619181050_*.sql` (mise à jour du contenu de l'article « Démarrage — 1ère Étape », idempotente). Spécifique au projet source — les remix peuvent ignorer.",
    ],
    files: {
      created: [
        "supabase/migrations/20260619181050_4fbed77a-8962-4b9e-bb35-92a91657eb1a.sql",
      ],
      modified: [
        "src/components/AdminBlog/AdminBlogPosts.tsx",
        "src/components/AdminBlog/AdminBlogCategories.tsx",
        "src/pages/blog/BlogCategoryPage.tsx",
      ],
    },
  },

  {
    version: "2.105.1",
    date: "2026-06-19",
    title: "Blog : chargement plus fluide, vues uniques, sélecteur de catégories en cascade",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ ✨ AMÉLIORATIONS BLOG ━━━━━━━━━━",
      "Les catégories parentes affichent désormais aussi les articles de toutes leurs sous-catégories (récursif).",
      "Plus de page blanche / erreur fugace à l'ouverture d'un article : retry automatique sur cold start des Edge Functions et remise à zéro de l'état au changement d'article.",
      "Compteur de vues : une seule vue comptée par utilisateur connecté ou par visiteur (identifiant local), au lieu d'une vue à chaque rechargement.",
      "Page d'accueil du blog : l'arborescence des catégories est repliée par défaut ; seul le palier cliqué se déroule pour afficher ses sous-catégories.",
      "━━━━━━━━━━ 🛠️ PANEL ADMIN ━━━━━━━━━━",
      "Sélecteur de catégories en cascade : seules les catégories racines apparaissent d'abord, puis une nouvelle liste à chaque niveau pour parcourir l'arborescence.",
      "Appliqué à la création/édition de catégories (choix du parent) et à la création/édition d'articles (choix de la catégorie de destination).",
      "━━━━━━━━━━ 🚀 ACTION REQUISE ━━━━━━━━━━",
      "Appliquer la migration SQL `20260619112900_*.sql` (table `blog_post_views` + index uniques partiels user/visiteur, RLS deny-all, GRANT service_role).",
      "Redéployer l'edge function `blog-public` (support `category_ids[]`, dédup vues via `visitor_id`/`session_token`).",
    ],
    files: {
      created: [
        "src/components/blog/CategoryCascader.tsx",
        "supabase/migrations/20260619112900_f220fc5f-9b3a-4b64-b66a-eae5dfce06b3.sql",
      ],
      modified: [
        "supabase/functions/blog-public/index.ts",
        "src/pages/blog/BlogHomePage.tsx",
        "src/pages/blog/BlogCategoryPage.tsx",
        "src/pages/blog/BlogPostPage.tsx",
        "src/components/blog/BlogCategoryTree.tsx",
        "src/components/AdminBlog/AdminBlogCategories.tsx",
        "src/components/AdminBlog/AdminBlogPostEditor.tsx",
      ],
    },
  },


  {
    version: "2.105.0",
    date: "2026-06-18",
    title: "Nouveau module Forums & Blogs + suppression de la page Nos Fonctionnalités",
    scope: "requires-config",
    changes: [
      "━━━━━━━━━━ ✨ CE QUI CHANGE POUR TOI ━━━━━━━━━━",
      "Nouvelle section publique « Forums & Blogs » accessible depuis la page Infos.",
      "Page d'accueil du blog avec arborescence de catégories (illimitée) et derniers articles.",
      "Page catégorie avec sous-catégories et liste d'articles, breadcrumb implicite.",
      "Page article avec image de couverture, contenu markdown (gras, italique, souligné, barré, liens, code, retours à la ligne) et section commentaires.",
      "Les utilisateurs connectés peuvent commenter ; rate-limit serveur (5 commentaires/minute).",
      "Les utilisateurs et l'admin peuvent supprimer leurs commentaires ; l'admin peut aussi masquer.",
      "━━━━━━━━━━ 🛠️ PANEL ADMIN ━━━━━━━━━━",
      "Nouveau widget « Forums & Blogs » dans le Dashboard admin.",
      "Gestion des catégories : création, édition, suppression, parent illimité (arborescence).",
      "Gestion des articles : éditeur markdown avec aperçu, brouillon/publié, image de couverture, auteur, extrait.",
      "Modération des commentaires : masquer/afficher, supprimer.",
      "Compte Demo Admin : tous les champs et boutons d'écriture sont désactivés (lecture seule).",
      "━━━━━━━━━━ 🗑️ SUPPRESSION ━━━━━━━━━━",
      "La page « Nos Fonctionnalités » (`/features`) a été entièrement supprimée du code, des routes et du menu Infos.",
      "━━━━━━━━━━ 🛡️ SÉCURITÉ ━━━━━━━━━━",
      "Tables `blog_categories`, `blog_posts`, `blog_comments` créées avec RLS : lecture publique limitée aux contenus publiés / non masqués, écritures uniquement via edge functions avec service_role.",
      "Edge functions admin (`admin-blog`) valident le token de session + grade Admin.",
      "Affichage du contenu via `markdownUser` : HTML brut neutralisé, liens restreints à http(s)/mailto.",
      "━━━━━━━━━━ 🚀 ACTION REQUISE APRÈS REMIX ━━━━━━━━━━",
      "1. Appliquer les migrations SQL `20260618211008_*.sql` (création des tables `blog_categories`, `blog_posts`, `blog_comments` + RLS + triggers updated_at) et `20260619110252_*.sql` (GRANTs publics SELECT).",
      "2. Déployer les 3 nouvelles edge functions : `admin-blog`, `blog-public`, `blog-comments`.",
      "3. Aucun secret supplémentaire requis (réutilise SUPABASE_SERVICE_ROLE_KEY déjà présent).",
      "4. Créer une première catégorie via Panel admin → Forums & Blogs → Catégories pour commencer.",
    ],
    files: {
      created: [
        "supabase/functions/admin-blog/index.ts",
        "supabase/functions/blog-public/index.ts",
        "supabase/functions/blog-comments/index.ts",
        "supabase/migrations/20260618211008_c520dded-be70-4da1-8cd5-6377fac24338.sql",
        "supabase/migrations/20260619110252_46b4172b-548a-4aa7-b7a8-e0a330bd8b32.sql",
        "src/lib/blog.ts",
        "src/pages/blog/BlogHomePage.tsx",
        "src/pages/blog/BlogCategoryPage.tsx",
        "src/pages/blog/BlogPostPage.tsx",
        "src/components/blog/BlogCategoryTree.tsx",
        "src/components/blog/BlogPostCard.tsx",
        "src/components/blog/BlogComments.tsx",
        "src/components/AdminBlog/AdminBlog.tsx",
        "src/components/AdminBlog/AdminBlogCategories.tsx",
        "src/components/AdminBlog/AdminBlogPosts.tsx",
        "src/components/AdminBlog/AdminBlogPostEditor.tsx",
        "src/components/AdminBlog/AdminBlogComments.tsx",
      ],
      modified: [
        "src/App.tsx",
        "src/components/FAQSection.tsx",
        "src/components/AdminPanel.tsx",
        "src/components/AdminDashboard.tsx",
        "src/components/AdminBottomNav.tsx",
        "src/data/changelogs.ts",
        ".lovable/changelog-technical.md",
      ],
      deleted: [
        "src/pages/FeaturesPage.tsx",
      ],
    },
  },


  {
    version: "2.104.12",
    date: "2026-06-18",
    title: "Mise en forme Discord dans les avis, le chat groupe et les tickets support",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ ✨ CE QUI CHANGE POUR TOI ━━━━━━━━━━",
      "Les zones de texte écrites par les utilisateurs supportent désormais une mise en forme simple inspirée de Discord : gras, italique, souligné, barré, liens masqués, blocs de code et retours à la ligne.",
      "Les avis sur les produits affichent les commentaires formatés avec cette syntaxe.",
      "Les messages du chat groupe et les réponses du support ticket appliquent la même mise en forme.",
      "━━━━━━━━━━ 🛡️ SÉCURITÉ ━━━━━━━━━━",
      "Le HTML brut est automatiquement neutralisé dans les zones où le markdown est activé : les balises ne sont pas interprétées, ce qui bloque les tentatives d'injection (XSS).",
      "Seule la syntaxe markdown autorisée produit du HTML de confiance côté affichage.",
      "━━━━━━━━━━ ✅ AUCUNE ACTION REQUISE ━━━━━━━━━━",
      "Rien à configurer. La fonction est disponible dès cette version pour les utilisateurs.",
    ],
    files: {
      created: [
        "src/lib/markdownUser.ts",
      ],
      modified: [
        "src/components/ProductReviews.tsx",
        "src/components/AllReviews.tsx",
        "src/components/UserTicketChat.tsx",
        "src/pages/GroupChatPage.tsx",
        "src/data/changelogs.ts",
      ],
    },
  },



  {
    version: "2.104.11",
    date: "2026-06-18",
    title: "Suivi des mises à jour plus fiable — rien ne sera oublié d'une version à l'autre",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ ✨ CE QUI CHANGE POUR TOI ━━━━━━━━━━",
      "La page Nouveautés reste exactement comme avant : claire, sans jargon, orientée bénéfice.",
      "En coulisses, un second carnet de bord plus détaillé est désormais tenu à jour automatiquement à chaque modification du projet.",
      "Résultat : moins d'oublis entre deux versions, et les correctifs reportés sur tes autres projets (remix) arrivent plus complets.",
      "━━━━━━━━━━ 🧠 COMMENT ÇA MARCHE ━━━━━━━━━━",
      "À chaque changement, deux entrées sont créées en même temps avec le même numéro de version : une pour toi (lisible), une pour l'assistant (technique).",
      "Avant chaque modification, l'assistant relit son carnet technique pour ne pas répéter une erreur passée (par ex. une fonction backend non redéployée, une migration oubliée, un secret manquant).",
      "━━━━━━━━━━ ✅ AUCUNE ACTION REQUISE ━━━━━━━━━━",
      "Rien à configurer. C'est une amélioration de processus interne.",
    ],
    files: {
      created: [
        ".lovable/changelog-technical.md",
      ],
      modified: [
        "src/data/changelogs.ts",
        ".lovable/memory/index.md",
        ".lovable/memory/features/changelog-system.md",
      ],
    },
  },



  {
    version: "2.104.10",
    date: "2026-06-18",
    title: "Sync remix — workflow optionnel pour les edge functions (correction tokens Lovable Cloud)",
    scope: "requires-config",
    changes: [
      "━━━━━━━━━━ 🚀 WORKFLOW DEPLOY-EDGE-FUNCTIONS (OPTIONNEL) ━━━━━━━━━━",
      "Ajout d'un workflow GitHub Actions `deploy-edge-functions.yml` qui déploie automatiquement les edge functions Supabase à chaque push sur `main`, mais UNIQUEMENT si le remix utilise un backend Supabase connecté manuellement.",
      "🔴 Lovable Cloud : les tokens `SUPABASE_ACCESS_TOKEN` et `SUPABASE_PROJECT_ID` ne sont pas exposés dans les dépôts créés par Lovable. Le workflow est donc skipped gracieusement sur Lovable Cloud — il ne casse rien et ne consomme pas de build minutes.",
      "Pour Lovable Cloud, les edge functions doivent être déployées via l'éditeur Lovable ou par l'IA (outil interne `supabase--deploy_edge_functions`), pas par GitHub Actions.",
      "━━━━━━━━━━ 🔄 PROPAGATION AUX REMIX ━━━━━━━━━━",
      "Le workflow de sync (`sync-from-upstream.yml`) copie ce fichier dans `.github/workflows/` de chaque remix à chaque sync. Il est inoffensif sur Lovable Cloud et devient actif si le remix migre vers un backend Supabase externe.",
      "━━━━━━━━━━ 🚀 ACTION REQUISE (backend Supabase externe uniquement) ━━━━━━━━━━",
      "Sur GitHub, repo du remix → Settings → Secrets and variables → Actions → Repository secrets, ajouter :",
      "• `SUPABASE_ACCESS_TOKEN` (généré depuis le dashboard Supabase du projet externe)",
      "• `SUPABASE_PROJECT_ID` (ref du projet Supabase externe)",
      "Sur Lovable Cloud : aucun secret à ajouter, mais il faut déployer les edge functions manuellement via Lovable après chaque merge qui en ajoute ou en modifie.",
      "━━━━━━━━━━ 🛡️ RÈGLE PROCESS ━━━━━━━━━━",
      "Toute nouvelle edge function ajoutée au projet doit être considérée comme non déployée automatiquement après un merge GitHub sur Lovable Cloud. Prévoir un fallback UI ou une étape de déploiement manuel Lovable Cloud.",
    ],
    files: {
      created: [
        ".github/workflows-template-for-remix/deploy-edge-functions.yml",
      ],
      modified: [
        ".github/workflows-template-for-remix/sync-from-upstream.yml",
        ".github/workflows-template-for-remix/README.md",
        "src/data/changelogs.ts",
      ],
    },
  },




  {
    version: "2.104.9",
    date: "2026-06-18",
    title: "Page de connexion — bouton Telegram/Discord restauré sur les remix après sync GitHub",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 🐛 BOUTON TELEGRAM INVISIBLE APRÈS SYNC ━━━━━━━━━━",
      "Sur un remix qui venait d'être mis à jour via la sync GitHub, le bouton « Continuer avec Telegram » (et celui Discord) n'apparaissait plus sur la page de connexion, alors que le bot Telegram était correctement configuré côté admin.",
      "Cause racine : l'edge function `auth-providers-status` (ajoutée en v2.104.4) qui retourne les deux booléens d'affichage des boutons est bien copiée par la sync GitHub, mais les edge functions Supabase ne sont PAS automatiquement (re)déployées par un merge GitHub — seul un commit via Lovable déclenche le déploiement.",
      "Conséquence : `supabase.functions.invoke('auth-providers-status')` renvoyait une erreur (fonction inconnue), `providers` restait à `null`, et la condition `providers?.telegram_enabled` masquait les deux boutons.",
      "━━━━━━━━━━ ✅ CORRECTIF ━━━━━━━━━━",
      "Fallback ajouté dans `ProfileSection` : si l'appel à `auth-providers-status` échoue (erreur réseau ou fonction non déployée), on affiche les deux boutons OAuth par défaut. Si rien n'est configuré côté admin, le flux échouera proprement à la prochaine étape — au lieu de masquer un bouton qui est en fait configuré.",
      "━━━━━━━━━━ 🛡️ RÈGLE PROCESS ━━━━━━━━━━",
      "Toute nouvelle edge function ajoutée à un changelog `safe-remix` doit prévoir un fallback côté UI : la sync GitHub ne redéploie pas les edge functions automatiquement, il y a donc une fenêtre où le code front-end est à jour mais l'edge function ne répond pas encore.",
    ],
    files: {
      modified: [
        "src/components/ProfileSection.tsx",
        "src/data/changelogs.ts",
      ],
    },
  },



  {
    version: "2.104.8",
    date: "2026-06-18",
    title: "Rattrapage sync remix — tables Discord manquantes et règles CSS globales protégées",
    scope: "requires-config",
    changes: [
      "━━━━━━━━━━ 🪟 LISTES DÉROULANTES & MODALES ━━━━━━━━━━",
      "Les listes déroulantes (sélecteurs de serveur, salon, rôle, durée de bannissement, etc.) s'ouvrent désormais toujours par-dessus les fenêtres et pop-ups d'administration sur TOUS les remix.",
      "Cause profonde : le fichier de style principal était volontairement exclu de la sync GitHub (pour préserver le branding de chaque remix), donc toute règle CSS globale ajoutée n'arrivait jamais aux remix.",
      "Solution : création d'un fichier dédié `src/styles/global-overrides.css` (non protégé par la sync) qui contient désormais toutes les règles globales à propager. Importé automatiquement au démarrage.",
      "━━━━━━━━━━ 🗄️ RATTRAPAGE TABLES DISCORD ━━━━━━━━━━",
      "Plusieurs entrées de changelog précédentes (auto-post produits Discord, auto-post changelogs Discord, sécurité auto-post) ne listaient pas le fichier SQL associé dans `files.created`.",
      "Conséquence : la sync GitHub copiait bien le code, mais le script qui applique les migrations dans la base de données du remix ne savait pas qu'il y avait des tables à créer — résultat, listes vides ou erreurs silencieuses sur l'auto-post Discord côté remix.",
      "Les entrées concernées (v2.103.0 et v2.104.2) ont été corrigées rétroactivement pour inclure leurs migrations SQL.",
      "━━━━━━━━━━ 🚀 ACTION REQUISE SUR LES REMIX EXISTANTS ━━━━━━━━━━",
      "Pour un remix déjà sur v2.104.7 sans ces tables, appliquer (idempotent) les migrations : `20260617013931_*.sql`, `20260617015841_*.sql`, `20260618170617_*.sql`, `20260617184814_*.sql`. Toutes sont `CREATE TABLE IF NOT EXISTS` — aucun risque de doublon.",
      "Vérifier ensuite que le secret `SUPABASE_DB_URL` est bien défini dans les secrets GitHub du repo remix : sans lui, le workflow `apply-migrations` ne tournera pas et chaque nouvelle migration sera silencieusement ignorée à l'avenir.",
      "━━━━━━━━━━ 🛡️ RÈGLE PROCESS ━━━━━━━━━━",
      "Toute migration SQL doit désormais figurer dans `files.created` de son entrée changelog, sinon elle est invisible pour la sync remix.",
      "Toute règle CSS globale doit aller dans `src/styles/global-overrides.css`, pas dans `src/index.css` (ce dernier est figé par remix).",
      "Un scope `requires-config` ne doit JAMAIS faire exclure du code de la sync : tout le code part normalement, seules les étapes manuelles (secret, bucket, config) sont listées dans le bloc « ACTION REQUISE ».",
    ],
    files: {
      created: [
        "src/styles/global-overrides.css",
      ],
      modified: [
        "src/main.tsx",
        "src/data/changelogs.ts",
      ],
    },
  },



  {
    version: "2.104.7",
    date: "2026-06-18",
    title: "Vérification Discord des produits — pagination pour éviter les timeouts",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 🛠️ CORRECTION VÉRIFICATION DISCORD PRODUITS ━━━━━━━━━━",
      "Le bouton « Vérifier les produits Discord » / « Vérifier les posts » ne timeout plus sur les grandes boutiques.",
      "L'Edge Function discord-product-autopost-verify est désormais paginée : elle traite les produits par lots configurables (max 20) et renvoie un offset pour la suite.",
      "Le client AdminProducts appelle la fonction en boucle jusqu'à épuisement de la file de tâches (done: true), avec une barre de progression dans le toast.",
      "Tâches gérées : mise à jour des posts existants, suppression des posts orphelins, republication des posts manquants, création des nouveaux produits.",
      "Délai de 250 ms entre chaque appel Discord pour respecter les rate-limits.",
      "Compteurs retournés : total_tasks, processed, reposted, updated, deleted, failed.",
      "━━━━━━━━━━ 🚀 ACTION REQUISE ━━━━━━━━━━",
      "Redéployer l'edge function `discord-product-autopost-verify`.",
    ],
    files: {
      modified: [
        "supabase/functions/discord-product-autopost-verify/index.ts",
        "src/components/AdminProducts.tsx",
        "src/data/changelogs.ts",
      ],
    },
  },

  {
    version: "2.104.6",
    date: "2026-06-18",
    title: "Sync Remix auto-versionné et notifications toast retravaillées",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 🔄 SYNC REMIX ━━━━━━━━━━",
      "Le workflow GitHub affiché dans le panel Admin mentionne désormais automatiquement la dernière version disponible dans le changelog admin.",
      "Fin des oublis de version dans le template de sync : la ligne « Version source à copier : ... » est injectée dynamiquement avec le vX.Y.Z du dernier changelog.",
      "━━━━━━━━━━ 🔔 NOTIFICATIONS TOAST ━━━━━━━━━━",
      "Les toasts sont repositionnés pour flotter 20 px au-dessus de la navbar mobile (offset 108 px).",
      "Durée d'affichage réduite à 2,5 secondes pour moins gêner la navigation.",
      "Swipe horizontal (gauche/droite) pour fermer, évitant les conflits avec le geste iOS de fermeture de la PWA.",
      "Hauteur du toast réduite et texte forcé sur une seule ligne avec ellipsis si le message est trop long.",
      "Mise à jour de la librairie sonner vers ^2.0.0 pour supporter offset mobile et directions de swipe.",
    ],
    files: {
      modified: [
        "src/components/AdminSyncTemplate.tsx",
        "src/components/ui/sonner.tsx",
        "package.json",
        "bun.lock",
        "src/data/changelogs.ts",
      ],
    },
  },





  {
    version: "2.104.5",
    date: "2026-06-18",
    title: "Auto-modération Discord — les rôles ignorés bypassent enfin réellement les filtres",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 🛡️ AUTO-MODÉRATION DISCORD ━━━━━━━━━━",
      "Correction d'un bug : un utilisateur possédant un rôle ajouté à la liste « rôles ignorés » voyait quand même ses messages supprimés (liens, invitations, mentions @everyone/@here, spam).",
      "Cause racine : l'endpoint Discord `GET /channels/{id}/messages` n'inclut pas l'objet `member`, donc les rôles du membre étaient toujours vides côté scanner — la liste des rôles ignorés n'était jamais consultée.",
      "Le scanner récupère désormais explicitement le membre via `GET /guilds/{guild_id}/members/{user_id}` (avec cache par exécution) dès qu'au moins une règle a des rôles ignorés configurés.",
      "Les rôles ignorés sont maintenant correctement respectés pour : filtres de liens, invitations Discord, blocage @everyone/@here & rôles, et détection de spam.",
      "━━━━━━━━━━ 🚀 ACTION REQUISE ━━━━━━━━━━",
      "Redéployer l'edge function `discord-automod-scan`.",
    ],
    files: {
      modified: [
        "supabase/functions/discord-automod-scan/index.ts",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.104.4",
    date: "2026-06-18",
    title: "Page de connexion — boutons Discord/Telegram masqués tant que rien n'est configuré",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 🧹 NETTOYAGE PAGE DE CONNEXION ━━━━━━━━━━",
      "Le bouton « Continuer avec Telegram » n'apparaît plus que si le bot Telegram principal a été configuré côté admin.",
      "Le bouton « Continuer avec Discord » n'apparaît plus que si au moins un lien d'invitation Discord a été créé ET activé comme moyen de vérification (option « Vérification de connexion »).",
      "Plus aucun bouton inutile sur les remix fraîchement créés qui n'ont encore configuré ni Telegram ni Discord.",
      "━━━━━━━━━━ 🔧 NOUVELLE EDGE FUNCTION PUBLIQUE ━━━━━━━━━━",
      "Ajout de auth-providers-status : endpoint léger qui expose uniquement deux booléens (telegram_enabled, discord_login_enabled). Aucun secret n'est exposé.",
      "Tolérant aux remix anciens où les tables ne seraient pas encore présentes : renvoie false par défaut.",
      "━━━━━━━━━━ 🚀 ACTION REQUISE ━━━━━━━━━━",
      "Déployer la nouvelle edge function `auth-providers-status` (entrée ajoutée dans `supabase/config.toml`). Sans ce déploiement, le fallback v2.104.9 affiche les boutons OAuth par défaut.",
    ],
    files: {
      created: [
        "supabase/functions/auth-providers-status/index.ts",
      ],
      modified: [
        "supabase/config.toml",
        "src/components/ProfileSection.tsx",
        "src/data/changelogs.ts",
      ],
    },
  },



  {
    version: "2.104.3",
    date: "2026-06-18",
    title: "Sync Remix — fix build ENOENT sur les pointeurs .asset.json (HeroBanner)",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 🐛 CORRECTION BUILD APRÈS SYNC ━━━━━━━━━━",
      "Après mise à jour d'un remix via le workflow GitHub, le build de production échouait avec « ENOENT: src/assets/hero-banner.jpg.asset.json » (importé par HeroBanner).",
      "Cause racine : le workflow de sync excluait totalement le dossier src/assets/ pour préserver les binaires propres au remix. Conséquence : les nouveaux pointeurs .asset.json (qui sont du JSON, pas des binaires) n'étaient jamais copiés, et le code source importé les attendait.",
      "━━━━━━━━━━ ✅ NOUVELLE RÈGLE DE SYNC ━━━━━━━━━━",
      "Le workflow copie désormais uniquement les fichiers `.asset.json` (pointeurs CDN, légers) depuis le dépôt source.",
      "Les binaires propres au remix (logo.png, médias custom, etc.) restent intouchés.",
      "Le build de production passe à nouveau après chaque sync.",
    ],
    files: {
      modified: [
        "sync-from-upstream.yml",
        ".github/workflows-template-for-remix/sync-from-upstream.yml",
        "src/data/changelogs.ts",
      ],
    },
  },



  {
    version: "2.104.2",
    date: "2026-06-18",
    title: "Auto-post Discord Produits — combolists serveurs/salons/boutons visibles sur tous les remix",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 🐛 CORRECTION COMBOLISTS AUTO-POST DISCORD ━━━━━━━━━━",
      "Les listes déroulantes « Serveur Discord », « Salon ou Forum » et « Bouton Support » de la fenêtre Auto-post Discord — Produits restaient désespérément vides sur les remix.",
      "Cause racine : les tables d'auto-post Discord (configuration et historique) et les tables de tickets n'existaient pas sur les remix anciens. La requête échouait silencieusement et bloquait au passage le chargement des serveurs.",
      "Nouvelle migration filet de sécurité qui crée si nécessaire les 4 tables manquantes (configuration auto-post, historique des publications, panneaux et boutons de tickets).",
      "Le panneau admin charge désormais chaque combolist de façon indépendante : si la configuration échoue, la liste des serveurs s'affiche quand même.",
      "L'edge function Discord tolère désormais l'absence des tables d'auto-post et renvoie des valeurs par défaut au lieu d'erreurer.",
      "━━━━━━━━━━ 🚀 ACTION REQUISE ━━━━━━━━━━",
      "Appliquer la migration SQL `20260618170617_*.sql` (création des 4 tables d'auto-post Discord + tickets si absentes).",
      "Redéployer l'edge function `admin-discord`.",
    ],
    files: {
      created: [
        "supabase/migrations/20260618170617_9f288cac-d049-4c80-8b16-cd24ee070902.sql",
      ],
      modified: [
        "src/components/AdminProducts.tsx",
        "supabase/functions/admin-discord/index.ts",
        "src/data/changelogs.ts",
      ],
    },
  },



  {
    version: "2.104.1",
    date: "2026-06-17",
    title: "Fiabilisation Discord et Telegram sur les remix — tables et redirections",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 🔧 FIABILISATION REMIX ━━━━━━━━━━",
      "Les remix anciens récupèrent désormais automatiquement les tables Discord manquantes lors de la prochaine synchronisation.",
      "Création d'une migration de sécurité qui garantit la présence des tables de configuration Discord, des liens de vérification, des traces de connexion et des états OAuth.",
      "Les liens d'invitation Discord fonctionnent désormais correctement sur tous les remix, même ceux créés avant l'ajout de l'intégration Discord.",
      "━━━━━━━━━━ 🔧 CORRECTION TELEGRAM ━━━━━━━━━━",
      "Le bouton « Continuer avec Telegram » redirige désormais correctement sur les remix après synchronisation.",
      "La configuration du service de redirection Telegram est maintenant correctement déployée lors des mises à jour de remix.",
      "━━━━━━━━━━ 🔧 CORRECTION WORKFLOW SYNC ━━━━━━━━━━",
      "Mise à jour du lien du dépôt source dans le workflow de synchronisation des remix pour pointer vers la bonne adresse.",
      "━━━━━━━━━━ 🚀 ACTION REQUISE ━━━━━━━━━━",
      "Appliquer la migration SQL `20260617184814_*.sql` (filet de sécurité : crée si nécessaire les tables Discord — config, liens de vérification, traces de connexion, états OAuth).",
      "Redéployer l'edge function `telegram-start-redirect` (nouvelle entrée dans `supabase/config.toml`).",
    ],
    files: {
      created: [
        "supabase/migrations/20260617184814_e6836466-bcbe-4b94-b3d6-2edf9f230d9a.sql",
      ],
      modified: [
        "supabase/config.toml",
        "sync-from-upstream.yml",
        "src/data/changelogs.ts",
      ],
    },
  },

  {
    version: "2.104.0",
    date: "2026-06-17",
    title: "Sync Remix fiabilisée — plus rien ne casse après mise à jour d'un remix",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 🛡️ FIABILISATION SYNC REMIX (GITHUB WORKFLOW) ━━━━━━━━━━",
      "Détection automatique des edge functions supprimées côté source : elles sont maintenant retirées du remix au lieu de rester en place avec du code obsolète.",
      "Mise à jour intelligente de config.toml : les sections [functions.xxx] existantes sont désormais ÉCRASÉES avec la version source (avant, un changement de verify_jwt ou d'import_map n'était jamais appliqué).",
      "Suppression automatique des sections [functions.xxx] orphelines dans config.toml quand la fonction associée a été retirée.",
      "La liste des secrets requis est désormais EXHAUSTIVE : scan de toutes les edge functions de la source, pas seulement celles modifiées par la PR. Plus aucun secret oublié sur un gros saut de versions.",
      "Détection des changements dans supabase/functions/_shared/ : signalés séparément comme impact transversal (plusieurs fonctions redéployées).",
      "Détection des buckets storage référencés dans le code TS des edge functions (storage.from('xxx')), en plus des migrations SQL.",
      "Détection automatique des nouvelles tables publiques créées par les migrations, avec ALERTE explicite si une table est créée SANS GRANT (cause classique d'erreurs de permission au runtime).",
      "Migrations SQL triées chronologiquement dans la PR avec instruction « à appliquer DANS CET ORDRE ».",
      "Le rapport PR liste maintenant : migrations, nouvelles tables, alertes GRANT, fonctions modifiées, fonctions supprimées, code partagé modifié, secrets, buckets — sections séparées pour ne rien oublier.",
      "━━━━━━━━━━ 📝 DOCUMENTATION ━━━━━━━━━━",
      "Fichier workflow GitHub (sync-from-upstream.yml) refondu avec commentaires détaillés sur chaque étape.",
    ],
    files: {
      created: [],
      modified: [
        ".github/workflows-template-for-remix/sync-from-upstream.yml",
        "sync-from-upstream.yml",
        "src/data/changelogs.ts",
      ],
    },
  },

  {
    version: "2.103.2",
    date: "2026-06-17",
    title: "Corrections Discord : erreurs d'accès et mise en page de l'auto-post produits",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 🐛 CORRECTIONS ━━━━━━━━━━",
      "Correction du message « Non autorisé » qui pouvait s'afficher en plein écran lors de l'ouverture de la page de vérification Discord : la page reste maintenant accessible et invite simplement à se connecter si besoin.",
      "Correction du même message d'erreur sur les outils Discord du panel admin lorsque la session venait d'expirer.",
      "━━━━━━━━━━ 🎨 AMÉLIORATIONS ━━━━━━━━━━",
      "Ajout d'une vraie ligne vide entre la section « Type de produit » et les groupes de déclinaisons de prix dans l'embed Discord de l'auto-post produits, pour une meilleure lisibilité.",
      "Bouton « Auto-post » remis en place à côté du titre de la page Produits dans le panel admin.",
    ],
    files: {
      created: [],
      modified: [
        "supabase/functions/discord-verify/index.ts",
        "supabase/functions/admin-discord/index.ts",
        "supabase/functions/discord-product-autopost/index.ts",
        "src/components/AdminProducts.tsx",
        "src/data/changelogs.ts",
      ],
    },
  },





  {
    version: "2.103.1",
    date: "2026-06-17",
    title: "Correction combo-lists, tri salons Discord et formatage embed auto-post",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 🐛 CORRECTION CSS GLOBAL ━━━━━━━━━━",
      "Règle CSS globale ajoutée pour forcer les menus déroulants Radix (Select, Combobox, Dropdown) à passer au-dessus des popups admin (z-index 1400).",
      "Les combo-lists et contenus déroulants ne sont plus cachés dans les modales et popups du panel admin.",
      "━━━━━━━━━━ 🎛️ TRI DES SALONS DISCORD ━━━━━━━━━━",
      "Les salons Discord dans les combo-lists de sélection sont désormais triés selon l'ordre exact du serveur Discord (par catégorie et position interne).",
      "Les catégories de salons sont affichées comme séparateurs dans le menu déroulant pour une navigation plus claire.",
      "━━━━━━━━━━ 🎨 FORMATAGE EMBED AUTO-POST ━━━━━━━━━━",
      "Amélioration de la mise en forme de la description dans l'embed Discord auto-post des changelogs.",
      "Les changements sont désormais regroupés par section (titre de section) avec un saut de ligne entre chaque groupe.",
      "Le titre de chaque section apparaît en gras, suivi des bullet points de description en dessous.",
    ],
    files: {
      created: [],
      modified: [
        "src/index.css",
        "supabase/functions/admin-discord/index.ts",
        "src/components/AdminChangelogs.tsx",
        "supabase/functions/discord-changelog-autopost/index.ts",
        "src/data/changelogs.ts",
      ],
    },
  },


  {
    version: "2.103.0",
    date: "2026-06-17",
    title: "Auto-post Discord des changelogs",
    scope: "requires-config",
    changes: [
      "Nouveau bouton (icône avion) en haut à droite de la page Nouveautés pour configurer l'auto-post Discord.",
      "Le bouton ne s'affiche que si un bot Discord est configuré.",
      "Popup de configuration : interrupteur d'activation, sélection du serveur, sélection du salon ou forum.",
      "Publication automatique du dernier changelog dans le salon choisi, avec mise en valeur dans un embed coloré (titre, liste des nouveautés, version, date).",
      "Support des salons forum : création d'un nouveau post avec titre et embed à chaque changelog.",
      "Aucun doublon possible : chaque version n'est postée qu'une seule fois (mémoire serveur).",
      "À la première activation, l'historique n'est pas re-publié — seul le tout dernier changelog est envoyé.",
      "Déclenchement silencieux au chargement de l'app, sans aucune action manuelle requise.",
    ],
    files: {
      created: [
        "supabase/functions/discord-changelog-autopost/index.ts",
        "supabase/migrations/20260617013931_2d9ca1b3-9ec9-42b8-a671-42640e9f10aa.sql",
      ],
      modified: [
        "supabase/functions/admin-discord/index.ts",
        "src/App.tsx",
        "src/components/AdminChangelogs.tsx",
        "src/data/changelogs.ts",
      ],
    },
  },


  {
    version: "2.102.2",
    date: "2026-06-17",
    title: "Suppression du tracking visiteurs anonymes et allègement du site",
    scope: "safe-remix",
    changes: [
      "Suppression complète de l'onglet 'Visiteurs' dans la liste des utilisateurs admin.",
      "Arrêt du tracking des visiteurs anonymes (non inscrits ni connectés via Telegram/Discord) pour alléger les requêtes.",
      "Simplification du composant IpTracker : plus de génération d'ID visiteur ni d'envoi de données anonymes au backend.",
      "Nettoyage d'AdminUsersList : suppression de l'interface VisitorRow, des états visitors/bannedVisitors et des fonctions de fetch associées.",
      "Réduction du nombre d'appels réseau et allègement général des traitements côté client et serveur.",
    ],
    files: {
      created: [],
      modified: [
        "src/components/IpTracker.tsx",
        "src/components/AdminUsersList.tsx",
      ],
    },
  },

  {
    version: "2.102.1",
    date: "2026-06-17",
    title: "Admin — Onglets utilisateurs, Discord et bannissement intégré",
    scope: "safe-remix",
    changes: [
      "Les onglets de la liste des utilisateurs occupent désormais toute la largeur sans espace vide sur les côtés.",
      "Bordures ajoutées entre les onglets pour mieux distinguer les sections Site, Telegram, Discord et Visiteurs.",
      "Les avatars Discord sont remplacés par une icône simple dans la liste des utilisateurs pour un affichage plus uniforme.",
      "Suppression des barres de statistiques dupliquées sous chaque onglet (les totaux restent visibles en haut de page).",
      "Bouton de bannissement intégré directement dans chaque carte Discord de la liste utilisateurs.",
      "Débannissement possible en un clic depuis la même carte sans changer de page.",
    ],
    files: {
      created: [],
      modified: [
        "src/components/AdminUsersList.tsx",
      ],
    },
  },


  {
    version: "2.102.0",
    date: "2026-06-17",
    title: "Connexion Telegram et intégration WebApp",
    scope: "safe-remix",
    changes: [
      "Nouveau bouton « Continuer avec Telegram » sur la page de connexion, visible dans le navigateur et dans la WebApp Telegram.",
      "Possibilité de se connecter sans mot de passe directement depuis la WebApp Telegram lorsque le profil est lié au même compte.",
      "Sécurité renforcée : l'identité Telegram est vérifiée de manière stricte et impossible à détourner lors de la connexion.",
      "Le widget de liaison Telegram est désormais uniquement visible dans Paramètres et affiche « Délier » si le compte est déjà relié.",
      "Le bouton « Continuer avec Discord » est automatiquement masqué lorsque l'application est ouverte depuis une WebApp Telegram.",
      "En navigateur classique, le bouton Telegram redirige directement vers le bot principal avec une invitation préremplie.",
    ],
    files: {
      created: [
        "supabase/functions/telegram-start-redirect/index.ts",
      ],
      modified: [
        "src/components/ProfileSection.tsx",
        "src/hooks/useAuth.tsx",
        "supabase/functions/auth-login/index.ts",
      ],
    },
  },


  {
    version: "2.101.0",
    date: "2026-06-17",
    title: "Connexion Discord et renforcement sécurité des sessions",
    scope: "safe-remix",
    changes: [
      "Nouveau bouton « Continuer avec Discord » sur les popups de connexion et inscription.",
      "Possibilité de se connecter sans mot de passe en utilisant un compte Discord déjà relié au profil.",
      "Les erreurs de connexion Discord redirigent vers la page de connexion avec un message explicite au lieu d'une page technique.",
      "Nouveau système de protection des sessions avec chiffrement renforcé pour les jetons d'authentification.",
      "Protection contre les détournements de connexion Discord grâce à un code de vérification unique à chaque tentative.",
      "Audit de sécurité complet du flux de connexion Discord pour garantir l'absence de contournement possible.",
    ],
    files: {
      created: [
        "supabase/functions/_shared/session-crypto.ts",
        "supabase/migrations/20260616235737_e9770e0b-2ce3-4967-95b0-b74a9a9503de.sql",
      ],
      modified: [
        "src/components/ProfileSection.tsx",
        "src/hooks/useAuth.tsx",
        "supabase/functions/discord-verify/index.ts",
        "src/integrations/supabase/types.ts",
        "supabase/functions/admin-ai-chat/index.ts",
        "supabase/functions/admin-backup/index.ts",
        "supabase/functions/admin-database/index.ts",
        "supabase/functions/admin-discord/index.ts",
        "supabase/functions/admin-eth-wallet/index.ts",
        "supabase/functions/admin-faq/index.ts",
        "supabase/functions/admin-ltc-wallet/index.ts",
        "supabase/functions/admin-media/index.ts",
        "supabase/functions/admin-rotate-encryption/index.ts",
        "supabase/functions/admin-shop/index.ts",
        "supabase/functions/admin-stats/index.ts",
        "supabase/functions/admin-stickers/index.ts",
        "supabase/functions/admin-telegram/index.ts",
        "supabase/functions/admin-users/index.ts",
        "supabase/functions/admin-wallet/index.ts",
        "supabase/functions/admin-website/index.ts",
        "supabase/functions/admin-widget-order/index.ts",
        "supabase/functions/auth-login/index.ts",
        "supabase/functions/auth-logout/index.ts",
        "supabase/functions/auth-recover/index.ts",
        "supabase/functions/cart-api/index.ts",
        "supabase/functions/eth-invoice-api/index.ts",
        "supabase/functions/group-chat/index.ts",
        "supabase/functions/invoice-api/index.ts",
        "supabase/functions/ip-lookup/index.ts",
        "supabase/functions/ltc-invoice-api/index.ts",
        "supabase/functions/plugin-api/index.ts",
        "supabase/functions/product-reviews/index.ts",
        "supabase/functions/purge-old-chat-media/index.ts",
        "supabase/functions/support-tickets/index.ts",
        "supabase/functions/track-ip/index.ts",
        "supabase/functions/user-referral/index.ts",
      ],
    },
  },

  {
    version: "2.100.12",
    date: "2026-06-16",
    title: "Système de multi-ban pour les utilisateurs Discord (site + Discord + Telegram)",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 🔨 MULTI-BAN DISCORD ━━━━━━━━━━",
      "Nouvelles colonnes sur discord_verified_users : is_banned, ban_reason, ban_until, banned_at pour tracer les bannissements.",
      "Edge Function discord-verify enrichie des actions ban_discord_user et unban_discord_user accessibles aux administrateurs.",
      "Lors d'un bannissement, le membre est automatiquement banni de tous les serveurs Discord où le bot est présent et possède la permission 'Manage Members'.",
      "Si le profil Discord est lié à un compte utilisateur du site (app_user_id), le compte utilisateur est banni (suppression des session_tokens) et son éventuel profil Telegram lié est également banni via l'Edge Function admin-telegram.",
      "━━━━━━━━━━ 🎛️ INTERFACE ADMIN ━━━━━━━━━━",
      "AdminDiscordUsers : affichage d'un badge 'Banni' sur les cartes des utilisateurs bannis avec raison et date.",
      "Boutons 'Bannir' et 'Débannir' sur chaque carte avec modale de confirmation.",
      "Choix de la durée du ban : 1 heure, 24 heures, 7 jours, 30 jours ou Permanent.",
      "Saisie libre de la raison du bannissement.",
      "Synchronisation visuelle du statut banni / non banni sans rechargement de la page.",
    ],
    files: {
      created: [
        "supabase/migrations/20260616231034_8cf2f90f-9f9f-4aaa-81b5-2b6bc8866f95.sql",
      ],
      modified: [
        "src/components/AdminDiscordUsers.tsx",
        "supabase/functions/discord-verify/index.ts",
        "src/integrations/supabase/types.ts",
      ],
    },
  },

  {
    version: "2.100.11",
    date: "2026-06-16",
    title: "Sécurisation des liaisons Discord / Telegram & génération de liens via domaine principal",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 🔒 HARDENING LIAISON DISCORD (FLUX EN 2 ÉTAPES) ━━━━━━━━━━",
      "Nouvelles colonnes sur discord_link_intents : session_token_hash, pending_discord_id et pending_payload pour sécuriser le flux OAuth.",
      "link_account_start : enregistre désormais un hash du session_token utilisateur afin de lier l'intention à sa session spécifique.",
      "Callback OAuth : ne lie plus le compte directement — les données Discord chiffrées sont stockées dans pending_payload puis une redirection vers /?finalize_discord_link=ID est effectuée.",
      "link_account_finalize (nouveau) : vérifie que le session_token actuel correspond au hash initial avant validation définitive de la liaison, empêchant tout détournement d'URL.",
      "DiscordLinkWidget : détecte le paramètre finalize_discord_link et appelle automatiquement l'action de finalisation.",
      "━━━━━━━━━━ 🔒 SÉCURISATION LIAISON TELEGRAM ━━━━━━━━━━",
      "Correction d'une faille où l'ID Telegram était envoyé en clair depuis le frontend.",
      "Le widget envoie désormais le tg_init_data complet (signé par HMAC Telegram) au lieu de l'ID brut.",
      "Le backend valide systématiquement la signature HMAC du initData pour extraire l'ID utilisateur réel, rendant le bypass impossible.",
      "━━━━━━━━━━ 🌐 GÉNÉRATION DE LIENS VIA DOMAINE PRINCIPAL ━━━━━━━━━━",
      "L'Edge Function discord-verify expose désormais site_base_url (issu du secret NAME_DOMAINE) dans la réponse de list_links.",
      "AdminDiscordUsers : le lien public de vérification utilise le domaine principal (site_base_url) au lieu de window.location.origin, garantissant des URLs cohérentes quelle que soit l'origine de l'appel.",
      "━━━━━━━━━━ 🛡️ GARANTIES DE SÉCURITÉ ━━━━━━━━━━",
      "Authentification fiabilisée des deux côtés : validation de session liée (hash PBKDF2) pour Discord et validation HMAC (SHA-256) pour Telegram.",
      "Il n'est plus possible de bypass l'ID d'un utilisateur ou de lier un profil tiers à un autre compte.",
    ],
    files: {
      created: [
        "supabase/migrations/20260616224608_6dd70e79-06c6-4253-a99f-3b6962410905.sql",
      ],
      modified: [
        "src/components/DiscordLinkWidget.tsx",
        "src/components/SettingsPage.tsx",
        "src/components/AdminDiscordUsers.tsx",
        "supabase/functions/discord-verify/index.ts",
        "src/integrations/supabase/types.ts",
      ],
    },
  },
  {
    version: "2.100.10",
    date: "2026-06-16",
    title: "Discord — Widget liaison compte, visibilité admin & contrainte unique",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 🔗 WIDGET LIAISON COMPTE DISCORD ━━━━━━━━━━",
      "Nouveau composant DiscordLinkWidget sur la page Profil / Paramètres permettant de lier et délier son compte Discord via OAuth.",
      "Le widget affiche l'avatar, le pseudo et l'ID Discord une fois le compte lié, avec un bouton de suppression de la liaison.",
      "Gestion du retour OAuth avec nettoyage de l'URL et message de confirmation.",
      "━━━━━━━━━━ 🎛️ VÉRIFICATEUR DE CONNEXION ━━━━━━━━━━",
      "Nouveau toggle « Vérificateur de connexion » dans la popup d'édition / création de liens Discord admin.",
      "Un seul lien actif peut être défini comme vérificateur de connexion à la fois — tentative d'activation d'un second bloquée avec message explicite indiquant quel lien désactiver.",
      "Le widget utilisateur n'apparaît que si au moins un lien vérificateur est actif ; sinon il est masqué automatiquement.",
      "Si aucun lien de vérification n'existe, le widget de liaison est entièrement absent de la page Paramètres.",
      "━━━━━━━━━━ 👁️ VISIBILITÉ DES COMPTES LIÉS DANS L'ADMIN ━━━━━━━━━━",
      "Dans la liste des utilisateurs admin (onglet Site), chaque carte affiche désormais un badge Discord avec avatar et pseudo si le profil est lié.",
      "Badge Telegram visible également avec l'ID Telegram lorsqu'un compte est lié.",
      "Chargement parallèle des données Discord via list_verified pour synchroniser les statuts de liaison sans surcharger les requêtes.",
      "━━━━━━━━━━ 🐛 FIXES ━━━━━━━━━━",
      "Correction des erreurs de balises JSX (DialogContent, Dialog) dans AdminDiscordUsers suite à l'ajout du toggle.",
    ],
    files: {
      created: [
        "src/components/DiscordLinkWidget.tsx",
        "supabase/migrations/20260616221751_0f85fab1-5cf1-4f7f-9e2d-9d0ef6943fec.sql",
      ],
      modified: [
        "src/components/AdminDiscordUsers.tsx",
        "src/components/AdminUsersList.tsx",
        "src/components/SettingsPage.tsx",
        "src/components/DiscordLinkWidget.tsx",
        "supabase/functions/discord-verify/index.ts",
        "src/integrations/supabase/types.ts",
      ],
    },
  },

  {
    version: "2.100.9",
    date: "2026-06-16",
    title: "Discord — Tracking IP/appareil et harmonisation des profils",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 🌐 TRACKING IP & APPAREIL DISCORD ━━━━━━━━━━",
      "Nouvelles colonnes sur discord_verified_users : last_ip, last_ip_at, last_user_agent, last_accept_language, last_country.",
      "Nouvelles colonnes sur discord_verification_uses : user_agent, accept_language, country.",
      "Edge function discord-verify enrichie : capture de l'IP (cf-connecting-ip / x-real-ip / x-forwarded-for), User-Agent, Accept-Language et pays (cf-ipcountry) lors de chaque vérification OAuth.",
      "Les données de tracking sont stockées en clair dans verification_uses et mises à jour sur le profil vérifié à chaque nouvelle connexion.",
      "━━━━━━━━━━ 👤 ENRICHISSEMENT CARTES DISCORD ADMIN ━━━━━━━━━━",
      "Affichage de l'IP (masquée) avec bouton de recherche Whois et badge 'Users' si plusieurs comptes partagent la même IP.",
      "Matériel déduit du User-Agent (OS, navigateur, appareil) affiché sur chaque carte.",
      "Langue préférée extraite du header Accept-Language.",
      "Bannière Discord affichée en haut de carte (ou bandeau couleur d'accent), badges publics visibles (HypeSquad, Active Developer, Nitro…).",
      "Date de création du compte calculée depuis le snowflake avec ancienneté en années.",
      "Type Nitro affiché (Classic / Boost / Basic).",
      "━━━━━━━━━━ 🔄 HARMONISATION PAGE LIENS DISCORD ━━━━━━━━━━",
      "La page de gestion des liens Discord (AdminDiscordUsers) utilise désormais le même modèle visuel et les mêmes informations enrichies que la liste globale des utilisateurs.",
      "Unification complète de l'expérience entre l'onglet Discord de la liste utilisateurs et la page dédiée des liens de vérification.",
    ],
    files: {
      created: [
        "supabase/migrations/20260616215123_ca799f19-5cc7-42f5-b5bb-e761ac45a37f.sql",
      ],
      modified: [
        "src/components/AdminUsersList.tsx",
        "src/components/AdminDiscordUsers.tsx",
        "supabase/functions/discord-verify/index.ts",
        "src/integrations/supabase/types.ts",
        "src/data/changelogs.ts",
      ],
    },
  },

  {
    version: "2.100.8",
    date: "2026-06-16",
    title: "Admin — Onglet Discord, optimisations requêtes & enrichissement profils",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 🧑‍💼 PAGE ADMIN CHANGELOGS ━━━━━━━━━━",
      "Nouvelle page 'Changelogs' dans le panel admin listant l'historique des mises à jour du projet.",
      "━━━━━━━━━━ 🧩 ONGLET DISCORD & ICÔNES UTILISATEURS ━━━━━━━━━━",
      "Nouvel onglet Discord dans la liste des utilisateurs admin (entre Telegram et Visiteurs).",
      "Liste des utilisateurs vérifiés via OAuth Discord avec leurs infos publiques enrichies.",
      "Les titres texte des onglets (Utilisateur / Telegram / Discord / Visiteurs) sont remplacés par des icônes pour un design plus compact.",
      "━━━━━━━━━━ 🐛 FIXES UI & LOGO TELEGRAM ━━━━━━━━━━",
      "Correction du glitch d'overlay noir sur les onglets de la page utilisateurs (overflow-hidden + min-w-0).",
      "Transitions de page plus fluides.",
      "Logo Telegram remplacé par un SVG fidèle au logo officiel (avion en papier).",
      "━━━━━━━━━━ 🚀 OPTIMISATIONS REQUÊTES & CHARGEMENT ━━━━━━━━━━",
      "Compteur Discord affiché instantanément dès l'arrivée sur la page (chargement en parallèle au montage).",
      "Double passe sur la liste Discord : affichage rapide (< 300 ms) avec skip_enrich, puis enrichissement en arrière-plan.",
      "Edge function discord-verify optimisée : paramètre skip_enrich pour réponses instantanées, cache mémoire étendu à 30 min, timeout réduit à 1.5 s.",
      "useMemo sur tous les filtres et compteurs d'IP — plus de recalculs inutiles à chaque render.",
      "useCallback sur fetchDiscordVerified et formatDate pour stabiliser les dépendances.",
      "━━━━━━━━━━ 🖼️ PROFILS DISCORD ENRICHI ━━━━━━━━━━",
      "Correction du chargement des avatars Discord (détection URL complète vs hash, extension .gif/.png).",
      "Affichage de la bannière Discord en haut de la carte utilisateur (ou bandeau couleur d'accent).",
      "Badges Discord visibles (HypeSquad, Active Developer, Nitro…).",
      "Date de création du compte calculée depuis le snowflake + ancienneté en années.",
      "Affichage du type Nitro (Classic / Boost / Basic).",
    ],
    files: {
      created: [],
      modified: [
        "src/components/AdminUsersList.tsx",
        "src/components/AdminChangelogs.tsx",
        "supabase/functions/discord-verify/index.ts",
        "src/data/changelogs.ts",
      ],
    },
  },

  {
    version: "2.100.7",
    date: "2026-06-16",
    title: "Login — Mémorisation sécurisée des identifiants",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 🔐 COFFRE LOCAL POUR IDENTIFIANTS ━━━━━━━━━━",
      "Nouvelle option « Rester connecté sur cet appareil » sur la popup de connexion.",
      "Les identifiants (pseudo + mot de passe) sont chiffrés avec AES-GCM 256 bits via PBKDF2 (150 000 itérations) avant d'être stockés localement.",
      "Au prochain retour sur le site, les champs sont automatiquement pré-remplis si l'utilisateur a coché l'option.",
      "Les identifiants peuvent être effacés à tout moment en décochant la case.",
    ],
    files: {
      created: [
        "src/lib/credentialsVault.ts",
      ],
      modified: [
        "src/components/AuthModal.tsx",
        "src/data/changelogs.ts",
      ],
    },
  },

  {
    version: "2.100.6",
    date: "2026-06-16",
    title: "Liens de contact dans Paramètres & correction de la vérification MEET-UP",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 🔗 LIENS DE CONTACT DÉPLACÉS ━━━━━━━━━━",
      "L'onglet « Liens de contact » a été déplacé de la Gestion Boutique vers la page Paramètres pour un accès plus intuitif.",
      "Le bouton retour de la page Liens de contact redirige désormais vers Paramètres au lieu de la Gestion Boutique.",
      "━━━━━━━━━━ 🔧 CORRECTION LIENS DE CONTACT & VÉRIFICATION MEET-UP ━━━━━━━━━━",
      "Correction du bug qui empêchait d'afficher les liens de contact déjà enregistrés (Telegram, Signal, etc.).",
      "Le switch « Créer le ticket de vérification » dans les liens de contact est de nouveau fonctionnel et peut être activé ou désactivé normalement.",
      "Le chargement de la page ne reste plus bloqué en cas d'erreur réseau — l'interface se déverrouille automatiquement.",
    ],
    files: {
      modified: [
        "src/components/AdminShop.tsx",
        "src/components/AdminTelegramContactLinks.tsx",
        "supabase/functions/admin-telegram/index.ts",
        "src/data/changelogs.ts",
      ],
    },
  },

  {
    version: "2.100.5",
    date: "2026-06-16",
    title: "Tickets auto post-achat, vérification MEET-UP ciblée & sécurisation",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 🎫 TICKET AUTO POST-ACHAT ━━━━━━━━━━",
      "Après un achat validé, un ticket est désormais créé automatiquement et l'utilisateur est redirigé directement dans celui-ci.",
      "Le flux s'applique uniquement aux modes utilisant le système de ticket : SERVICES, ENVOIE POSTAL, MEET-UP et LIVRAISON (lorsque ces derniers passent par ticket).",
      "Pour les paiements crypto, le bouton « Voir mes commandes » dans la popup de paiement crée le ticket avant la redirection.",
      "━━━━━━━━━━ 📋 VÉRIFICATION MEET-UP CIBLÉE ━━━━━━━━━━",
      "Correction du système de vérification CNI dans les tickets : un produit multi-types acheté en ENVOIE POSTAL ne déclenche plus la demande de vérification MEET-UP.",
      "Seul le type réellement choisi par l'utilisateur (selected_product_type) est pris en compte — plus de confusion entre les types supportés par le produit et le type commandé.",
      "Fallback conservé pour les anciennes commandes sans selected_product_type.",
      "━━━━━━━━━━ 🚫 BLOCAGE TICKETS SUR COMMANDES NON PAYÉES ━━━━━━━━━━",
      "Il n'est plus possible d'ouvrir un ticket pour une commande encore en attente de paiement (status = en_attente).",
      "Vérification côté client : le bouton « Ouvrir un ticket » est masqué sur les commandes non payées.",
      "Vérification côté serveur : le endpoint support-tickets rejette la création avec un message explicite si la commande n'est pas payée.",
    ],
    files: {
      modified: [
        "src/pages/CartPage.tsx",
        "src/components/CartCryptoPaymentDialog.tsx",
        "src/components/UserOrders.tsx",
        "supabase/functions/support-tickets/index.ts",
        "src/data/changelogs.ts",
      ],
    },
  },

  {
    version: "2.100.4",
    date: "2026-06-16",
    title: "Paiements crypto — Fiabilisation atomique BTC / ETH / LTC",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 💰 CONFIRMATION ATOMIQUE ━━━━━━━━━━",
      "Création de 3 fonctions SQL SECURITY DEFINER (confirm_btc_invoice, confirm_eth_invoice, confirm_ltc_invoice) qui confirment la facture ET créditent le solde (ou marquent la commande payée) dans une seule et même transaction Postgres avec verrou ligne (FOR UPDATE).",
      "Plus aucun risque qu'une facture passe en « confirmée » sans que le solde EUR du portefeuille utilisateur soit incrémenté : si l'un échoue, tout est annulé.",
      "Idempotence garantie : les appels répétés (polling + get_pending) ne créditent jamais le solde deux fois — un statut 'confirmed' renvoie immédiatement 'already_confirmed'.",
      "Suppression de la lecture obsolète de balance_eur (qui pouvait écraser un solde plus récent) : l'incrément est désormais fait directement en SQL (balance_eur = balance_eur + montant).",
      "━━━━━━━━━━ 📡 WALLET ADMIN TEMPS RÉEL ━━━━━━━━━━",
      "Cache isolate du solde et des transactions admin réduit de 30s à 10s pour BTC, ETH et LTC.",
      "Les composants AdminWallet / AdminEthWallet / AdminLtcWallet envoient désormais force_refresh: true à chaque chargement pour afficher le solde scanné le plus récent.",
      "━━━━━━━━━━ 🔁 PORTÉE ━━━━━━━━━━",
      "Correctifs appliqués aux 3 cryptos : Bitcoin, Ethereum, Litecoin — même architecture, même garanties.",
    ],
    files: {
      modified: [
        "supabase/functions/invoice-api/index.ts",
        "supabase/functions/eth-invoice-api/index.ts",
        "supabase/functions/ltc-invoice-api/index.ts",
        "supabase/functions/admin-wallet/index.ts",
        "supabase/functions/admin-eth-wallet/index.ts",
        "supabase/functions/admin-ltc-wallet/index.ts",
        "src/components/AdminWallet.tsx",
        "src/components/AdminEthWallet.tsx",
        "src/components/AdminLtcWallet.tsx",
        "src/data/changelogs.ts",
      ],
    },
  },



  {
    version: "2.100.3",
    date: "2026-06-16",
    title: "Hero Banner — Vidéo & image intégrées nativement (CDN)",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 🎬 MÉDIAS THÈME EN NATIF ━━━━━━━━━━",
      "La vidéo et l'image de la bannière hero sont désormais empaquetées dans le code via le CDN Lovable (assets immuables).",
      "Plus de téléchargement depuis Supabase Storage à chaque visite : cache CDN global agressif, chargement instantané.",
      "Économie d'egress Cloud : la vidéo (~2.7 MB) et l'image (~380 KB) ne consomment plus de bande passante Storage.",
      "Override admin conservé : si banner_url ou banner_videos sont définis en base, ils prennent le dessus sur les valeurs natives.",
      "Pour changer les médias par défaut du thème : remplacer les assets, puis cliquer « Mettre à jour » dans Publier sur Lovable.",
      "━━━━━━━━━━ ⌨️ FORMULAIRES MOBILE ━━━━━━━━━━",
      "Suppression de tous les autoFocus sur les inputs du site (utilisateur & admin) pour empêcher l'ouverture automatique du clavier sur mobile.",
      "Le clavier ne s'affiche désormais que lors d'un tap explicite dans un champ de saisie.",
    ],
    files: {
      created: [
        "src/assets/hero-banner.mp4.asset.json",
        "src/assets/hero-banner.jpg.asset.json",
      ],
      modified: [
        "src/components/HeroBanner.tsx",
        "src/data/changelogs.ts",
        "src/components/AdminFAQ.tsx",
        "src/components/AdminMedia.tsx",
        "src/components/AdminProductsSection.tsx",
        "src/components/AdminShipping.tsx",
        "src/components/AdminShop.tsx",
        "src/components/AdminStocks.tsx",
        "src/components/AdminUsersList.tsx",
        "src/pages/GroupChatPage.tsx",
      ],
    },
  },

  {
    version: "2.100.2",
    date: "2026-06-16",
    title: "UI Admin — Espacement optimisé, flou & boutons adaptatifs",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 🎨 ESPACEMENT & FLOU ADMIN ━━━━━━━━━━",
      "Réduction de l'espace inutile en fin de page sur toutes les sections admin (~50px après chaque bloc).",
      "Ajout d'effets de flou avec dégradés améliorés sur la zone des boutons d'action pour une meilleure lisibilité sans masquer le contenu.",
      "Les boutons d'action restent mis en valeur par rapport au floutage tout en conservant leur visibilité.",
      "━━━━━━━━━━ 🔘 BOUTONS ADAPTATIFS ━━━━━━━━━━",
      "Taille des boutons d'action automatiquement adaptée à la largeur de la slider bar — ils ne dépassent jamais celle-ci quel que soit l'écran.",
      "Les 2 boutons restent sur la même ligne avec une grille auto-adaptative.",
      "━━━━━━━━━━ 📱 SLIDER MENU RÉTABLI ━━━━━━━━━━",
      "Le menu slider bottom conserve son apparence translucide normale en toutes circonstances (pas de masquage inopportun).",
    ],
    files: {
      modified: [
        "src/components/AdminProductsSection.tsx",
        "src/components/AdminBottomNav.tsx",
        "src/components/AdminPanel.tsx",
        "src/components/AdminBannedUsers.tsx",
        "src/components/AdminChangelogs.tsx",
        "src/components/AdminChatManagement.tsx",
        "src/components/AdminCustomerService.tsx",
        "src/components/AdminDashboard.tsx",
        "src/components/AdminDatabase.tsx",
        "src/components/AdminDiscord.tsx",
        "src/components/AdminDiscordAnnouncements.tsx",
        "src/components/AdminDiscordAutoMod.tsx",
        "src/components/AdminDiscordAutoModInvites.tsx",
        "src/components/AdminDiscordAutoModLinks.tsx",
        "src/components/AdminDiscordAutoModMentions.tsx",
        "src/components/AdminDiscordAutoModSpam.tsx",
        "src/components/AdminDiscordAutoModWords.tsx",
        "src/components/AdminDiscordCommunity.tsx",
        "src/components/AdminDiscordConfig.tsx",
        "src/components/AdminDiscordGuildDetail.tsx",
        "src/components/AdminDiscordGuildMembers.tsx",
        "src/components/AdminDiscordGuilds.tsx",
        "src/components/AdminDiscordMemberEvents.tsx",
        "src/components/AdminDiscordPullIn.tsx",
        "src/components/AdminDiscordStats.tsx",
        "src/components/AdminDiscordTicketPanelEditor.tsx",
        "src/components/AdminDiscordTicketTranscript.tsx",
        "src/components/AdminDiscordTickets.tsx",
        "src/components/AdminDiscordUsers.tsx",
        "src/components/AdminDiscordVoiceHubs.tsx",
        "src/components/AdminEthWallet.tsx",
        "src/components/AdminFAQ.tsx",
        "src/components/AdminLtcWallet.tsx",
        "src/components/AdminMedia.tsx",
        "src/components/AdminPaymentMethods.tsx",
        "src/components/AdminProducts.tsx",
        "src/components/AdminShop.tsx",
        "src/components/AdminStats.tsx",
        "src/components/AdminStocks.tsx",
        "src/components/AdminSyncTemplate.tsx",
        "src/components/AdminTelegram.tsx",
        "src/components/AdminTelegramAnnounce.tsx",
        "src/components/AdminTelegramConfig.tsx",
        "src/components/AdminTelegramContactLinks.tsx",
        "src/components/AdminTelegramGroupDetail.tsx",
        "src/components/AdminTelegramGroups.tsx",
        "src/components/AdminTelegramNotifications.tsx",
        "src/components/AdminTelegramUsers.tsx",
        "src/components/AdminTools.tsx",
        "src/components/AdminUsersList.tsx",
        "src/components/AdminWallet.tsx",
        "src/components/AdminWebsite.tsx",
        "src/components/ContactSection.tsx",
        "src/components/FAQSection.tsx",
        "src/components/ProfileSection.tsx",
        "src/components/SettingsPage.tsx",
        "src/components/StoragePage.tsx",
        "src/components/UserOrders.tsx",
        "src/components/UserTicketChat.tsx",
        "src/pages/ReferralsPage.tsx",
      ],
    },
  },

  {
    version: "2.100.1",
    date: "2026-06-16",
    title: "Corrections MediaLibrary — chargement progressif & filtres",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 📚 BIBLIOTHÈQUE MÉDIA — CHARGEMENT PROGRESSIF ━━━━━━━━━━",
      "Le sélecteur de médias utilise désormais un chargement progressif par scroll infini (30 vignettes par lot) au lieu de charger l'intégralité de la bibliothèque d'un coup.",
      "Ouverture quasi instantanée de la popup même avec des centaines de médias — plus d'attente au premier affichage.",
      "Les éléments d'album sont chargés à la sélection du filtre uniquement, pas à l'ouverture.",
      "━━━━━━━━━━ 🔧 FIX SÉLECTEUR D'ALBUM DANS LA POPUP ━━━━━━━━━━",
      "Correction complète du filtre par album dans le sélecteur de médias : remplacement du composant Select standard par un DropdownMenu modal avec z-index élevé (z-[1400]) pour s'afficher correctement par-dessus le Dialog.",
      "Le dropdown d'albums se ferme désormais proprement sans fermer la popup parente, y compris sur mobile.",
      "━━━━━━━━━━ 🔘 FIX BOUTON 'APPLIQUER' DES FILTRES ━━━━━━━━━━",
      "Le bouton 'Appliquer' des filtres de la boutique ne reste plus grisé après une sélection : la détection de changement prend désormais en compte l'ensemble des filtres actifs.",
    ],
    files: {
      modified: [
        "src/components/MediaLibraryPicker.tsx",
        "src/components/ShopFilterSheet.tsx",
      ],
    },
  },

  {
    version: "2.100.0",
    date: "2026-06-16",
    title: "Bibliothèque média universelle, compression vidéo auto & réutilisation Telegram",
    scope: "requires-config",
    changes: [
      "━━━━━━━━━━ 🎬 COMPRESSION VIDÉO AUTOMATIQUE ━━━━━━━━━━",
      "Toutes les vidéos uploadées depuis le panel admin (bannière du site, produits, annonces Telegram) sont désormais compressées automatiquement dans le navigateur avant l'envoi.",
      "Compression transparente : aucune action manuelle requise, gain typique de 40 à 80% sur la taille des fichiers.",
      "Limite de 200 Mo en source acceptée, sortie cible 1280px / 1.2 Mbps pour un excellent rapport qualité-poids.",
      "Tolérance aux pannes : si la compression échoue, le fichier original est envoyé sans interrompre l'upload.",
      "━━━━━━━━━━ 📚 BIBLIOTHÈQUE MÉDIA UNIVERSELLE ━━━━━━━━━━",
      "Nouveau sélecteur de médias accessible partout dans le panel admin via un bouton « Bibliothèque » à côté de chaque champ d'upload.",
      "Réutilisez n'importe quel média déjà uploadé (photos & vidéos) au lieu de l'envoyer à nouveau — économies de bande passante et de temps significatives.",
      "Intégration sur : fiches produits (images & vidéos), bannière & vidéos d'arrière-plan du site, message d'accueil Telegram, image de vérification d'abonnement, embeds Discord (annonces & vérification), composer d'annonces Telegram multi-médias.",
      "Filtre par album : retrouvez vos médias organisés dans la bibliothèque admin directement depuis le sélecteur, avec option « Sans album ».",
      "Recherche instantanée par nom de fichier et onglets type (Tout / Images / Vidéos) lorsque pertinent.",
      "Auto-filtre intelligent : la popup s'ouvre déjà filtrée sur le type attendu (photos seulement pour un champ photo, vidéos seulement pour un champ vidéo).",
      "Accès strictement réservé aux administrateurs et démos admin authentifiés — vérification côté serveur sur chaque requête.",
      "━━━━━━━━━━ ⚡ RÉUTILISATION FILE_ID TELEGRAM ━━━━━━━━━━",
      "Nouveau cache de file_id Telegram : lorsqu'une même photo ou vidéo est ré-envoyée via Telegram, le bot réutilise l'identifiant déjà connu au lieu de re-télécharger le fichier.",
      "Bénéfice : envois Telegram quasi instantanés sur les médias récurrents, réduction drastique de la consommation de bande passante côté Lovable Cloud.",
      "Cache associé au bot émetteur (hash du token) pour garantir la cohérence multi-bot.",
      "Stockage sécurisé : table verrouillée RLS deny-all, accessible uniquement par les edge functions de confiance.",
    ],
    files: {
      created: [
        "src/components/MediaLibraryPicker.tsx",
        "src/lib/videoCompression.ts",
        "supabase/migrations/20260616155303_89595503-c3b5-4077-a3a8-eff77696140b.sql",
      ],
      modified: [
        "src/components/AdminProductsSection.tsx",
        "src/components/AdminTelegramWelcome.tsx",
        "src/components/AdminTelegramAnnounce.tsx",
        "src/components/AdminDiscordAnnouncements.tsx",
        "src/components/AdminDiscordUsers.tsx",
        "src/components/AdminWebsite.tsx",
        "src/integrations/supabase/types.ts",
        "supabase/functions/admin-telegram/index.ts",
        "supabase/functions/admin-website/index.ts",
      ],
    },
  },


  {
    version: "2.99.4",
    date: "2026-06-15",
    title: "Fiabilisation du workflow de synchronisation Remix",
    scope: "requires-config",
    changes: [
      "━━━━━━━━━━ 🔄 SYNC REMIX — WORKFLOW GITHUB ━━━━━━━━━━",
      "Le workflow `sync-from-upstream` copie désormais l'intégralité du code (frontend, edge functions, migrations SQL, configuration) à chaque mise à jour — plus aucun oubli côté Telegram ou autres fonctionnalités.",
      "Les migrations SQL et les edge functions sont systématiquement incluses dans la PR de synchronisation.",
      "━━━━━━━━━━ 🧹 SIMPLIFICATION DES SECRETS ━━━━━━━━━━",
      "Suppression du job `deploy-functions` : les edge functions sont redéployées automatiquement par Lovable Cloud via sa sync GitHub native dès qu'un fichier change sur `main`.",
      "Suppression du job `apply-migrations` : `SUPABASE_DB_URL` n'est pas exposé sur Lovable Cloud pour des raisons de sécurité.",
      "Plus qu'un seul secret requis pour la sync : `UPSTREAM_TOKEN` (token GitHub avec accès au repo source).",
      "━━━━━━━━━━ 📋 PROCESSUS POUR LES REMIX ━━━━━━━━━━",
      "1. Le workflow crée une PR avec tout le code mis à jour.",
      "2. Après merge sur `main`, appliquer les migrations SQL manuellement via Lovable Cloud (Database → Migrations).",
      "3. Les edge functions se redéploient automatiquement.",
      "━━━━━━━━━━ 📝 DOCUMENTATION ━━━━━━━━━━",
      "Mise à jour de `REMIX_SYNC.md` et du composant `AdminSyncTemplate` pour refléter le nouveau processus simplifié.",
    ],
    files: {
      modified: [
        "sync-from-upstream.yml",
        ".github/workflows-template-for-remix/sync-from-upstream.yml",
        "src/components/AdminSyncTemplate.tsx",
        "src/components/AdminTelegramAnnounce.tsx",
        "REMIX_SYNC.md",
      ],
    },
  },


  {
    version: "2.99.3",
    date: "2026-06-14",
    title: "Renforcement de la sécurité & protection des données",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 🔐 DONNÉES SENSIBLES ━━━━━━━━━━",
      "Les adresses IP des utilisateurs sont désormais chiffrées dans l'historique de vérification Discord, comme partout ailleurs dans l'application.",
      "Les identifiants internes ne sont plus visibles dans le classement des parrainages — seuls les pseudos publics apparaissent.",
      "━━━━━━━━━━ 🛡️ PROTECTION CONTRE LES REQUÊTES MALVEILLANTES ━━━━━━━━━━",
      "Les liens partagés dans le chat sont désormais filtrés : impossible d'obtenir des informations cachées depuis des adresses internes ou privées.",
      "Les webhooks réservés aux administrateurs sont protégés : seuls les URLs publiques et sûres sont acceptées, avec blocage automatique des adresses locales ou internes.",
      "━━━━━━━━━━ 🔧 OUTILS ADMIN SÉCURISÉS ━━━━━━━━━━",
      "L'outil de géolocalisation d'adresses IP (réservé aux administrateurs) nécessite désormais une connexion stricte : seuls les requêtes POST authentifiées sont acceptées.",
    ],
    files: {
      created: [
        "supabase/migrations/20260614111348_e8184ff5-b0c4-4c10-8247-a9b03b11a77f.sql",
      ],
      modified: [
        "src/integrations/supabase/types.ts",
        "supabase/functions/discord-verify/index.ts",
        "src/pages/ReferralsPage.tsx",
        "supabase/functions/group-chat/index.ts",
        "supabase/functions/user-referral/index.ts",
        "src/components/IpLookupDialog.tsx",
        "supabase/functions/ip-lookup/index.ts",
        "supabase/functions/plugin-api/index.ts",
      ],
    },
  },

  {
    version: "2.99.2",
    date: "2026-06-14",
    title: "Annonces Telegram — Onglets Composer / Brouillons / Historique",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 📣 ANNONCES TELEGRAM ━━━━━━━━━━",
      "Nouvelle organisation en 3 onglets : Composer, Brouillons, Historique.",
      "Les brouillons sauvegardés ont maintenant leur propre onglet, plus facile d'accès.",
      "Nouvel onglet Historique avec la liste complète des annonces envoyées : date, bot utilisé, message, boutons, médias et résultats (envoyés / échecs / taux de réussite).",
      "Possibilité de réutiliser une ancienne annonce en un clic pour la renvoyer.",
      "Possibilité de supprimer une entrée de l'historique.",
    ],
    files: {
      created: [
        "supabase/migrations/20260614105242_09c10598-7ddd-40ff-b24d-571b5bbf4a21.sql",
      ],
      modified: [
        "supabase/functions/admin-telegram/index.ts",
        "src/components/AdminTelegramAnnounce.tsx",
        "src/integrations/supabase/types.ts",
      ],
    },
  },



  {
    version: "2.99.1",
    date: "2026-06-14",
    title: "Annonces Telegram — envoi à TOUS, plus rapide et en arrière-plan",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 📣 ANNONCES TELEGRAM ━━━━━━━━━━",
      "L'annonce part désormais à 100% des utilisateurs qui ont lancé le bot (et plus seulement aux 1000 premiers).",
      "Envoi nettement plus rapide grâce à des envois en parallèle (jusqu'à 25 messages par seconde, dans la limite autorisée par Telegram).",
      "L'envoi continue en arrière-plan même si vous fermez l'onglet ou le site — vous pouvez revenir plus tard pour voir la progression.",
      "Nouvelle barre de progression en direct avec le compteur envoyés / total.",
      "Si vous rouvrez la page pendant un envoi, le suivi reprend automatiquement.",
    ],
    files: {
      created: [
        "supabase/migrations/20260614104650_db0c03a9-aeae-470c-87ae-8c63585533be.sql",
      ],
      modified: [
        "supabase/functions/admin-telegram/index.ts",
        "src/components/AdminTelegramAnnounce.tsx",
        "src/integrations/supabase/types.ts",
      ],
    },
  },


  {
    version: "2.99.0",
    date: "2026-06-13",
    title: "Discord — Onglet Communautaires, Stats & Hub Vocal",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 🏠 ONGLET COMMUNAUTAIRES REFONdu ━━━━━━━━━━",
      "Renommage de l'onglet 'Communautaires - Hub vocal' en 'Communautaires'.",
      "Nouvelle présentation en widgets activables (même style que l'Auto-Modération).",
      "━━━━━━━━━━ 📊 WIDGET STATISTIQUES ━━━━━━━━━━",
      "Nouveau widget 'Statistiques' pour créer des salons / catégories de statistiques sur le serveur Discord.",
      "Types de compteurs disponibles : Membres, En ligne, Boosts, Rôles, Salons textuels, Salons vocaux, Date (jour/mois/année), Heure (heure:minute).",
      "Format de nom entièrement personnalisable (ex. '👥 Membres : {count}', '⏰ {hour}:{minute}').",
      "Création de salon textuel ou catégorie via sélection dynamique des canaux du serveur.",
      "━━━━━━━━━━ ⏱️ RENOMMAGE AUTO TOUTES LES 10 MIN ━━━━━━━━━━",
      "Nouvelle Edge Function 'discord-stats-tick' déclenchée par pg_cron toutes les 10 minutes.",
      "Récupère les données live (membres, online, boosts, etc.) et renomme les salons/categories uniquement si le nom change.",
      "Respecte la limite Discord de 2 renommages / 10 min par salon (compteur interne par channel).",
      "━━━━━━━━━━ 🎙️ HUB VOCAL (Bientôt disponible) ━━━━━━━━━━",
      "Widget Hub Vocal créé mais désactivé temporairement (message 'Bientôt disponible' au clic).",
      "Configuration complète : salon hub, catégorie, template de nom, permissions propriétaire.",
      "Nécessite un worker Gateway externe (cf. README_VOICE_HUB.md).",
    ],
    files: {
      created: [
        "src/components/AdminDiscordCommunity.tsx",
        "src/components/AdminDiscordStats.tsx",
        "src/components/AdminDiscordVoiceHubs.tsx",
        "supabase/functions/discord-stats-tick/index.ts",
        "supabase/functions/discord-voice-hub/index.ts",
        "supabase/migrations/20260613092056_d81079dd-388d-4884-8297-9d807ee2a5ef.sql",
        "supabase/migrations/20260613101112_9a8f0e8d-abc6-4b0d-8a56-86a29f7bd37e.sql",
        "README_VOICE_HUB.md",
      ],
      modified: [
        "src/components/AdminDiscordGuildDetail.tsx",
        "src/integrations/supabase/types.ts",
        "supabase/functions/admin-discord/index.ts",
        "src/components/AdminDiscordStats.tsx",
        "src/components/AdminDiscordCommunity.tsx",
        "sync-from-upstream.yml",
      ],
    },
  },

  {
    version: "2.98.4",
    date: "2026-06-12",
    title: "Discord Tickets — rôles requis par bouton, fix token & noms de salons",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 🔐 FIX TOKEN BOT INVALIDE ━━━━━━━━━━",
      "Uniformisation de la dérivation de clé AES-GCM entre admin-discord et discord-interactions : passage de hexToBytes à un encodage UTF-8 avec padding à 32 octets (identique à admin-discord).",
      "Le webhook Discord interactions peut désormais déchiffrer le token du bot sans erreur 'Bot token indisponible'.",
      "━━━━━━━━━━ 🏷️ NOMS DE SALONS TICKETS ━━━━━━━━━━",
      "Format de nom de salon repensé : {prefix}-{username}-{randomid} (ex. support-pmv2-abc123).",
      "Nouvelle fonction cleanSlug : normalisation NFKD, remplacement des caractères non alphanumériques par des tirets simples, suppression des tirets multiples/consécutifs.",
      "Identifiant aléatoire de 6 caractères (base36) unique à chaque ticket ouvert.",
      "Nom final tronqué à 95 caractères pour respecter la limite Discord (100 caractères).",
      "━━━━━━━━━━ 🎫 RÔLES REQUIS PAR BOUTON ━━━━━━━━━━",
      "Nouveau champ required_role_ids (TEXT[]) sur discord_ticket_buttons — sélectionnable dans l'éditeur de panneau.",
      "Interface identique à allowed_role_ids : liste des grades du serveur avec bouton de sélection et affichage ✓.",
      "Validation côté webhook Discord : si l'utilisateur n'a aucun des rôles requis, message éphémère ⛔ avec la liste des grades autorisés.",
      "Les rôles requis sont limités à 20 maximum par bouton (slice côté serveur).",
    ],
    files: {
      created: [
        "supabase/migrations/20260612231309_c835246a-6d31-4a59-9f7d-5f3c6eafc77e.sql",
      ],
      modified: [
        "src/components/AdminDiscordTicketPanelEditor.tsx",
        "src/integrations/supabase/types.ts",
        "supabase/functions/admin-discord/index.ts",
        "supabase/functions/discord-interactions/index.ts",
        "src/data/changelogs.ts",
      ],
    },
  },

  {
    version: "2.98.3",
    date: "2026-06-12",
    title: "Discord — Système de tickets support complet",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 🎫 NOUVEL ONGLET TICKETS ━━━━━━━━━━",
      "Nouvel onglet « Tickets » dans Admin → Bot Discord.",
      "Création de panneaux de tickets illimités, chacun avec sa configuration propre.",
      "Pour chaque panneau : serveur cible, salon de publication, catégorie d'ouverture, salon de logs, titre/description/couleur de l'embed.",
      "━━━━━━━━━━ 🔘 BOUTONS PERSONNALISABLES ━━━━━━━━━━",
      "1 à 5 boutons par panneau (libellé, emoji, style bleu/vert/gris/rouge).",
      "Préfixe du nom de salon configurable (ex. `ticket-`, `support-`).",
      "Message d'accueil personnalisé (variable {user} pour mentionner le créateur).",
      "Sélection des grades Discord autorisés à voir le ticket — seuls le créateur et ces rôles ont accès au salon.",
      "━━━━━━━━━━ 🔄 FLUX DISCORD ━━━━━━━━━━",
      "Clic sur un bouton → création automatique d'un salon privé dans la catégorie choisie.",
      "Permissions appliquées : @everyone bloqué, créateur + rôles autorisés autorisés à lire/écrire.",
      "Message d'accueil mentionnant le créateur posté automatiquement.",
      "Message épinglé avec boutons admin : « 🔒 Fermer le ticket » et « 📄 Sauvegarder transcription ».",
      "Log d'ouverture envoyé dans le salon de logs (créateur, panneau, lien vers le salon).",
      "━━━━━━━━━━ 🔒 FERMETURE & TRANSCRIPTION ━━━━━━━━━━",
      "Bouton « Fermer » → confirmation puis sauvegarde de la transcription complète, log de fermeture, suppression du salon après 10 s.",
      "Bouton « Sauvegarder transcription » → snapshot immédiat sans fermer le ticket.",
      "Tous les messages (auteur, avatar, contenu, pièces jointes, embeds, horodatage) sont stockés en base.",
      "━━━━━━━━━━ 📂 PANEL ADMIN ━━━━━━━━━━",
      "Liste des tickets ouverts et fermés avec recherche par utilisateur, panneau ou salon.",
      "Vue détaillée d'une transcription avec affichage chronologique style chat.",
      "Bouton de synchronisation manuelle pour les tickets ouverts.",
      "Export HTML stylisé téléchargeable (compatible navigateur / archivage).",
      "━━━━━━━━━━ 🗄 SCHÉMA DB ━━━━━━━━━━",
      "Tables `discord_ticket_panels`, `discord_ticket_buttons`, `discord_tickets`, `discord_ticket_messages` — toutes en RLS deny-all (accès via Edge Functions service_role).",
    ],
    files: {
      created: [
        "src/components/AdminDiscordTickets.tsx",
        "src/components/AdminDiscordTicketPanelEditor.tsx",
        "src/components/AdminDiscordTicketTranscript.tsx",
        "supabase/migrations/20260612_discord_tickets.sql",
      ],
      modified: [
        "src/components/AdminDiscord.tsx",
        "src/data/changelogs.ts",
        "supabase/functions/admin-discord/index.ts",
        "supabase/functions/discord-interactions/index.ts",
      ],
    },
  },


  {
    version: "2.98.2",
    date: "2026-06-12",
    title: "Discord — Auto-Modération complète & fix infos membres partis",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 🛡️ AUTO-MOD : FILTRE DE LIENS ━━━━━━━━━━",
      "Nouveau module `AdminDiscordAutoModLinks` : whitelist de domaines/URLs autorisés.",
      "Tout lien externe non whitelisté déclenche la sanction (mute / kick / ban / suppression).",
      "Salons et grades ignorés configurables, presets de durée pour mute.",
      "━━━━━━━━━━ 📨 AUTO-MOD : INVITATIONS DISCORD ━━━━━━━━━━",
      "Nouveau module `AdminDiscordAutoModInvites` : whitelist de liens d'invitation Discord.",
      "Possibilité d'ignorer entièrement les serveurs Discord où le bot est présent (liste dynamique).",
      "Sanctions et exclusions (salons/grades) identiques aux autres filtres.",
      "━━━━━━━━━━ ⚡ AUTO-MOD : ANTI-SPAM ━━━━━━━━━━",
      "Nouveau module `AdminDiscordAutoModSpam` à la DraftBot : intervalle (s) + limite de messages.",
      "Détection regroupée pendant chaque scan, suppression groupée des messages spam.",
      "Table de suivi `discord_automod_spam_seen` pour la fenêtre glissante.",
      "━━━━━━━━━━ 📢 AUTO-MOD : ANTI-MENTIONS ━━━━━━━━━━",
      "Nouveau module `AdminDiscordAutoModMentions` : blocage `@everyone`, `@here` et rôles spécifiques.",
      "Liste `blocked_role_ids` pour interdire la mention de certains grades.",
      "Logs de modération étendus avec type `mention` (et `spam`, `invite`, `link`).",
      "━━━━━━━━━━ 🧹 INTERFACE AUTO-MOD ━━━━━━━━━━",
      "Suppression de l'onglet vide « Anti-MAJUSCULES » non implémenté dans `AdminDiscordAutoMod`.",
      "Tous les nouveaux modules listés et activables depuis le menu principal d'auto-modération.",
      "━━━━━━━━━━ 🐛 FIX MEMBER EVENTS ━━━━━━━━━━",
      "Correctif Discord welcome/leave : les infos du membre (pseudo, avatar) sont désormais figées dans le snapshot au moment de l'événement.",
      "Plus de remplacement par l'ID brut quand un membre quitte le serveur — le message reste identique à celui affiché pendant sa présence.",
      "Edge Function `discord-members-tick` enrichie pour persister les infos de profil au moment du départ.",
    ],
    files: {
      created: [
        "src/components/AdminDiscordAutoModLinks.tsx",
        "src/components/AdminDiscordAutoModInvites.tsx",
        "src/components/AdminDiscordAutoModSpam.tsx",
        "src/components/AdminDiscordAutoModMentions.tsx",
        "supabase/migrations/20260612204508_5ade18dc-aac5-4377-bb24-8383e7fbd238.sql",
        "supabase/migrations/20260612210140_15dbaeba-4d2f-4c7d-b8ca-3cfcb0ff10a7.sql",
        "supabase/migrations/20260612212214_2dac890c-37df-4d03-8261-0cd94606b736.sql",
        "supabase/migrations/20260612213518_b436a656-fbbe-43b4-9e99-5738eb7e92ed.sql",
        "supabase/migrations/20260612214459_faf1653e-3d94-4316-bd11-5aa32ab0e5aa.sql",
      ],
      modified: [
        "src/components/AdminDiscordAutoMod.tsx",
        "src/integrations/supabase/types.ts",
        "supabase/functions/admin-discord/index.ts",
        "supabase/functions/discord-automod-scan/index.ts",
        "supabase/functions/discord-members-tick/index.ts",
        "src/data/changelogs.ts",
      ],
    },
  },



  {
    version: "2.98.1",
    date: "2026-06-12",
    title: "Discord — cron polling accéléré à 1 minute",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ ⚡ FRÉQUENCE DE POLLING ━━━━━━━━━━",
      "Cron `pg_cron` Discord members tick passé de 2 minutes à 1 minute (granularité minimale supportée par pg_cron).",
      "Ancien job `discord-members-tick-2min` désinscrit via `cron.unschedule()`, nouveau job `discord-members-tick-1min` créé avec expression `* * * * *`.",
      "Détection plus rapide des arrivées/départs sur les serveurs Discord configurés (latence max ~60 s au lieu de ~120 s).",
      "━━━━━━━━━━ 💰 IMPACT COÛT ━━━━━━━━━━",
      "Reste largement gratuit : 43 200 invocations/mois (< 500K free tier Edge Functions).",
      "Très en dessous des rate limits Discord (5 req / 2 min par bot).",
    ],
    files: {
      created: [],
      modified: [
        "src/data/changelogs.ts",
      ],
    },
  },

  {
    version: "2.98.0",
    date: "2026-06-12",
    title: "Discord — suivi des arrivées & départs (cron polling)",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 📥 NOUVEAU MODULE MEMBER EVENTS ━━━━━━━━━━",
      "Nouveau composant `AdminDiscordMemberEvents` accessible depuis le détail d'un serveur Discord.",
      "Affichage chronologique des arrivées (join) et départs (leave) détectés sur chaque serveur configuré.",
      "Liste paginée avec pseudo Discord, avatar, timestamp et type d'événement (badge coloré).",
      "━━━━━━━━━━ ⚙️ EDGE FUNCTION DE POLLING ━━━━━━━━━━",
      "Nouvelle Edge Function `discord-members-tick` qui compare le snapshot des membres avec le précédent.",
      "Détection automatique des nouveaux membres et des membres disparus → insertion en base.",
      "Optimisée pour rester dans le free tier (rate limit Discord respecté).",
      "━━━━━━━━━━ ⏱️ CRON pg_cron ━━━━━━━━━━",
      "Job `pg_cron` planifié toutes les 2 minutes (initialement) pour invoquer la fonction tick via `net.http_post`.",
      "Migration SQL créant la table `discord_member_events` + GRANTs + policies RLS restrictives (admin only).",
      "━━━━━━━━━━ 🔧 INTÉGRATION ADMIN ━━━━━━━━━━",
      "Nouvel onglet dans `AdminDiscordGuildDetail` pour consulter les événements du serveur sélectionné.",
      "Edge Function `admin-discord` enrichie pour servir l'historique des événements à l'UI admin.",
      "Types Supabase régénérés.",
    ],
    files: {
      created: [
        "src/components/AdminDiscordMemberEvents.tsx",
        "supabase/functions/discord-members-tick/index.ts",
        "supabase/migrations/20260612175735_7d3bd174-8511-4834-82f0-a618bec11b8c.sql",
      ],
      modified: [
        "src/components/AdminDiscordGuildDetail.tsx",
        "src/integrations/supabase/types.ts",
        "supabase/functions/admin-discord/index.ts",
        "src/data/changelogs.ts",
      ],
    },
  },



  {
    version: "2.97.1",
    date: "2026-06-12",
    title: "Tchat groupe — lecteur vidéo, preview frame & upload poster",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 🎬 LECTEUR VIDÉO REFONdu ━━━━━━━━━━",
      "Nouveaux contrôles personnalisés : bouton Play/Pause central, barre de progression draggable, temps écoulé / total (format M:SS), mute/unmute, plein écran.",
      "Une seule vidéo active à la fois : lecture d'une vidéo met automatiquement en pause la précédente (gestion globale `activeVideo`).",
      "Overlay de chargement pendant le buffering avant le premier play.",
      "Lecture repart à 0s au clic sur Play (évite de reprendre au milieu d'une frame preview).",
      "━━━━━━━━━━ 🖼️ PREVIEW VIDÉO (POSTER) ━━━━━━━━━━",
      "Extraction de la 10ème frame de la vidéo (≈ 0,33 s à 30 FPS) au lieu de la 10ème seconde — garantit une miniature visible même sur de courtes vidéos.",
      "Utilisation de `requestVideoFrameCallback` pour compter précisément les frames avant capture (fallback temporel si indisponible).",
      "Upload automatique du poster côté serveur lors de l'envoi d'une vidéo (`.poster.jpg` dérivé du nom de la vidéo).",
      "Fallback intelligent côté client : si le poster serveur est manquant (404) ou bloqué (CORS), extraction locale immédiate via `extractVideoPoster`.",
      "Pas d'écran noir : la vidéo est visible dès le mount via la frame preview, pas de `opacity: 0` pendant le chargement.",
      "━━━━━━━━━━ 📤 UPLOAD VIDÉO AMÉLIORÉ ━━━━━━━━━━",
      "Upload simultané du fichier vidéo ET de sa miniature poster lors de l'envoi dans le tchat.",
      "Edge function group-chat mise à jour pour stocker et renvoyer `poster_url` dans les messages vidéo.",
      "━━━━━━━━━━ 🛠️ FIXES COMPORTEMENTAUX ━━━━━━━━━━",
      "Correction du menu long-press sur les messages vidéo : le clic court lance la lecture, le long-press ouvre le menu d'actions (répondre, supprimer, réagir).",
      "Le poster serveur est utilisé dans les rendus optimistes (avant confirmation d'upload) et dans les citations de réponse.",
      "Reset propre du lecteur quand l'URL change (blob optimiste → URL réelle).",
    ],
    files: {
      created: [],
      modified: [
        "src/components/chat/ChatVideoPlayer.tsx",
        "src/components/CachedVideo.tsx",
        "src/lib/videoPoster.ts",
        "src/lib/chatUploadManager.ts",
        "src/pages/GroupChatPage.tsx",
        "supabase/functions/group-chat/index.ts",
        "src/data/changelogs.ts",
      ],
    },
  },


  {
    version: "2.97.0",
    date: "2026-06-12",
    title: "Tchat groupe — couleurs par utilisateur, upload amélioré & réponses enrichies",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 🎨 COULEURS PAR UTILISATEUR ━━━━━━━━━━",
      "Palette déterministe (10 couleurs HSL) assignée à chaque pseudo via hash — couleur identique à chaque visite, jamais aléatoire.",
      "Utilisateurs Admin (grade Admin) affichés en rouge vif (hsl(0 85% 62%)) avec text-shadow néon, emoji 🛡️ et font-bold pour une distinction immédiate.",
      "Les couleurs s'appliquent aux pseudos des messages ET aux citations de réponse (reply-to).",
      "━━━━━━━━━━ 📤 UPLOAD D'IMAGES (STYLE TELEGRAM) ━━━━━━━━━━",
      "Upload progress en temps réel : anneau circulaire SVG affichant le pourcentage par fichier pendant l'envoi.",
      "Preview instantanée des fichiers via blob: URLs résolues pendant l'upload optimiste — fini le message 'Image invalide' sur une seule photo.",
      "Upload via XMLHttpRequest (XHR) avec gestionnaire onprogress au lieu de l'API Supabase directe, permettant une progression fluide.",
      "Les previews affichent le progress ring à la place du spinner Loader2, même pour les uploads groupés.",
      "━━━━━━━━━━ 💬 RÉPONSES AUX MESSAGES ━━━━━━━━━━",
      "Redirection au message original au clic sur une réponse (scroll smooth jusqu'au message ciblé).",
      "Meilleure visibilité de la citation : fond glassmorphism avec bordure latérale, affichage du pseudo coloré et extrait du message répondu.",
      "Distinction visuelle claire entre la réponse et le message courant (opacité réduite, taille réduite pour la citation).",
      "━━━━━━━━━━ 🔕 FIX NOTIFICATIONS TAG/REPLY ━━━━━━━━━━",
      "Correction du bug où les notifications de réponses/tag (@pseudo) revenaient après rechargement du site alors que les messages avaient déjà été lus.",
      "Utilisation du message_id (DB) au lieu du messageId temporaire pour le marquage 'vu' — garantit la persistance du statut de lecture après reconnexion.",
      "Nettoyage du cache des mentions vues au logout pour éviter la réapparition de vieilles notifications.",
    ],
    files: {
      created: [],
      modified: [
        "src/pages/GroupChatPage.tsx",
        "src/hooks/useChatMentions.tsx",
        "src/index.css",
        "supabase/functions/group-chat/index.ts",
        "src/data/changelogs.ts",
      ],
    },
  },

  {
    version: "2.96.0",
    date: "2026-06-12",
    title: "Sécurité — anti-usurpation d'identité Telegram",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 🛡️ HARDENING TELEGRAM ━━━━━━━━━━",
      "Nouveau helper partagé supabase/functions/_shared/telegram-verify.ts : vérification HMAC-SHA256 du initData Telegram, comparaison constant-time, expiration auth_date (24h), cache 5 min des bot tokens.",
      "track-ip : suppression des fallbacks non signés telegram_user et telegram_chat_id dans le body. Seul l'identifiant Telegram issu d'un initData cryptographiquement valide est désormais accepté — plus aucun client ne peut écrire dans les telegram_interactions / sessions d'un autre utilisateur en injectant un chat_id.",
      "auth-login link_telegram : exige maintenant un tg_init_data signé. L'ancien paramètre telegram_id brut envoyé par le client est ignoré — impossible de revendiquer un compte Telegram qu'on ne contrôle pas.",
      "auth-recover : new_telegram_id remplacé par tg_init_data vérifié + contrôle d'unicité (refus si le Telegram est déjà lié à un autre compte).",
      "Front : TelegramLinkWidget et useAuth.recover envoient désormais window.Telegram.WebApp.initData au lieu du raw id.",
      "Effets : impossible d'interagir, de tracker ou de se lier au profil d'un autre utilisateur (ex. 00001 ne peut plus se faire passer pour 00002), même via une WebApp Telegram non authentifiée à l'app.",
    ],
    files: {
      created: ["supabase/functions/_shared/telegram-verify.ts"],
      modified: [
        "supabase/functions/track-ip/index.ts",
        "supabase/functions/auth-login/index.ts",
        "supabase/functions/auth-recover/index.ts",
        "src/components/TelegramLinkWidget.tsx",
        "src/hooks/useAuth.tsx",
        "src/data/changelogs.ts",
      ],
    },
  },

  {
    version: "2.95.1",
    date: "2026-06-12",
    title: "Secret NAME_DOMAINE — domaine détectable sans code dur",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 🔧 SECRET NAME_DOMAINE ━━━━━━━━━━",
      "Nouveau helper partagé site-url.ts pour dériver SITE_BASE_URL du secret NAME_DOMAINE (sans https:// ni www.).",
      "Remplacement de toutes les occurrences de https://v2.plugs-market.fr en dur dans 8 Edge Functions par le helper dynamique.",
      "Suppression de la logique d'auto-détection bancale (lecture Origin + mise à jour DB) au profit d'un secret explicite plus sûr.",
      "Frontend AdminDiscordUsers : URL de vérification Discord désormais basée sur window.location.origin.",
      "━━ 🚀 DÉPLOIEMENT REQUIS (côté backend) ━━",
      "1. Créer le secret NAME_DOMAINE dans Lovable Cloud avec la valeur de votre domaine (ex: v2.plugs-market.fr) SANS https:// ni www.",
      "2. Redéployer les Edge Functions : telegram-webhook, admin-telegram, auth-register, discord-verify, support-tickets, product-reviews, cart-api, admin-shop.",
    ],
    files: {
      created: [
        "supabase/functions/_shared/site-url.ts",
      ],
      modified: [
        "src/components/AdminDiscordUsers.tsx",
        "src/data/changelogs.ts",
        "supabase/functions/admin-shop/index.ts",
        "supabase/functions/admin-telegram/index.ts",
        "supabase/functions/auth-register/index.ts",
        "supabase/functions/cart-api/index.ts",
        "supabase/functions/discord-verify/index.ts",
        "supabase/functions/product-reviews/index.ts",
        "supabase/functions/support-tickets/index.ts",
        "supabase/functions/telegram-webhook/index.ts",
      ],
    },
  },


  {
    version: "2.95.0",
    date: "2026-06-12",
    title: "Bot Telegram — refonte vérification d'abonnement",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 🤖 VÉRIFICATION D'ABONNEMENT ━━━━━━━━━━",
      "Correction du gate : relancer /start propose de nouveau le message de vérification lorsqu'un utilisateur a quitté un canal/groupe configuré.",
      "Refonte complète du constructeur de boutons du message de vérification : même UI et thème que le message de bienvenue (lignes, types Lien / Mini App / Invitations / Bot).",
      "Nouveau type de bouton 🤖 Bot (Principal / Secours) directement dans le builder — remplace l'ancienne section 'Bots à démarrer'. Les subscription_bot_targets sont désormais dérivés automatiquement.",
      "Boutons de type Invitations : ouverture des liens d'invitation éphémères (5 min, usage unique) dans des boutons Mini App.",
      "Suppression de l'ancienne interface 'Canaux / Groupes à rejoindre' devenue redondante : les subscription_targets sont maintenant dérivés des IDs configurés dans les boutons Invitations.",
      "Correction de la détection d'abonnement : le webhook lit désormais les cibles directement depuis subscription_buttons, ce qui rétablit l'envoi du message de vérification.",
      "Ajout colonne subscription_buttons (jsonb) sur telegram_welcome.",
      "TgInvitePage et telegram-create-invite supportent un paramètre `source` (welcome vs subscription) pour générer les invites depuis la bonne liste de boutons.",
      "Le bouton 'Vérifier' reste ajouté automatiquement en fin de clavier.",
    ],
    files: {
      created: [
        "supabase/migrations/20260611232601_da86fecb-ef55-4f3c-ac92-cd2c71183b60.sql",
      ],
      modified: [
        "src/components/AdminTelegramWelcome.tsx",
        "src/integrations/supabase/types.ts",
        "src/pages/TgInvitePage.tsx",
        "src/data/changelogs.ts",
        "supabase/functions/admin-telegram/index.ts",
        "supabase/functions/telegram-create-invite/index.ts",
        "supabase/functions/telegram-webhook/index.ts",
      ],
    },
  },

  {
    version: "2.94.3",
    date: "2026-06-11",
    title: "Header — transitions vidéo fluides par double buffer",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 🎬 HERO BANNER ━━━━━━━━━━",
      "Nouveau système de double buffer (crossfade) pour éliminer les flashs noirs/blancs lors du changement ou de la boucle des vidéos du header.",
      "Deux éléments <video> superposés : la vidéo visible et une vidéo cachée qui précharge la suivante.",
      "Transition CSS opacity de 700ms entre les deux couches quand la vidéo suivante est prête.",
      "Conservation du loop natif pour les configurations à une seule vidéo (pas de changement de comportement).",
      "Preload auto sur la vidéo cachée pour des transitions instantanées sans temps de chargement visible.",
    ],
    files: {
      modified: [
        "src/components/HeroBanner.tsx",
        "src/data/changelogs.ts",
        "CHANGELOG.md",
      ],
    },
  },

  {
    version: "2.94.2",
    date: "2026-06-11",
    title: "Sync Remix — mode débutant par copie directe",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 🔄 Workflow GitHub ━━━━━━━━━━",
      "Remplacement du système cherry-pick/plage par un mode débutant plus simple : le workflow copie la version source demandée dans le remix puis crée une Pull Request seulement si Git détecte de vraies différences.",
      "Le champ ref accepte maintenant main ou un tag comme v2.94.2. Si une plage est saisie par erreur, le workflow prend automatiquement la version finale.",
      "Les fichiers protégés du remix restent exclus : produits, thème, assets, index.html, config backend, client backend et .env.",
      "Ajout de logs lisibles : fichiers modifiés détectés, token OK, source prête, PR nécessaire ou remix déjà identique.",
      "━━ 🚀 DÉPLOIEMENT REQUIS (côté remix) ━━",
      "1. Copier à nouveau le workflow depuis Admin → Tools → Sync Remix vers .github/workflows/sync-from-upstream.yml dans le repo remix.",
      "2. Commit le fichier workflow mis à jour sur main.",
      "3. Relancer Actions → 'Update remix depuis Plugs Market v2' → Run workflow avec ref = main ou v2.94.2.",
    ],
    files: {
      modified: [
        ".github/workflows-template-for-remix/sync-from-upstream.yml",
        "sync-from-upstream.yml",
        "src/components/AdminSyncTemplate.tsx",
        "src/data/changelogs.ts",
        "CHANGELOG.md",
      ],
    },
  },

  {
    version: "2.94.1",
    date: "2026-06-11",
    title: "Sync Remix — branche valide même si la plage contient un espace",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 🔄 Workflow GitHub ━━━━━━━━━━",
      "Correction de l'erreur 'is not a valid branch name' quand la plage est saisie avec un espace, par exemple v2.88.0^.. v2.94.0.",
      "Ajout d'une étape 'Nettoyer l'entrée ref' : les espaces sont retirés automatiquement avant vérification, cherry-pick, création de branche et titre de Pull Request.",
      "Le nom de branche généré est maintenant sécurisé avec uniquement des caractères valides Git.",
      "━━ 🚀 DÉPLOIEMENT REQUIS (côté remix) ━━",
      "1. Copier à nouveau le workflow depuis Admin → Tools → Sync Remix vers .github/workflows/sync-from-upstream.yml dans le repo remix.",
      "2. Commit le fichier workflow mis à jour sur main.",
      "3. Relancer Actions avec la valeur exacte sans espace : v2.88.0^..v2.94.0.",
    ],
    files: {
      modified: [
        ".github/workflows-template-for-remix/sync-from-upstream.yml",
        "sync-from-upstream.yml",
        "src/components/AdminSyncTemplate.tsx",
        "src/data/changelogs.ts",
        "CHANGELOG.md",
      ],
    },
  },

  // ────────────────────────────────────────────────────────────────
  // Versions 2.88.0 → 2.92.4 consolidées par thème (2026-06-11).
  // Les itérations intermédiaires devenues obsolètes ont été fusionnées
  // pour faciliter la synchronisation cross-remix :
  //   - ex-2.90.0 (invitations 24h via callback bot) → remplacé par Mini App (cf. 2.89.0 consolidé)
  //   - ex-2.91.6 hot-swap blob → retiré par ex-2.92.0 (cf. 2.92.0 consolidé)
  //   - ex-2.91.5 titre/slogan vides → absorbé par 2.91.0 (cache) et 2.92.0 (header)
  //   - ex-2.92.1 cache-busting/hauteur stable → absorbé par 2.92.0
  //
  // ⚠️  CHAQUE ENTREE LISTE TOUS SES DEPLOIEMENTS dans un bloc
  //     `━━ 🚀 DÉPLOIEMENT REQUIS ━━` à appliquer sur le remix cible :
  //       • Edge functions à (re)déployer (nouvelles + modifiées)
  //       • Migrations SQL à exécuter (colonnes, triggers, policies, GRANT)
  //       • Entrées supabase/config.toml à ajouter
  //       • Secrets à provisionner
  //       • Buckets storage à créer / sous-chemins utilisés
  //     Ne JAMAIS sauter ce bloc lors d'une sync — sinon l'app casse en prod.
  // ────────────────────────────────────────────────────────────────


  {
    version: "2.94.0",
    date: "2026-06-11",
    title: "Sync Remix — diagnostic tag introuvable et PR absente",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 🔄 Workflow GitHub ━━━━━━━━━━",
      "Correction du workflow sync-from-upstream : si le tag ou la plage n'existe pas côté source, l'Action échoue maintenant clairement avec 'Tag introuvable' au lieu de finir en succès sans créer de Pull Request.",
      "Ajout d'une étape 'Vérifier que le tag/plage existe' avant le cherry-pick pour diagnostiquer immédiatement les erreurs de saisie comme v2.94.0 avant création du tag.",
      "Le cherry-pick ne masque plus les erreurs Git non liées à un conflit réel : un tag absent ou une plage invalide stoppe le workflow en rouge avec un message lisible.",
      "━━ 🚀 DÉPLOIEMENT REQUIS (côté remix) ━━",
      "1. Copier à nouveau le workflow depuis Admin → Tools → Sync Remix vers .github/workflows/sync-from-upstream.yml dans le repo remix.",
      "2. Commit le fichier workflow mis à jour sur main.",
      "3. Relancer Actions → 'Sync from Plugs Market v2' → Run workflow avec un tag existant côté source.",
    ],
    files: {
      modified: [
        ".github/workflows-template-for-remix/sync-from-upstream.yml",
        "sync-from-upstream.yml",
        "src/components/AdminSyncTemplate.tsx",
        "src/data/changelogs.ts",
        "CHANGELOG.md",
      ],
    },
  },

  {
    version: "2.93.0",
    date: "2026-06-11",
    title: "Sync GitHub cross-remix — workflow upstream automatisé",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 🔄 Sync Remix (nouveau) ━━━━━━━━━━",
      "Nouveau workflow GitHub Actions sync-from-upstream.yml : chaque remix peut cherry-picker un tag du repo source (Plugs Market v2) et ouvrir automatiquement une Pull Request.",
      "Fichiers PROTÉGÉS (branding, contenu, secrets) restaurés automatiquement après le cherry-pick : src/data/products.ts, src/index.css, tailwind.config.ts, index.html, public/, src/assets/, supabase/config.toml, src/integrations/supabase/client.ts, types.ts, .env.",
      "Détection intelligente des commits vides : si le tag ne touche que des fichiers protégés, le job se termine en succès avec 'rien à synchroniser' (au lieu d'échouer sur 'No commits between').",
      "Authentification via header HTTP basic (extraheader) au lieu de token-in-URL — évite l'écrasement du token par actions/checkout et supporte les tokens longs.",
      "Vérification préalable de l'accès au repo source via API GitHub (HTTP 200) avec message d'erreur explicite (SSO, scope, droits).",
      "━━━━━━━━━━ 🎛️ Panel admin ━━━━━━━━━━",
      "Nouvelle section 'Sync Remix' (AdminSyncTemplate) dans Tools → affiche le workflow complet avec bouton 'Copier le code' pour le coller dans .github/workflows/ du remix.",
      "Instructions pas-à-pas : activer Actions permissions, ajouter le secret UPSTREAM_TOKEN (classic, scope repo), créer le fichier, lancer 'Run workflow'.",
      "━━ 🚀 DÉPLOIEMENT REQUIS (côté remix uniquement) ━━",
      "1. Copier .github/workflows/sync-from-upstream.yml dans le repo remix depuis Admin → Tools → Sync Remix.",
      "2. Settings GitHub du remix → Actions → General → cocher 'Read and write permissions' + 'Allow GitHub Actions to create and approve pull requests'.",
      "3. Ajouter le secret UPSTREAM_TOKEN dans Settings → Secrets and variables → Actions (token GitHub classic avec scope repo, accès au repo SOURCE privé).",
      "4. Tester via Actions → 'Sync from Plugs Market v2' → Run workflow avec un tag (ex: v2.93.0).",
    ],
    files: {
      created: [
        ".github/workflows-template-for-remix/sync-from-upstream.yml",
        ".github/workflows-template-for-remix/README.md",
        "sync-from-upstream.yml",
        "src/components/AdminSyncTemplate.tsx",
        "REMIX_SYNC.md",
      ],
      modified: [
        "src/components/AdminTools.tsx",
        "src/data/changelogs.ts",
      ],
    },
  },

  {
    version: "2.92.1",
    date: "2026-06-10",
    title: "Réordonnancement menus admin — sauvegarde locale & BDD fiable",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 🧩 useDragReorder (hook commun) ━━━━━━━━━━",
      "Ordre optimiste interne (optimisticIds) : la nouvelle position est appliquee immediatement apres un drop, sans attendre le refetch — fini le 'snap-back' visuel.",
      "Nouveau champ retourne orderedItems : a iterer cote consommateur au lieu de la prop brute.",
      "Auto-clear quand l'ordre prop correspond a l'optimiste ou quand le set d'items change ; rollback si onReorder leve une exception.",
      "━━━━━━━━━━ 🛒 AdminShop / AdminProducts ━━━━━━━━━━",
      "CategoriesSection / SubcategoriesDragList iterent sur drag.orderedItems. Hook nourri avec l'objet categorie complet (preserve shipping_method_ids et champs futurs).",
      "Callbacks onReorderCats / onReorderSubs verifient le retour de callAdmin : toast.success uniquement si la BDD confirme, throw sinon pour rollback optimiste.",
      "━━━━━━━━━━ 📊 DraggableWidgetGrid ━━━━━━━━━━",
      "setOrderedIds ne renvoie plus une nouvelle reference array quand le contenu est identique — supprime les re-renders en boucle.",
      "Long-press tactile (400ms) avec annulation si le doigt bouge >10px avant activation — plus de reorders accidentels pendant le scroll mobile. Vibration 30ms a l'activation.",
    ],
    files: {
      modified: [
        "src/hooks/useDragReorder.ts",
        "src/components/AdminShop.tsx",
        "src/components/AdminProducts.tsx",
        "src/components/DraggableWidgetGrid.tsx",
        "src/data/changelogs.ts",
      ],
    },
  },

  {
    version: "2.92.0",
    date: "2026-06-11",
    title: "Header, page d'accueil & WebView — performance, fiabilité, iframe",
    scope: "safe-remix",
    changes: [
      "Consolidation des correctifs successifs du header (ex-2.92.1 cache-busting/hauteur, ex-2.92.2 perf, ex-2.92.4 iframe, + retrait du hot-swap blob ex-2.91.6/2.92.0).",
      "━━━━━━━━━━ ⚡ HTML CRITIQUE (index.html) ━━━━━━━━━━",
      "Preconnect + DNS prefetch vers le storage Supabase dans le <head> (~100-300ms gagnes par media).",
      "Preload LCP : banniere image et video prechargees avant React via cache localStorage.",
      "Fetch parallele des site_settings dans le <head>, expose via window.__siteSettingsPromise__ (~300-500ms gagnes).",
      "━━━━━━━━━━ 🎬 HERO BANNER ━━━━━━━━━━",
      "Edge function get_settings (cold-start ~1-2s) remplacee par requete PostgREST directe sur site_settings.",
      "Fallback client Supabase si la promise inline est vide ou bloquee par la politique iframe.",
      "Image de banniere toujours en background meme quand une video existe (evite l'ecran noir WebView).",
      "Video : preload auto, type MIME explicite (video/mp4|webm), rechargement en Blob locale typee pour contourner les WebViews qui refusent application/octet-stream, play() controlee avec fallback, opacite visible apres loaded/canplay/playing.",
      "Suppression du hot-swap blob d'un <video> deja monte (cassait l'autoplay apres refresh). Choix definitif au mount : blob si deja en memoire, sinon URL d'origine.",
      "Cache-busting via helper withCacheVersion(url, ?v=updated_at) sur image et video.",
      "BFCache / iframe : listeners pageshow (restauration) et visibilitychange (relance video) pour les lancements successifs en webview (Discord Activity, etc.).",
      "Hauteur minimale stable min-h-[160px] sm:min-h-[180px] md:min-h-[220px]. Titre et slogan rendus uniquement si renseignes dans l'admin (chaines vides par defaut).",
      "Prechargement de la prochaine video du carrousel via <link rel=preload as=video>.",
      "━━━━━━━━━━ 🏠 PAGE D'ACCUEIL ━━━━━━━━━━",
      "Route /index ajoutee dans App.tsx pour les webviews qui chargent /index.",
      "default_view_mode recupere via PostgREST direct + window.__siteSettingsPromise__, fallback client Supabase si vide.",
      "Cache-first sur le mode d'affichage : valeur locale appliquee immediatement, state mis a jour seulement si la valeur BDD differe.",
      "━━━━━━━━━━ 🛍️ PRODUCT CARD ━━━━━━━━━━",
      "Dimensions explicites width={400} height={400} pour eviter le CLS.",
      "fetchpriority=high et loading=eager etendus aux 4 premieres cartes visibles.",
      "━━━━━━━━━━ 🚀 DÉPLOIEMENT REQUIS ━━━━━━━━━━",
      "Edge function à redéployer : admin-website (force Content-Type video/mp4|webm a l'upload des medias header).",
      "Aucune migration SQL, aucun nouveau secret, aucun nouveau bucket.",
    ],
    files: {
      modified: [
        "index.html",
        "src/App.tsx",
        "src/components/HeroBanner.tsx",
        "src/components/CachedVideo.tsx",
        "src/components/ProductCard.tsx",
        "src/pages/Index.tsx",
        "supabase/functions/admin-website/index.ts",
        "src/data/changelogs.ts",
        "CHANGELOG.md",
      ],
    },
  },

  {
    version: "2.91.2",
    date: "2026-06-10",
    title: "Nettoyage panel admin — Assistant IA & Plugins/API retires",
    scope: "safe-remix",
    changes: [
      "Suppression des composants AdminAIAssistant et AdminPlugins.",
      "Widgets retires de la grille Outils, onglets aiassistant et plugins retires des tabs.",
      "Nettoyage des imports (Sparkles, Puzzle) dans AdminTools, AdminPanel, AdminBottomNav.",
    ],
    files: {
      deleted: ["src/components/AdminAIAssistant.tsx", "src/components/AdminPlugins.tsx"],
      modified: [
        "src/components/AdminTools.tsx",
        "src/components/AdminPanel.tsx",
        "src/components/AdminBottomNav.tsx",
        "src/data/changelogs.ts",
      ],
    },
  },

  {
    version: "2.91.1",
    date: "2026-06-10",
    title: "Cache media local (IndexedDB) + invalidation auto sur nouvelle version",
    scope: "safe-remix",
    changes: [
      "Nouveau hook useCachedMediaUrl : resout une URL media en blob URL cachee de maniere reactive.",
      "CachedVideo tente immediatement de servir la blob URL au mount, sinon URL d'origine pendant que le telechargement IndexedDB se fait en arriere-plan.",
      "La banniere (image) et le poster video du header utilisent le meme mecanisme via decision unique au mount — voir 2.92.0 pour la suppression du hot-swap reseau→blob qui cassait l'autoplay.",
      "Nouvelle fonction runCacheInvalidationIfNeeded au boot : compare la date du dernier changelog avec un tampon localStorage. Si anterieur, purge site_settings_cache, product_view_mode, ordres widgets admin + cache media IndexedDB.",
      "Premiere visite : aucune purge, on pose simplement le tampon de version.",
    ],
    files: {
      created: ["src/hooks/useCachedMediaUrl.ts", "src/lib/cacheInvalidation.ts"],
      modified: [
        "src/components/CachedVideo.tsx",
        "src/components/HeroBanner.tsx",
        "src/main.tsx",
        "src/data/changelogs.ts",
      ],
    },
  },

  {
    version: "2.91.0",
    date: "2026-06-10",
    title: "Cache local etendu — widgets admin, vue produits, titre/slogan header",
    scope: "safe-remix",
    changes: [
      "Strategie cache-first appliquee progressivement a tous les etats de l'app, consolidee ici.",
      "Widgets / menus admin (DraggableWidgetGrid) : ordre sauvegarde en localStorage prioritaire. Affichage instantane au refresh (plus de saut visuel), BDD en fallback cross-device.",
      "Vue produits (grille/liste) sur la page d'accueil : valeur locale prioritaire, BDD en fallback.",
      "Titre et slogan du header : cache local affiche instantanement, state mis a jour uniquement si la valeur serveur differe vraiment. Valeurs par defaut passees a chaines vides — elements <h1>/<p> rendus seulement si renseignes dans le panel admin.",
      "AdminWebsite : a la sauvegarde, le cache localStorage est mis a jour immediatement — changements visibles au prochain refresh sans flash transitoire.",
    ],
    files: {
      modified: [
        "src/components/DraggableWidgetGrid.tsx",
        "src/components/AdminWebsite.tsx",
        "src/components/HeroBanner.tsx",
        "src/pages/Index.tsx",
      ],
    },
  },

  {
    version: "2.89.0",
    date: "2026-06-10",
    title: "Refonte des boutons du message de bienvenue Telegram — Mini App d'invitation",
    scope: "safe-remix",
    changes: [
      "Consolidation : suppression du type 'Avis', ajout puis refonte du type 'Invitations'. La premiere version (lien 24h via callback bot, ex-2.90.0) est OBSOLETE — remplacee par une Mini App dediee.",
      "━━━━━━━━━━ 🗑️ Suppression type 'Avis' ━━━━━━━━━━",
      "Retrait de l'option 'Avis' dans le selecteur de type de bouton (AdminTelegramWelcome). Boutons existants de type 'review' convertis en 'link' au chargement.",
      "━━━━━━━━━━ 🎟️ Nouveau type 'Invitations' (Mini App) ━━━━━━━━━━",
      "Le bouton 'Invitations' ouvre une Web App Telegram dediee /tg-invite (page TgInvitePage).",
      "Liens d'invitation crees a la demande via nouvelle edge function telegram-create-invite : validation initData Telegram (HMAC-SHA256), 5 minutes, usage unique, personnels.",
      "iOS/Desktop : ouverture auto via openTelegramLink. Android : bouton manuel 'Rejoindre'. Fermeture auto de la Mini App (tg.close) apres ouverture du lien.",
      "Securite : /tg-invite refuse l'acces si l'utilisateur arrive sans avoir clique sur le bouton d'invitation — redirection vers l'accueil sinon.",
      "Cote admin : selection multi-canaux/groupes (parmi ceux ou le bot est administrateur) via cases a cocher. Requiert que le bot soit admin avec droit d'inviter.",
      "Suppression du callback invite_create: cote webhook (remplace par web_app).",
      "━━━━━━━━━━ 🚀 DÉPLOIEMENT REQUIS ━━━━━━━━━━",
      "Edge function NOUVELLE a deployer : telegram-create-invite (validation HMAC-SHA256 de l'initData, creation de chat invite link 5min / member_limit=1).",
      "Edge function à redéployer : telegram-webhook (capture referral_code via /start, gestion bouton web_app au lieu du callback invite_create).",
      "supabase/config.toml : ajouter [functions.telegram-create-invite] avec verify_jwt = false.",
      "Secret requis cote bot : TELEGRAM_BOT_TOKEN (deja present si bot deja configure).",
      "Aucune migration SQL, aucun nouveau bucket.",
    ],
    files: {
      created: [
        "supabase/functions/telegram-create-invite/index.ts",
        "src/pages/TgInvitePage.tsx",
      ],
      modified: [
        "src/components/AdminTelegramWelcome.tsx",
        "src/App.tsx",
        "supabase/config.toml",
        "supabase/functions/telegram-webhook/index.ts",
        "src/data/changelogs.ts",
      ],
    },
  },

  {
    version: "2.88.0",
    date: "2026-06-06",
    title: "Système de parrainage — page dédiée, leaderboard, popups parrainés & paliers",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 🎁 PAGE PARRAINAGE (FRONTEND) ━━━━━━━━━━",
      "Nouvelle page /referrals accessible depuis Profil > bouton 'Parrainages' (icone Users dans ProfileSection).",
      "Card lien de parrainage avec bouton de copie.",
      "Card stats : nombre de parrains (cliquable → popup liste parrainés) + palier actuel (cliquable → popup tableau des paliers).",
      "Popup 'Mes parrainés' : avatar Telegram, pseudo, prenom/nom, date d'inscription.",
      "Popup 'Tableau des paliers' : liste TIER_STEPS (VIP → Palier 1 → ... → VIP 1000+), badge 'Actuel' sur palier atteint.",
      "Leaderboard top 10 parrains avec avatar, pseudo, nombre de filleuls, palier.",
      "━━━━━━━━━━ 🤖 BOT TELEGRAM ━━━━━━━━━━",
      "telegram-webhook capture le referral_code via /start <code> et le stocke dans telegram_interactions.referred_by_user_id + referred_at.",
      "Lien de parrainage genere cote front : https://t.me/<bot_username>?start=<referral_code>.",
      "━━━━━━━━━━ 🚀 DÉPLOIEMENT REQUIS ━━━━━━━━━━",
      "Edge function NOUVELLE a deployer : user-referral (actions get, leaderboard, my_referrals ; auth via session_token SHA-256 → session_tokens ; dechiffrement AES-GCM des champs Telegram).",
      "Edge function à redéployer : telegram-webhook (capture referral_code via /start <code>).",
      "supabase/config.toml : ajouter [functions.user-referral] avec verify_jwt = false.",
      "Migrations SQL a executer :",
      "  • ALTER TABLE app_users ADD COLUMN referral_code text UNIQUE.",
      "  • CREATE FUNCTION set_referral_code_default() + TRIGGER BEFORE INSERT sur app_users (genere 'ref' + 8 chars md5).",
      "  • ALTER TABLE telegram_interactions ADD COLUMN referred_by_user_id uuid REFERENCES app_users(id), referred_at timestamptz.",
      "  • ALTER TABLE telegram_interactions ADD COLUMN photo_url text, photo_fetched_at timestamptz (cache avatars 24h).",
      "  • Backfill : UPDATE app_users SET referral_code = 'ref' || substr(md5(id::text || random()::text), 1, 8) WHERE referral_code IS NULL.",
      "Secret requis : AES_ENCRYPTION_KEY (deja present si chiffrement Telegram deja en place), TELEGRAM_BOT_TOKEN.",
      "Bucket utilise : chat-images (existant) — sous-chemin tg-avatars/ pour les photos profil Telegram cachees. Filtre obligatoire des URLs api.telegram.org/file/bot (fuite token) → toujours re-fetch et re-uploader.",
    ],
    files: {
      created: [
        "src/pages/ReferralsPage.tsx",
        "supabase/functions/user-referral/index.ts",
      ],
      modified: [
        "src/components/ProfileSection.tsx",
        "src/App.tsx",
        "supabase/config.toml",
        "supabase/functions/telegram-webhook/index.ts",
        "src/data/changelogs.ts",
      ],
    },
  },


  {
    version: "2.87.1",

    date: "2026-06-06",
    title: "Panier meetup — contacts assignés, ticket interne, copie auto cross-app & toggle admin",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 🛒 PANIER MEETUP — CONTACTS ASSIGNÉS ━━━━━━━━━━",
      "🆕 Affichage des boutons de contact assignés sur la page de validation du panier (catégories de type meetup)",
      "🆕 2 boutons par ligne avec le titre du contact configuré dans Admin > Boutique > Liens de contact",
      "🆕 Chaque bouton redirige vers l'URL ou l'application du contact (Telegram, Signal, Session, Potato, WhatsApp, etc.)",

      "━━━━━━━━━━ 🎫 TICKET SUPPORT INTERNE ━━━━━━━━━━",
      "🆕 Bouton 'Créer un ticket de vérification' toujours affiché sous les contacts assignés",
      "🆕 Le système de ticket est entièrement interne à l'application — l'utilisateur ne quitte jamais l'app",
      "🆕 Toutes les données du ticket sont sécurisées par chiffrement AES-256-GCM",
      "🆕 Fonctionne comme fallback quand aucun mode de contact n'est ajouté ou en complément des contacts",

      "━━━━━━━━━━ 📋 COPIE AUTO CROSS-APP ━━━━━━━━━━",
      "🔧 Pour Telegram : le texte du panier est pré-rempli automatiquement via les schémas d'URL tg:// et t.me/",
      "🔧 Pour Signal, Session et Potato : copie automatique du texte du panier dans le presse-papiers avant ouverture de l'application",
      "🔧 Fallback visuel avec toast indiquant si le message a été copié ou s'il faut le coller manuellement",
      "🔧 Délai de 150 ms avant redirection pour garantir l'enregistrement du presse-papiers",

      "━━━━━━━━━━ 🛠️ ADMIN > BOUTIQUE > LIENS DE CONTACT ━━━━━━━━━━",
      "🆕 Nouvelle toggle « Bouton Créer le ticket de vérification » pour activer/désactiver l'ouverture de tickets internes MEET-UP depuis le panier",
      "🛒 Lorsqu'elle est désactivée : le bouton disparaît du panier MEET-UP et la création est bloquée côté serveur (cart-api)",
      "✅ Les tickets pour les commandes ENVOIE POSTAL et autres types restent toujours accessibles",
      "🗄️ Ajout colonne `meetup_ticket_enabled` (boolean, défaut true) sur `site_settings`",
      "🔧 Fix 403 sur la récupération du setting — transmission du `session_token` dans l'appel admin-telegram",
      "🐛 FIX REMIX : erreur au toggle OFF du bouton « Créer le ticket de vérification ». À vérifier lors du portage : (1) migration `meetup_ticket_enabled` appliquée sur `site_settings`, (2) actions `get_meetup_ticket_enabled` + `update_meetup_ticket_enabled` présentes dans `supabase/functions/admin-telegram/index.ts` (sinon 400 « Action inconnue »), (3) le toggle dans `AdminTelegramContactLinks.tsx` envoie bien `session_token` + `enabled` (boolean), (4) `cart-api` lit la colonne pour bloquer la création serveur.",
    ],
    files: {
      created: [
        "supabase/migrations/20260606142430_eca0b262-40b6-4c4c-96a4-eb8c48e471bf.sql",
      ],
      modified: [
        "src/components/AdminTelegramContactLinks.tsx",
        "src/pages/CartPage.tsx",
        "supabase/functions/admin-telegram/index.ts",
        "supabase/functions/cart-api/index.ts",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.87.0",
    date: "2026-06-06",
    title: "Déplacement — Liens de contact vers Boutique",
    scope: "safe-remix",
    changes: [
      "🔄 L'outil 'Liens de contact' est désormais accessible depuis Admin > Boutique au lieu d'Admin > Outils > Bot Telegram",
      "🔄 Le widget et la section 'contacts' ont été retirés de l'outil Telegram et intégrés dans la grille de la Gestion Boutique",
      "🔄 Cela prépare la généralisation future des liens de contact à d'autres applications que Telegram (panier, messageries, etc.)"
    ],
    files: {
      modified: [
        "src/components/AdminShop.tsx",
        "src/components/AdminTelegram.tsx",
        "src/data/changelogs.ts",
      ]
    }
  },
  {
    version: "2.86.1",
    date: "2026-06-04",
    title: "Fix — Création de compte (seed 16 mots)",
    scope: "safe-remix",
    changes: [
      "🐛 Correction de la génération de seed 16 mots lors de l'inscription — suppression d'un doublon de variable `clientIp` dans la Edge Function auth-register",
      "🔧 Renommage de la variable en `realClientIp` pour éviter le conflit de portée et permettre l'insertion correcte en base lors de la création de profil"
    ],
    files: {
      modified: ["supabase/functions/auth-register/index.ts"]
    }
  },
  {
    version: "2.86.0",
    date: "2026-06-04",
    title: "Médias Admin — Albums, métadonnées BBCode, téléchargement & édition",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 🖼️ GESTIONNAIRE DE MÉDIAS — REFONTE COMPLÈTE ━━━━━━━━━━",
      "🆕 Nouvel onglet **Albums** dans Admin > Médias : création, visualisation et suppression de dossiers virtuels regroupant photos/vidéos",
      "🆕 Vue détaillée d'album avec couverture automatique (premier média) et compteur d'éléments",
      "🆕 Bouton **FolderPlus** sur chaque média (photos/vidéos) : popup multi-sélection pour ajouter le média à un ou plusieurs albums simultanément",
      "🆕 Bouton **Pencil** : popup d'édition des métadonnées d'un média (titre, tags séparés par virgules, description BBCode jusqu'à 5000 caractères)",
      "🆕 Bouton **Download** : enregistrement direct du média dans la pellicule/téléchargements de l'appareil (fix: fetch blob + a.download au lieu d'open href)",
      "🆕 Bouton **Trash2** : suppression définitive du média depuis le bucket Storage + nettoyage des liaisons albums",
      "🎨 Icônes des actions agrandies (size 16, padding 2, ombre, hover transitions) — plus cliquables au doigt sur mobile",
      "🎨 Boutons repositionnés avec `flex-wrap gap-1.5` pour ne plus se chevaucher sur les vignettes",
      "🔧 Fix popup d'édition non rendue dans la vue album (extraction de `renderEditDialog()` partagé entre grid et album view)",
      "━━━━━━━━━━ 🗄️ BACK-END — NOUVELLES TABLES & ACTIONS ━━━━━━━━━━",
      "🗄️ Table `media_albums` (id, name, description, cover_bucket, cover_path, created_at, updated_at) + RLS admin-only",
      "🗄️ Table `media_album_items` (album_id, bucket, path, added_at) — liaison N-N médias/albums, unique (album_id, bucket, path)",
      "🗄️ Table `media_metadata` (bucket, path, title, description, tags[], timestamps) — unique (bucket, path), trigger `update_updated_at_column()`",
      "⚙️ Edge function `admin-media` étendue avec 11 nouvelles actions : `list_albums`, `create_album`, `delete_album`, `rename_album`, `add_to_albums`, `set_media_albums`, `list_album_items`, `remove_from_album`, `get_media_albums`, `get_metadata`, `set_metadata`",
      "⚙️ La suppression d'un média propage le nettoyage automatique dans `media_album_items`",
      "🔒 Toutes les actions d'écriture refusent les comptes **Demo Admin** (lecture seule)",
      "━━━━━━━━━━ 🧭 NAVIGATION ADMIN ━━━━━━━━━━",
      "🆕 Nouveau widget **« Médias »** (icône `FolderOpen`) ajouté à la grille `AdminDashboard.tsx` → ouvre `AdminMedia` via `onNavigate('medias')`",
      "🔧 Route `medias` câblée dans `AdminPanel.tsx` (`activeTab === 'medias' && <AdminMedia ... />`) et type `AdminTab` étendu dans `AdminBottomNav.tsx`",
      "🐛 FIX REMIX : si le widget Médias est absent du dashboard après portage, vérifier (1) entrée `{ id: 'medias', label: 'Médias', icon: FolderOpen, onClick: () => onNavigate?.('medias') }` dans `AdminDashboard.tsx`, (2) handler `activeTab === 'medias'` dans `AdminPanel.tsx`, (3) `'medias'` dans le type `AdminTab`.",
    ],
    files: {
      created: [
        "supabase/migrations/20260604172522_96dc962a-f1bb-428c-b9cc-c72fb34e1b0b.sql",
        "supabase/migrations/20260604175103_b6a8e75e-035f-47d7-b0f7-54ecbc4e1529.sql",
      ],
      modified: [
        "src/components/AdminMedia.tsx",
        "src/components/AdminDashboard.tsx",
        "src/components/AdminPanel.tsx",
        "src/components/AdminBottomNav.tsx",
        "src/integrations/supabase/types.ts",
        "supabase/functions/admin-media/index.ts",
        "src/data/changelogs.ts",
      ],
    },

  },

  {
    version: "2.85.3",
    date: "2026-06-03",
    title: "Wallets BTC / ETH / LTC — scan parallèle + cache 30s (rapidité ×10)",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ ⚡ WALLET ADMIN — SCAN ULTRA-RAPIDE ━━━━━━━━━━",
      "⚡ Refonte des actions `get_balance` et `list_transactions` des trois wallets admin (BTC, LTC, ETH)",
      "⚡ Scan des adresses dérivées en parallèle avec pool de workers (concurrency 10–12) au lieu d'un `for` séquentiel — temps divisé par ~10 sur les wallets actifs",
      "⚡ Récupération du tip de la blockchain (hauteur de bloc) et des transactions en `Promise.all` simultané",
      "⚡ Cache mémoire 30s par isolate (`_balanceCache`, `_txCache`) — les ouvertures répétées du panel sont instantanées (flag `cached: true` retourné)",
      "⚡ Option `force_refresh: true` côté client pour bypass le cache à la demande",
      "⚡ Mêmes optimisations appliquées au calcul du solde lors d'un retrait (scan des UTXOs/balances parallélisé)",
    ],
    files: {
      modified: [
        "supabase/functions/admin-wallet/index.ts",
        "supabase/functions/admin-ltc-wallet/index.ts",
        "supabase/functions/admin-eth-wallet/index.ts",
        "src/data/changelogs.ts",
      ],
    },
  },

  {
    version: "2.85.2",
    date: "2026-06-03",
    title: "Wallets BTC / ETH / LTC — auto-rescan on-chain des factures pending",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 💰 FACTURATION CRYPTO — AUTO-RESCAN ON-CHAIN ━━━━━━━━━━",
      "💰 BTC / ETH / LTC : ajout d'un check on-chain actif dans l'action `get_pending` pour récupérer les factures confirmées alors que le dialogue de paiement était fermé",
      "💰 Re-vérification de la blockchain (blockstream.info pour BTC, litecoinspace.org pour LTC, blockscout pour ETH) à chaque appel `get_pending`",
      "💰 Comparaison sats/wei reçus vs montant attendu avec tolérance 2%",
      "💰 Si confirmé : passage à `confirmed`, crédit auto du solde (`app_users.balance_eur`) ou validation de la commande liée (`pending_order_id` → `orders.status = payee`)",
      "💰 Notifications `wallet_credited` ou `order_paid` envoyées selon le contexte",
      "💰 Si détecté mais pas encore confirmé : mise à jour `txid` + `confirmations` sans crédit",
      "💰 Plus aucune facture ne reste bloquée en pending après confirmation réseau si l'utilisateur a fermé l'app",
    ],
    files: {
      modified: [
        "supabase/functions/invoice-api/index.ts",
        "supabase/functions/ltc-invoice-api/index.ts",
        "supabase/functions/eth-invoice-api/index.ts",
        "src/data/changelogs.ts",
      ],
    },
  },

  {
    version: "2.85.1",
    date: "2026-06-03",
    title: "Tchat groupe — membres persistants, compteur en ligne & icônes thématiques",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 💬 TCHAT GROUPE — MEMBRES PERSISTANTS ━━━━━━━━━━",
      "💬 La liste des membres du tchat conserve désormais chaque utilisateur ayant envoyé un message, même si ses messages ont été supprimés par la suite",
      "💬 Filtrage côté Edge Function : un utilisateur est conservé dans la liste s'il a au moins un message (y compris supprimé) ou une présence active dans les sessions récentes",
      "💬 Nouvelle table `chat_user_presence` et logique d'agrégation dans `group-chat` pour tracker l'activité des participants indépendamment des messages affichés",

      "━━━━━━━━━━ 🟢 HEADER — COMPTEUR EN LIGNE (3H) ━━━━━━━━━━",
      "🟢 Le header du tchat affiche désormais le nombre total de membres ainsi que le nombre d'utilisateurs en ligne sur les 3 dernières heures",
      "🟢 Format d'affichage : '3 membres — 2 en ligne' avec comparaison entre la liste des membres du tchat et les sessions utilisateurs récentes (Edge Function `get_chat_stats`)",
      "🟢 Le compteur 'en ligne' reflète les utilisateurs du tchat présents sur le site au cours des 3 dernières heures via `user_session_history`",

      "━━━━━━━━━━ 🎨 HEADER — ICÔNES THÉMATIQUES ━━━━━━━━━━",
      "🎨 Remplacement des emojis textuels (👥, 🟢) par des icônes Lucide thématiques dans les headers du tchat groupe et de la page membres",
      "🎨 Icône `Users` pour le compteur de membres et icône `Circle` remplie pour l'indicateur en ligne — couleur primaire du thème (cyan/violet néon)",
      "🎨 Uniformisation du style sur les deux pages : `GroupChatPage` et `ChatMembersPage`",
    ],
    files: {
      created: [
        "supabase/migrations/20260603190632_be7f4b55-0aa3-46c2-866f-9a3b75fc5c99.sql",
      ],
      modified: [
        "src/pages/GroupChatPage.tsx",
        "src/pages/ChatMembersPage.tsx",
        "supabase/functions/group-chat/index.ts",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.85.0",
    date: "2026-06-03",
    title: "Fix tchat — messages persistants, CORS universel & état déconnecté",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 💬 TCHAT — MESSAGES PERSISTANTS ━━━━━━━━━━",
      "💬 Correction du bug où les messages précédents disparaissaient lors de l'envoi d'un nouveau message",
      "💬 Le compteur visibleMessageCount est désormais synchronisé avec messages.length via un useEffect pour éviter le rognage involontaire de l'historique",
      "💬 Gestion robuste de l'envoi : try/catch/finally dans handleSend — le message optimiste est conservé en cas d'erreur réseau et marqué comme 'uploading'",
      "💬 Filtrage du message optimiste uniquement en cas d'erreur explicite contenant 'banni' ou 'fermé', pas sur toute erreur réseau",

      "━━━━━━━━━━ 🌐 CORS — DOMAINE UNIVERSEL ━━━━━━━━━━",
      "🌐 Suppression de l'allowlist en dur sur l'Edge Function group-chat (plugsmarketv2.lovable.app, v2.plugs-market.fr, etc.)",
      "🌐 Reflet dynamique du header Origin dans Access-Control-Allow-Origin — tous les domaines remix/custom sont automatiquement acceptés sans modification de code",
      "🌐 L'authentification reste sécurisée via session_token dans le body (pas de cookies), donc le CORS ouvert n'impacte pas la sécurité",
      "🌐 La fonction isOriginAllowed retourne désormais systématiquement true",

      "━━━━━━━━━━ 🔒 TCHAT — ÉTAT DÉCONNECTÉ ━━━━━━━━━━",
      "🔒 Nouveau design de l'état vide quand l'utilisateur n'est pas connecté — remplace le texte 'Soyez le premier à envoyer un message'",
      "🔒 Carte centrée avec icône Shield dans un cercle gradient néon (cyan/violet), titre 'Tchat chiffré' et message 'Connectez-vous pour rejoindre la conversation...'",
      "🔒 Design aligné avec le modèle du remix The Wizard Ice Hash",
    ],
    files: {
      modified: [
        "src/pages/GroupChatPage.tsx",
        "supabase/functions/group-chat/index.ts",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.84.1",
    date: "2026-06-02",
    title: "Purge auto messages bot Telegram, message de bannissement & visiteurs étendus",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 🤖 TELEGRAM — SUPPRESSION AUTO DES MESSAGES BOT ━━━━━━━━━━",
      "🤖 La purge lors d'un bannissement supprime désormais aussi les messages envoyés PAR le bot (messages de bienvenue, invitations, avis de ban) — plus seulement ceux de l'utilisateur",
      "🤖 Augmentation de la plage de scan à 1500 messages avec lookahead de +100 IDs pour capturer les messages envoyés par le bot après la dernière interaction de l'utilisateur",
      "🤖 Utilisation systématique des deux tokens (principal et secours) lors de la suppression pour maximiser le nettoyage",
      "🤖 Archivage automatique de tous les IDs de messages envoyés par le bot dans `telegram_archived_messages` avec mise à jour de `last_message_id` dans `telegram_interactions`",
      "🤖 Purge immédiate déclenchée si un utilisateur déjà banni tente d'interagir avec le bot via le webhook",

      "━━━━━━━━━━ 📨 TELEGRAM — MESSAGE DE BANNISSEMENT ━━━━━━━━━━",
      "📨 Après la suppression des messages, le bot envoie automatiquement un message de bannissement à l'utilisateur avec la raison et la durée (permanente ou date d'expiration en heure de Paris)",
      "📨 Envoi sécurisé avec try/catch — l'échec de l'envoi n'interrompt pas la logique de bannissement",

      "━━━━━━━━━━ 👥 VISITEURS — LISTE ÉTENDUE ━━━━━━━━━━",
      "👥 L'onglet Visiteurs affiche désormais aussi les membres inscrits et les utilisateurs Telegram (pas uniquement les anonymes)",
      "👥 Badge 'Membre' (primary), 'Telegram' (#229ED9) ou 'Anonyme' (muted) sur chaque entrée pour distinguer l'origine",
      "👥 Recherche élargie : filtre aussi par `display_label` (pseudo résolu depuis app_users ou telegram_interactions)",
      "👥 Bouton 'Bannir' conditionnel — visible uniquement pour les visiteurs anonymes (les membres et Telegram ont leur propre flux de bannissement)",
      "👥 Agrégation par `subject_key` avec champ `kind` ('anonymous' | 'user' | 'telegram') côté Edge Function",

      "━━━━━━━━━━ ⛔ BANNISSEMENT — PROPAGATION AUTO PAR IP ━━━━━━━━━━",
      "⛔ Bannir un visiteur anonyme propage automatiquement le bannissement aux comptes inscrits (`app_users`) et aux utilisateurs Telegram partageant les mêmes empreintes IP",
      "⛔ Scan de `user_session_history` par `ip_hash` pour identifier tous les `user_id` et `telegram_chat_id` liés à la session du visiteur banni",
      "⛔ Bannissement synchronisé des comptes Site : mise à jour `is_banned`, `banned_at`, `ban_until`, `ban_reason`, suppression des `session_tokens` — sauf pour les grades Admin",
      "⛔ Bannissement synchronisé des utilisateurs Telegram : appel automatique à `admin-telegram` avec `action: 'ban_telegram_user'` et la raison liée au visiteur",
      "⛔ Retour de la propagation dans la réponse de l'Edge Function (`propagation.users_banned`, `propagation.telegrams_banned`)",

      "━━━━━━━━━━ 🔓 DÉBANNISSEMENT — PROPAGATION AUTO PAR IP ━━━━━━━━━━",
      "🔓 Débannir un visiteur anonyme propage automatiquement le débannissement aux comptes inscrits et aux utilisateurs Telegram partageant les mêmes empreintes IP",
      "🔓 Scan de `user_session_history` par `ip_hash` pour identifier tous les `user_id` et `telegram_chat_id` liés à la session du visiteur débanni",
      "🔓 Débannissement synchronisé des comptes Site : réinitialisation `is_banned: false`, `banned_at: null`, `ban_until: null`, `ban_reason: null` — sauf pour les grades Admin",
      "🔓 Débannissement synchronisé des utilisateurs Telegram : appel automatique à `admin-telegram` avec `action: 'unban_telegram_user'`",
      "🔓 Retour de la propagation dans la réponse de l'Edge Function (`propagation.users_unbanned`, `propagation.telegrams_unbanned`)",

      "━━━━━━━━━━ 🔓 DÉBANNISSEMENT — RÉCUPÉRATION ACCÈS SITE ━━━━━━━━━━",
      "🔓 La page BannedPage vérifie périodiquement auprès du serveur si le bannissement est toujours actif",
      "🔓 Si le bannissement est levé (débannissement admin ou expiration), le cache local est purgé automatiquement et l'utilisateur est redirigé vers l'accueil",
    ],
    files: {
      created: [
        "src/pages/BannedPage.tsx",
      ],
      modified: [
        "src/components/AdminUsersList.tsx",
        "supabase/functions/admin-telegram/index.ts",
        "supabase/functions/telegram-webhook/index.ts",
        "supabase/functions/admin-users/index.ts",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.84.0",
    date: "2026-06-02",
    title: "Refonte page Utilisateurs — Tracking IP, sessions, bannissements & masque infos sensibles",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 🔒 SÉCURITÉ — TRACKING IP & CHIFFREMENT ━━━━━━━━━━",
      "🔒 Tracking IP en temps réel — nouveau composant `IpTracker` qui capture l'adresse IP (IPv4/IPv6) à chaque changement de page avec un throttle de 15 secondes (monté globalement dans `App.tsx`)",
      "🔒 Chiffrement AES-256-GCM des adresses IP et des données personnelles (username, first_name, last_name, language_code) avant stockage en base — seul l'admin voit la valeur en clair",
      "🔒 Affichage IP dans le panel admin — colonnes `last_ip` et `last_ip_at` sur la fiche de chaque utilisateur (onglets Site et Telegram)",
      "🔒 Nouvelle table `user_session_history` — IPs et User-Agents stockés chiffrés AES-256-GCM (colonnes `ip_encrypted`, `user_agent_encrypted`) + hashs SHA-256 (`ip_hash`, `ua_hash`) pour dédupliquer les sessions sans exposer la valeur",
      "🔒 Nouvelle table `banned_visitors` — IP et user-agent chiffrés AES-256-GCM",
      "🔒 RLS RESTRICTIVE deny-all sur `user_session_history` et `banned_visitors` — accès uniquement via Edge Function `admin-users` avec vérification du grade Admin (service_role uniquement)",
      "🔒 Décryptage côté serveur (Edge Function) — le client ne reçoit que les valeurs déjà déchiffrées",
      "🔒 Tracking étendu aux visiteurs anonymes via un `visitor_id` UUID local stocké en localStorage — aucune donnée personnelle exposée, identifiant purement technique",

      "━━━━━━━━━━ 🤖 TELEGRAM — MINI APP & BOTS ━━━━━━━━━━",
      "🤖 Vérification HMAC-SHA256 des `initData` Telegram via la fonction `track-ip`",
      "🤖 Upsert automatique dans `telegram_interactions` à l'ouverture de la Mini App (même sans message préalable au bot)",
      "🤖 Fallback initData côté serveur — parsing de `user.id` via URLSearchParams si `telegram_chat_id` absent du client",
      "🤖 Détection multi-source IP : headers X-Forwarded-For, CF-Connecting-IP, X-Real-IP",
      "🤖 Synchronisation croisée — l'IP Telegram est aussi mise à jour sur `app_users` si `telegram_id` est lié",

      "━━━━━━━━━━ ✨ PANEL UTILISATEURS — SESSIONS & MATÉRIEL ━━━━━━━━━━",
      "✨ Affichage du matériel utilisé (appareil · navigateur · OS) sous l'adresse IP de chaque utilisateur (onglets Site et Telegram) — parser User-Agent maison `parseUserAgent` (`src/lib/userAgent.ts`)",
      "✨ Bouton « VOIR TOUTES LES SESSIONS » sur chaque utilisateur : popup `UserSessionsDialog` listant toutes les IPs et matériels utilisés, dates de 1ʳᵉ/dernière connexion et compteur de visites par session",
      "✨ Nouvel onglet « Visiteurs » dans le panel Utilisateurs — liste tous les visiteurs anonymes (ID visiteur persistant en localStorage), non inscrits ni liés à Telegram",
      "✨ Tri par défaut des utilisateurs Site du plus récemment actif au plus ancien (basé sur `last_ip_at`) — alignement avec l'onglet Telegram",
      "✨ Recherche élargie : la barre des onglets Site, Telegram et Visiteurs filtre désormais aussi par adresse IP (en plus du nom / ID / username)",

      "━━━━━━━━━━ ⛔ BANNISSEMENTS — SITE, TELEGRAM & VISITEURS ━━━━━━━━━━",
      "⛔ Lien « BANNIS » en rouge à droite du titre de la page Utilisateurs — affiche entre parenthèses le total global (Site + Telegram + Visiteurs) et redirige vers la page dédiée",
      "⛔ Nouvelle page « Utilisateurs Bannis » (`AdminBannedUsers`) accessible depuis le panel admin (tab Bannis dans la navigation)",
      "⛔ Onglet « Site » : liste les utilisateurs inscrits bannis avec grade, solde, IP, matériel, raison du ban, date et expiration",
      "⛔ Onglet « Telegram » : liste les utilisateurs Telegram bannis avec ID, nom, username, IP, matériel, raison, date et expiration",
      "⛔ Onglet « Visiteurs » : liste les visiteurs anonymes bannis (ID visiteur, IP, matériel, raison, date, expiration)",
      "⛔ Bouton « Bannir » sur chaque visiteur anonyme (avec raison optionnelle) et bouton « Débannir » sur chaque utilisateur banni (Site / Telegram / Visiteurs) avec confirmation",
      "⛔ Badges de bannissement et raisons affichés directement sur les cartes utilisateurs dans l'onglet Utilisateurs (alignement avec l'onglet Telegram)",
      "⛔ Recherche par nom ou IP sur les trois onglets Bannis",

      "━━━━━━━━━━ 👁️ MASQUE INFOS SENSIBLES ━━━━━━━━━━",
      "👁️ Icône œil (toggle ouvert/barré) à droite du titre « Utilisateurs » — masque/affiche les informations sensibles (IPs, IDs Telegram, matériel, soldes wallet) dans les cartes et les popups",
      "👁️ Préférence persistée en localStorage (`admin_hide_sensitive`) — restaurée à chaque visite sans intervention",
      "👁️ Lookup IP désactivé quand le masque est actif (sécurité)",
      "👁️ Prop `hideSensitive` propagée à `UserSessionsDialog` pour masquer IPs et matériels dans les sessions",
      "👁️ Affichage du compteur d'utilisateurs même quand il n'y en a qu'un seul (badge « 1 »)",

      "━━━━━━━━━━ 🛠️ EDGE FUNCTIONS & BACK-END ━━━━━━━━━━",
      "🛠️ Edge Function `track-ip` : enregistre désormais l'historique de session (upsert avec compteur `seen_count`) à chaque navigation pour les visiteurs anonymes, comptes Site et utilisateurs Telegram (et leurs comptes Site liés)",
      "🛠️ Edge Function `admin-users` : nouvelles actions `list_sessions`, `list_visitors`, `list_banned_users`, `list_banned_visitors`, `unban_user`, `ban_visitor`, `unban_visitor`",
      "🛠️ Edge Function `admin-telegram` : nouvelle action `list_banned_telegram_users`",
      "🛠️ Correction décryptage AES-256-GCM dans `admin-users` — fermeture manquante de la fonction `decryptAes` qui empêchait l'affichage des IPs en clair",
    ],
    files: {
      created: [
        "src/components/IpTracker.tsx",
        "src/components/UserSessionsDialog.tsx",
        "src/components/AdminBannedUsers.tsx",
        "src/lib/userAgent.ts",
        "supabase/functions/track-ip/index.ts",
        "supabase/migrations/20260602172426_5f06f0ea-9d0b-47e5-9df4-081cfcd5abf2.sql",
        "supabase/migrations/20260602175530_ebdb96eb-4fb2-4953-ae44-8be978f6cf0a.sql",
        "supabase/migrations/*_create_banned_visitors.sql",
      ],
      modified: [
        "src/App.tsx",
        "src/hooks/useAuth.tsx",
        "src/components/AdminUsersList.tsx",
        "src/components/AdminPanel.tsx",
        "src/components/AdminBottomNav.tsx",
        "src/components/IpTracker.tsx",
        "supabase/functions/track-ip/index.ts",
        "supabase/functions/admin-users/index.ts",
        "supabase/functions/admin-telegram/index.ts",
        "src/data/changelogs.ts",
        "CHANGELOG.md",
      ],
    },
  },
  {
    version: "2.83.3",
    date: "2026-06-01",
    title: "Correctifs de sécurité — panel admin, tchat, webhooks et tokens Telegram",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 🔒 SÉCURITÉ — PANEL ADMIN ━━━━━━━━━━",
      "🔒 Restriction de la table `admin_widget_orders` : SELECT limité au rôle `service_role` uniquement — la structure interne du panel admin n'est plus lisible publiquement",
      "🔒 Outil d'export base de données réservé aux administrateurs authentifiés avec vérification du grade Admin",

      "━━━━━━━━━━ 🔒 SÉCURITÉ — TCHAT & MÉDIAS ━━━━━━━━━━",
      "🔒 Authentification requise sur l'endpoint `purge-old-chat-media` : seuls les admins peuvent purger les messages et médias (mode cron via service_role ou manuel via session token)",
      "🔒 Ré-hébergement sécurisé des avatars Telegram : les images sont téléchargées côté serveur et stockées dans le bucket `chat-images` sous `tg-avatars/` — le token du bot n'est plus jamais exposé dans une URL client",
      "🔒 Purge des anciennes URLs d'avatars contenant le token brut (`api.telegram.org/file/bot{TOKEN}/...`) dans la base de données",

      "━━━━━━━━━━ 🔒 SÉCURITÉ — EXTENSIONS & WEBHOOKS ━━━━━━━━━━",
      "🔒 Extensions PostgreSQL déplacées du schéma `public` vers des schémas dédiés (`extensions`, `cron`, `vault`) pour respecter les bonnes pratiques de sécurité",
      "🔒 Validation des URLs webhook avant tout appel `fetch` : blocage des adresses IP privées (10.x, 172.16.x, 192.168.x, 127.x, 169.254.x) et restriction au protocole HTTPS",
      "🔒 Blocage SSRF sur l'endpoint `get_links` du tchat : vérification des hôtes privés/loopback avant récupération des métadonnées OG",

      "━━━━━━━━━━ 🔒 SÉCURITÉ — REVIEWS & API ━━━━━━━━━━",
      "🔒 Retrait des `user_id` bruts de l'API publique `get_reviews` — seul le `username` est exposé pour éviter l'énumération d'utilisateurs",
      "🔒 Validation des URLs webhook côté serveur dans `plugin-api` pour prévenir les attaques SSRF vers l'infrastructure interne",
    ],
    files: {
      created: [
        "supabase/migrations/20260601222726_ddfadd73-1577-4768-8037-1b2c65114b17.sql",
        "supabase/migrations/20260601224111_925323e4-405a-4d53-89e4-6c261dbcf5df.sql",
        "supabase/migrations/20260601230021_19079634-66c7-4c4f-b589-c64b76afba76.sql",
      ],
      modified: [
        "src/components/DraggableWidgetGrid.tsx",
        "supabase/functions/admin-widget-order/index.ts",
        "supabase/functions/purge-old-chat-media/index.ts",
        "supabase/functions/group-chat/index.ts",
        "supabase/functions/plugin-api/index.ts",
        "supabase/functions/product-reviews/index.ts",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.83.2",
    date: "2026-06-01",
    title: "Outil Admin Telegram Utilisateurs — vérification de joignabilité et liens de contact",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ ✨ NOUVEAUTÉS ━━━━━━━━━━",
      "✨ Bouton « Vérifier la joignabilité » (icône Radar) dans l'en-tête de la liste des utilisateurs Telegram",
      "✨ Vérification en temps réel de quels utilisateurs sont réellement joignables par le Bot principal et le Bot secours après un changement de token",
      "✨ Test par batch de 20 utilisateurs avec sendChatAction(typing) sur chaque bot — mise à jour automatique des flags used_main_bot et used_backup_bot en base",
      "✨ Résultat affiché en toast : « Principal : X/Total • Secours : Y/Total »",

      "━━━━━━━━━━ 🔗 LIENS & UX ━━━━━━━━━━",
      "🔗 Le @username de chaque utilisateur est désormais un lien cliquable vers https://t.me/username avec target=\"_blank\" et rel=\"noopener noreferrer\"",
      "🔗 Ouverture du profil Telegram de l'utilisateur dans un nouvel onglet pour un contact direct",
    ],
    files: {
      modified: [
        "src/components/AdminTelegramUsers.tsx",
        "supabase/functions/admin-telegram/index.ts",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.83.1",
    date: "2026-06-01",
    title: "Paramètres de stockage local — gestion du cache et données utilisateur",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ ✨ NOUVEAUTÉS ━━━━━━━━━━",
      "✨ Nouvelle page « Stockage local » accessible depuis Profil > Paramètres > Données et stockage",
      "✨ Graphique donut SVG interactif montrant la répartition du stockage : Photos, Vidéos, Autres médias, Préférences locales",
      "✨ Liste détaillée des catégories avec icônes colorées, taille formatée et pourcentage d'utilisation",
      "✨ Barre de progression du quota global du navigateur avec alerte si > 80 %",
      "✨ Bouton « Vider le cache média » avec boîte de dialogue de confirmation et barre de progression animée",
      "✨ Vidage par lots de 50 entrées pour fluidité et retour visuel en temps réel (0 → 100 %)",
      "✨ Préférences locales (session, panier) préservées lors du vidage — seul le cache média est touché",

      "━━━━━━━━━━ 🔒 SÉCURITÉ & UX ━━━━━━━━━━",
      "🔒 L'utilisateur garde le contrôle total : confirmation explicite avant suppression",
      "🔒 Les données sensibles (auth, panier, paramètres) ne sont jamais effacées par l'outil de vidage",
      "🔒 Fallback transparent si IndexedDB est indisponible ou refusé par le navigateur",

      "━━━━━━━━━━ 🔧 CORRECTIFS ━━━━━━━━━━",
      "🔧 Correction du bug « Lecture impossible » sur les vidéos après retour navigation : CachedVideo garde l'URL originale et alimente le cache en arrière-plan via warmCache()",
      "🔧 Correction du flash d'image cassée lors du refresh/navigation : CachedImage choisit définitivement son src au montage (blob si déjà en cache, sinon URL originale) via peekCachedUrl()",
      "🔧 Ajout de discardCachedObjectUrl() pour nettoyer les URLs blob obsolètes après erreur de chargement",
      "🔧 Nouvelles fonctions peekCachedUrl() (lecture synchrone sans fetch) et warmCache() (remplissage arrière-plan sans swap de src) dans mediaCache.ts",
    ],
    files: {
      created: [
        "src/components/StoragePage.tsx",
      ],
      modified: [
        "src/components/SettingsPage.tsx",
        "src/lib/mediaCache.ts",
        "src/components/CachedVideo.tsx",
        "src/components/CachedImage.tsx",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.83.0",
    date: "2026-06-01",
    title: "Cache IndexedDB local pour images et vidéos — réduction des coûts Storage",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ ✨ NOUVEAUTÉS ━━━━━━━━━━",
      "✨ Système de cache média côté client via IndexedDB avec stratégie stale-while-revalidate",
      "✨ Quota configurable : 1 Go par défaut avec éviction LRU automatique lors du dépassement",
      "✨ Durée de vie par défaut : 30 jours — les entrées expirées sont purgées automatiquement",
      "✨ Stockage par hash SHA-256 de l'URL pour un accès O(1) et cohérence cross-session",
      "✨ Fonction resolveCachedUrl() qui sert le blob depuis le cache si valide, sinon fetch + stockage",
      "✨ Hook React useCachedMedia() pour consommer le cache facilement dans n'importe quel composant",
      "✨ Composants CachedImage et CachedVideo prêts à l'emploi (drop-in replacement de <img> et <video>)",

      "━━━━━━━━━━ 🎨 INTÉGRATIONS ━━━━━━━━━━",
      "🎨 HeroBanner : la vidéo de bannière est désormais servie depuis le cache local après la 1ʳᵉ lecture",
      "🎨 ProductImageCarousel : les images produit utilisent CachedImage avec lazy loading",
      "🎨 ProductVideoPlayer : le lecteur vidéo produit intègre CachedVideo sans altération du comportement (play, pause, seek, contrôles natifs)",

      "━━━━━━━━━━ ⚡ PERFORMANCE ━━━━━━━━━━",
      "⚡ Réduction drastique des requêtes réseau répétées vers le Storage cloud",
      "⚡ Affichage quasi instantané des médias dès la 2ᵉ visite",
      "⚡ Gestion des requêtes inflight pour éviter les téléchargements en double simultanés",
      "⚡ Fallback transparent à l'URL d'origine si IndexedDB est indisponible, plein, ou en erreur",

      "━━━━━━━━━━ 🔧 CORRECTIFS ━━━━━━━━━━",
      "🔧 Correction du bug « Lecture impossible » sur les vidéos après navigation/refresh : CachedVideo garde désormais l'URL originale comme src et alimente le cache en arrière-plan via warmCache() au lieu de résoudre le blob après montage",
      "🔧 Correction du flash d'image cassée lors du refresh ou retour navigation : CachedImage choisit définitivement son src au montage (blob: via peekCachedUrl() si déjà en cache, sinon l'URL originale) et ne le modifie plus jamais",
      "🔧 Ajout de discardCachedObjectUrl() pour révoquer et nettoyer les URLs blob obsolètes après une erreur de chargement",
      "🔧 Nouvelle fonction peekCachedUrl() : recherche synchrone dans la map objectUrls sans jamais déclencher de fetch — utilisée pour choisir le src initial",
      "🔧 Nouvelle fonction warmCache() : remplit IndexedDB + la map objectUrls en arrière-plan sans jamais retourner une URL blob ni swapper le src d'un élément déjà monté",
      "🔧 Set warmInflight pour éviter les doublons de requêtes de cache en arrière-plan",

      "━━━━━━━━━━ ℹ️ NOTE REMIX ━━━━━━━━━━",
      "ℹ️ Aucune migration DB requise — le cache est entièrement côté client",
      "ℹ️ Les fichiers déjà en ligne sur le Storage source restent accessibles normalement ; le cache ne fait que les copier localement",
    ],
    files: {
      created: [
        "src/lib/mediaCache.ts",
        "src/hooks/useCachedMedia.ts",
        "src/components/CachedImage.tsx",
        "src/components/CachedVideo.tsx",
      ],
      modified: [
        "src/components/HeroBanner.tsx",
        "src/components/ProductImageCarousel.tsx",
        "src/components/ProductVideoPlayer.tsx",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.81.0",
    date: "2026-05-29",
    title: "Sauvegarde automatique de la base de données",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ ✨ NOUVEAUTÉS ━━━━━━━━━━",
      "✨ Nouveau module « Sauvegarde automatique » dans Admin > Outils > Base de données",
      "✨ Export complet de la base au format JSON (toutes les tables métier, config, utilisateurs, commandes, plugins…)",
      "✨ Upload automatique du dump dans un dossier privé de ton Google Drive via le connecteur Lovable Cloud (scope drive.file : l'app ne voit que les fichiers qu'elle crée)",
      "✨ Fréquence configurable en heures (ex. 24 = quotidien, 168 = hebdo), entre 1h et 720h",
      "✨ Rétention configurable : les anciens backups au-delà du seuil sont supprimés automatiquement du Drive",
      "✨ Bouton « Lancer maintenant » pour déclencher un backup manuel à la demande (test ou snapshot avant intervention)",
      "✨ Historique des 50 derniers backups avec statut (succès/erreur), taille, date, déclencheur (auto/manuel) et message d'erreur éventuel",
      "✨ Planificateur pg_cron horaire qui vérifie l'intervalle et déclenche le backup au bon moment, même si personne n'est connecté",
      "✨ Dossier Drive créé automatiquement au 1er backup (nom personnalisable), ID mémorisé pour les runs suivants",

      "━━━━━━━━━━ 🔒 SÉCURITÉ ━━━━━━━━━━",
      "🔒 Tables `backup_settings` et `backup_history` en RLS RESTRICTIVE service_role only — aucun accès direct côté client",
      "🔒 Edge function `admin-backup` protégée par vérification du token de session et du grade Admin",
      "🔒 Edge function `backup-run` authentifiée soit par service_role (manuel), soit par un secret cron stocké en DB (auto)",

      "━━━━━━━━━━ 🛠️ CORRECTIFS ━━━━━━━━━━",
      "🛠️ Déploiement initial des edge functions `admin-backup` et `backup-run` (corrige l'erreur « Edge Function not found » au premier appel)",
      "🛠️ Renommage du titre de la carte en « Sauvegarde automatique » (Google Drive reste un détail d'implémentation interne)",
      "🛠️ Retrait du lien direct vers le fichier Drive dans la liste d'historique pour alléger l'UI mobile",

      "━━━━━━━━━━ 📌 GUIDE POUR LES PROCHAINES ÉVOLUTIONS ━━━━━━━━━━",
      "📌 Connecter le compte Google Drive via Connectors > Lovable Cloud avant la 1ère activation (sinon l'upload échoue avec 401)",
      "📌 Pour ajouter un autre destination (Dropbox, S3, OneDrive…) : dupliquer `backup-run`, remplacer le bloc Drive par l'API cible, ajouter un champ `destination` dans `backup_settings`",
      "📌 Pour restaurer un backup : télécharger le JSON depuis Drive et utiliser l'outil Import existant dans Admin > Base de données (les noms de tables et l'ordre des dépendances sont conservés)",
      "📌 Pour étendre la liste des tables exportées : éditer `EXPORTABLE_TABLES` dans `supabase/functions/backup-run/index.ts`",
      "📌 Pour notifier l'admin en cas d'échec : ajouter un appel à `notify-admin` dans le bloc catch de `backup-run`",
    ],
    files: {
      created: [
        "src/components/AdminAutoBackup.tsx",
        "supabase/functions/backup-run/index.ts",
        "supabase/functions/admin-backup/index.ts",
        ".lovable/memory/features/auto-backup-drive.md",
      ],
      modified: [
        "src/components/AdminDatabase.tsx",
        "src/data/changelogs.ts",
        "src/integrations/supabase/types.ts",
        ".lovable/memory/index.md",
      ],
    },
  },
  {

    version: "2.80.1",
    date: "2026-05-29",
    title: "Retrait complet de l'intégration BTCPay Server",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 🗑️ SUPPRESSIONS ━━━━━━━━━━",
      "🗑️ Suppression complète de l'intégration BTCPay Server — le wallet Bitcoin HD natif du panel admin devient l'unique solution de paiement BTC",
      "🗑️ Suppression de l'edge function `admin-btcpay` (gestion config, test connexion, déconnexion)",
      "🗑️ Suppression de la table `btcpay_config` de la base de données (URL serveur, store ID, clé API chiffrée)",
      "🗑️ Retrait de `btcpay_config` des listes d'export/import et de rotation de clé de chiffrement",

      "━━━━━━━━━━ ✏️ MISES À JOUR ━━━━━━━━━━",
      "✏️ Mise à jour de la page Fonctionnalités : description Bitcoin remplacée par « Wallet HD intégré, adresse dédiée par commande »",
      "✏️ Description du panneau de rotation de clé nettoyée (mention BTCPay retirée)",
    ],
    files: {
      modified: [
        "src/pages/FeaturesPage.tsx",
        "src/components/AdminDatabase.tsx",
        "supabase/functions/admin-database/index.ts",
        "supabase/functions/admin-rotate-encryption/index.ts",
        "src/data/changelogs.ts",
      ],
      deleted: [
        "supabase/functions/admin-btcpay/index.ts",
      ],
    },
  },
  {
    version: "2.80.0",
    date: "2026-05-29",
    title: "Outil admin Base de données — sécurité & rotation de clé",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ ✨ NOUVELLES FONCTIONNALITÉS ━━━━━━━━━━",
      "✨ Nouvel outil **Rotation de la clé de chiffrement** dans l'admin Base de données : rechiffre toutes les données sensibles (wallets BTC/ETH/LTC, adresses de livraison, messages du tchat) avec une nouvelle clé AES-256-GCM sans perte de données",
      "✨ Flux sécurisé en 3 étapes : export de sauvegarde → rotation avec ancienne + nouvelle clé → mise à jour du secret `AES_ENCRYPTION_KEY`",
      "✨ Rapport détaillé par table après rotation (champs rechiffrés, échecs, erreurs)",
      "✨ Confirmation de la nouvelle clé (double saisie) et vérification que l'ancienne clé correspond au secret actuel",

      "━━━━━━━━━━ 🔒 SÉCURITÉ ━━━━━━━━━━",
      "🔒 Export base de données 100% en mémoire : aucun fichier n'est uploadé sur Storage, transmission TLS directe vers le navigateur, blob révoqué automatiquement après téléchargement",
      "🔒 Edge function `admin-rotate-encryption` protégée par session admin (token SHA-256 + grade `Admin`)",
      "🔒 Suppression des fonctions de backup Storage (fichiers media) — seules les données de la base sont sauvegardables désormais",

      "━━━━━━━━━━ 🔧 CORRECTIONS ━━━━━━━━━━",
      "🔧 Correction du téléchargement du fichier d'export : le lien est maintenant attaché au DOM avant le clic (fichier disponible côté navigateur)",
      "🔧 Nettoyage post-téléchargement : `URL.revokeObjectURL` appelé après 1s pour libérer la mémoire",
    ],
    files: {
      created: [
        "supabase/functions/admin-rotate-encryption/index.ts",
      ],
      modified: [
        "src/components/AdminDatabase.tsx",
        "supabase/functions/admin-database/index.ts",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.79.3",
    date: "2026-05-25",
    title: "Partage du panier vers Telegram amélioré",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ ✨ AMÉLIORATIONS ━━━━━━━━━━",
      "✨ Nouvelle mise en page du message panier copié vers Telegram, plus claire et lisible pour le destinataire",
      "✨ Pré-remplissage automatique du message dans la conversation Telegram sélectionnée",
      "✨ Copie automatique du message dans le presse-papier en secours si Telegram ne peut pas être ouvert directement",

      "━━━━━━━━━━ 🔧 CORRECTIONS ━━━━━━━━━━",
      "🔧 Correction du déchiffrement des noms et descriptions de produits dans le message copié (plus de texte illisible)",
      "🔧 Le message n'est plus collé en double dans la zone de saisie Telegram après envoi",
      "🔧 Ouverture de Telegram plus fiable entre application native et version web, sans double pré-remplissage",
    ],
    files: {
      modified: [
        "src/pages/CartPage.tsx",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.79.2",
    date: "2026-05-25",
    title: "Optimisation du tchat & correction des réactions",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ ⚡ PERFORMANCE DU TCHAT ━━━━━━━━━━",
      "⚡ Affichage quasi instantané des messages dès la 2ᵉ visite grâce à un cache persistant local",
      "⚡ Premier chargement allégé : seulement les 40 derniers messages pour un démarrage ultra-rapide",
      "⚡ Synchronisation incrémentale : à chaque rafraîchissement, seuls les nouveaux messages depuis la dernière lecture sont récupérés",
      "⚡ Rafraîchissement intelligent des réactions : les compteurs d'emoji se mettent à jour automatiquement sur les messages récents sans recharger toute la conversation",
      "⚡ Polling optimisé : les messages rechargés par lot sont réduits pour alléger la charge réseau",

      "━━━━━━━━━━ 🔧 CORRECTIONS ━━━━━━━━━━",
      "🔧 Suppression de l'erreur 'Erreur d'ajout' lors d'un double-clic rapide sur une réaction emoji",
      "🔧 Les réactions envoyées trop rapidement sont désormais ignorées silencieusement au lieu d'afficher une erreur",
    ],
    files: {
      modified: [
        "src/pages/GroupChatPage.tsx",
        "supabase/functions/group-chat/index.ts",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.79.1",
    date: "2026-05-25",
    title: "Refonte de la page Nos Fonctionnalités",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ ✨ NOUVEAUTÉS ━━━━━━━━━━",
      "✨ Page Nos Fonctionnalités entièrement remise à jour avec toutes les capacités actuelles de la plateforme",
      "✨ Ajout de 9 sections thématiques claires : Catalogue, Paiements, Tchat, Compte, Support, Telegram, Plugins, Admin Boutique, Admin Site",
      "✨ Plus de 60 fonctionnalités détaillées et orientées utilisateur",
      "✨ Badges visuels (Nouveau, Live, Pro) pour mettre en avant les fonctionnalités phares",

      "━━━━━━━━━━ 🎨 AMÉLIORATIONS ━━━━━━━━━━",
      "🎨 Sous-titres descriptifs sur chaque section pour mieux comprendre ce que la plateforme propose",
      "🎨 Compteurs en haut de page indiquant le nombre de sections et de fonctionnalités",
      "🎨 Descriptions plus vivantes et concrètes, sans jargon technique",
      "🎨 Mise en avant des nouveautés récentes : réactions emoji, tchat temps réel, mentions, stickers, GIFs Tenor",
      "🎨 Détail complet des outils admin : dashboard draggable, console Telegram, export/import DB, changelogs publics",
    ],
    files: {
      modified: [
        "src/pages/FeaturesPage.tsx",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.79.0",
    date: "2026-05-25",
    title: "Système de réactions par emoji dans le tchat groupe",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 😄 RÉACTIONS PAR ÉMOJI ━━━━━━━━━━",
      "😄 Possibilité de réagir aux messages du tchat groupe avec des emojis, comme sur Telegram",
      "😄 Plusieurs réactions par message : chaque membre peut ajouter plusieurs emojis différents sur un même message",
      "😄 Le nombre de réactions est affiché sous chaque message concerné, à côté de l'emoji",
      "😄 Accès aux réactions via le menu d'interaction de chaque message (icône 😊)",
      "😄 Sous-menu dédié listant l'ensemble des réactions et des membres ayant réagi",

      "━━━━━━━━━━ ⚡ TEMPS RÉEL ET FLUIDITÉ ━━━━━━━━━━",
      "⚡ Les réactions apparaissent et disparaissent en temps réel sans avoir à rafraîchir la page",
      "⚡ Synchronisation ultra-rapide du tchat toutes les secondes pour une expérience instantanée",
      "⚡ Toggle d'une réaction immédiat : ajout ou retrait d'un emoji sans délai ni clignotement",
      "⚡ Gestion des conflits entre l'état local et la synchronisation serveur pour éviter les retours en arrière",

      "━━━━━━━━━━ 🔧 CORRECTIONS ━━━━━━━━━━",
      "🔧 Résolution de l'erreur 'Action inconnue' sur certaines commandes du tchat",
      "🔧 Les réactions envoyées par d'autres membres s'affichent désormais automatiquement",
    ],
    files: {
      created: [
        "supabase/migrations/20260525131125_d189563a-6184-4e60-9f74-82ab022b042f.sql",
      ],
      modified: [
        "src/pages/GroupChatPage.tsx",
        "supabase/functions/group-chat/index.ts",
        "src/integrations/supabase/types.ts",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.78.0",
    date: "2026-05-25",
    title: "Réorganisation du Panel Admin & ordre personnalisable",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 🗂️ RÉORGANISATION DU PANEL ADMIN ━━━━━━━━━━",
      "💳 L'accès aux portefeuilles BTC / ETH / LTC est désormais regroupé dans la page Boutique → Mode de paiement, juste sous le bouton d'activation du mode concerné",
      "📦 Les raccourcis Menu et Stock sont regroupés dans une nouvelle page Produits accessible depuis Gestion Boutique",
      "🎫 Les pages Commandes et Tickets sont fusionnées dans un nouvel espace Service Client",
      "⭐ Le raccourci Avis est déplacé depuis Gestion Boutique vers la page Gestion Produits",
      "⚙️ Nouveau raccourci Paramètres dans Gestion Boutique qui regroupe Shipping, Coupons / Promos et Modes de paiement",
      "↩️ Le retour depuis Gestion Produits ramène désormais vers Gestion Boutique au lieu du Dashboard",

      "━━━━━━━━━━ 🔀 ORDRE PERSONNALISABLE DES ONGLETS ━━━━━━━━━━",
      "🔀 Possibilité de réorganiser librement l'ordre des raccourcis sur toutes les pages du Panel Admin (Dashboard, Boutique, Produits, Paramètres, Outils, Telegram, Site, Service Client)",
      "🖱️ Une poignée dédiée à gauche de chaque tuile permet de la déplacer sans bloquer le défilement de la page",
      "💾 L'ordre choisi est sauvegardé côté serveur et reste identique sur tous les appareils et après duplication du projet",
    ],
    files: {
      created: [
        "src/components/AdminProducts.tsx",
        "src/components/AdminCustomerService.tsx",
        "supabase/functions/admin-widget-order/index.ts",
      ],
      modified: [
        "src/components/AdminPanel.tsx",
        "src/components/AdminShop.tsx",
        "src/components/AdminTools.tsx",
        "src/components/AdminPaymentMethods.tsx",
        "src/components/AdminBottomNav.tsx",
        "src/components/DraggableWidgetGrid.tsx",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.77.1",
    date: "2026-05-25",
    title: "UX Profil & filtres d'accueil",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 🏠 FILTRES DE LA PAGE D'ACCUEIL ━━━━━━━━━━",
      "🔖 Les choix de menu et de sous-catégorie sont désormais mémorisés automatiquement, même après avoir consulté un produit et être revenu en arrière",
      "🔖 Fonctionne pour tous les visiteurs, connectés ou non, via une sauvegarde locale transparente",
      "🏠 Sélectionner un menu dans le filtre affiche directement la liste complète des produits au lieu d'une page de sélection intermédiaire",

      "━━━━━━━━━━ 👤 PAGE MON PROFIL ━━━━━━━━━━",
      "🛡️ Le bouton d'accès au Panel Admin est désormais une icône ronde discrète placée à droite du nom d'utilisateur (visible uniquement par les admins)",
      "⚙️ Le bouton Paramètres devient une icône ronde à côté du bouton Admin, accessible à tous les utilisateurs connectés",
      "🚪 Le bouton Déconnexion est remonté à côté du titre 'Mon Profil' en haut de page, sous forme de lien texte rouge avec icône",
    ],
    files: {
      modified: [
        "src/pages/Index.tsx",
        "src/components/ProfileSection.tsx",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.77.0",
    date: "2026-05-25",
    title: "Paramètres du tchat depuis les stats & bannissement global",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ ⚙️ PARAMÈTRES DU TCHAT (ADMIN) ━━━━━━━━━━",
      "⚙️ Nouvelle icône Paramètres à droite du titre dans la page des statistiques du tchat (visible uniquement par les admins)",
      "⚙️ Popup de configuration rapide accessible sans quitter la page stats",
      "🔓 Toggle d'ouverture/fermeture du tchat directement depuis la popup (remplace l'ancien bouton)",
      "⏰ Programmation d'une heure de réouverture automatique : si activée, le tchat se rouvre tout seul à l'heure prévue ; sinon il reste fermé jusqu'à réouverture manuelle",
      "🗑️ Suppression de messages depuis la popup : choix entre 'tout supprimer' ou 'plus de X jours' (1, 3, 7, 14, 30 jours)",

      "━━━━━━━━━━ 🚫 BANNISSEMENT GLOBAL ━━━━━━━━━━",
      "🚫 Bannir un membre du tchat le bannit désormais aussi du site et du bot Telegram en une seule action",
      "🔐 Les sessions actives du membre banni sont immédiatement invalidées (déconnexion forcée)",
      "🛡️ La connexion au site est bloquée pour un compte banni, avec affichage de la raison et de la durée du bannissement",
      "🗑️ Tous les messages du membre banni sont supprimés de manière irréversible du tchat (côté app et Telegram)",
      "♻️ Le débannissement réactive automatiquement l'accès au site et au bot Telegram",
      "⏳ Les bans temporaires expirent automatiquement à la prochaine tentative de connexion",
    ],
    files: {
      modified: [
        "src/pages/ChatMembersPage.tsx",
        "supabase/functions/group-chat/index.ts",
        "supabase/functions/auth-login/index.ts",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.76.0",
    date: "2026-05-25",
    title: "Suppression complète du Casino",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 🗑️ SUPPRESSION DU CASINO ━━━━━━━━━━",
      "🗑️ Retrait total de la fonctionnalité Casino de l'application (côté utilisateur, panel admin et bot Telegram)",
      "🗑️ Suppression du bouton 'Casino 🎰' dans la section Profil utilisateur",
      "🗑️ Suppression de la page Casino accessible via /casino (route retirée)",
      "🗑️ Suppression de la machine à sous (slot machine) et de toutes ses animations",

      "━━━━━━━━━━ 🛠️ NETTOYAGE PANEL ADMIN ━━━━━━━━━━",
      "🛠️ Suppression du widget 'Casino' dans le Dashboard Admin",
      "🛠️ Suppression de l'onglet Casino dans la barre de navigation admin",
      "🛠️ Suppression de l'écran d'administration du Casino (gains, taux, statistiques, packs de jetons, conversions)",

      "━━━━━━━━━━ 🤖 NETTOYAGE BOT TELEGRAM ━━━━━━━━━━",
      "🤖 Suppression du slug d'URL `{casino}` dans le système de messages du bot Telegram",
      "🤖 Mise à jour de la documentation des slugs disponibles dans l'éditeur de message de bienvenue",

      "━━━━━━━━━━ 🗄️ NETTOYAGE BASE DE DONNÉES ━━━━━━━━━━",
      "🗄️ Suppression de toutes les tables liées au Casino (configuration, cagnotte, parties, achats, conversions, état des joueurs)",
      "🗄️ Suppression des données associées (historique des spins, jetons, gains, conversions EUR)",
      "🗄️ Suppression des fonctions backend dédiées au Casino (jeu et administration)",

      "━━━━━━━━━━ 📋 RÉSUMÉ POUR UPDATE DE REMIX ━━━━━━━━━━",
      "📋 Migration idempotente (`DROP TABLE IF EXISTS ... CASCADE`) — s'applique proprement sur tout remix, qu'il ait utilisé le casino ou non",
      "📋 Fichiers supprimés : page Casino, slot machine, écran admin Casino",
      "📋 Fichiers modifiés : App, navigation admin, dashboard admin, panel admin, section Profil, éditeur Telegram",
      "📋 Edge functions supprimées : `casino-game`, `admin-casino`",
      "📋 Edge function `telegram-webhook` redéployée (slug `{casino}` retiré)",
      "📋 Migration DB requise : suppression des tables `casino_config`, `casino_pool`, `casino_state`, `casino_spins`, `casino_purchases`, `casino_conversions`",
    ],
    files: {
      modified: [
        "src/App.tsx",
        "src/components/AdminBottomNav.tsx",
        "src/components/AdminDashboard.tsx",
        "src/components/AdminPanel.tsx",
        "src/components/ProfileSection.tsx",
        "src/components/AdminTelegramWelcome.tsx",
        "supabase/functions/telegram-webhook/index.ts",
        "src/data/changelogs.ts",
      ],
      deleted: [
        "src/pages/CasinoPage.tsx",
        "src/components/CasinoSlotMachine.tsx",
        "src/components/AdminCasino.tsx",
        "supabase/functions/casino-game/index.ts",
        "supabase/functions/admin-casino/index.ts",
      ],
    },
  },
  {
    version: "2.75.2",
    date: "2026-05-25",
    title: "Tchat — onglet Audio, onglet Liens & recherche/filtre Membres dans les stats",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 🎙️ ONGLET AUDIO DANS LES STATISTIQUES ━━━━━━━━━━",
      "🎙️ [ChatMembersPage.tsx] Nouvel onglet 'Audio' dans la page de statistiques du tchat (4e onglet : Membres / Médias / Audio / Liens)",
      "🎙️ Liste tous les messages vocaux (message_type = 'voice') envoyés dans le tchat, du plus récent au plus vieux",
      "🎙️ Chaque vocal affiche : avatar/icône micro, pseudo nettoyé (@ et tg\d+ → 'Utilisateur Telegram'), date relative, et lecteur audio natif",
      "🎙️ [group-chat/index.ts] Nouvelle action `get_audio` : requête sur `group_messages` filtrée par `message_type = 'voice'`, limitée à 500 résultats, avec déchiffrement AES-GCM du contenu et du pseudo",
      "🎙️ Rate-limiting : 30 requêtes par minute sur l'action `chat_audio`",
      "🎙️ Chargement à la demande (lazy) : les vocaux ne sont récupérés que lorsque l'utilisateur clique sur l'onglet",

      "━━━━━━━━━━ 🔗 ONGLET LIENS DANS LES STATISTIQUES ━━━━━━━━━━",
      "🔗 [ChatMembersPage.tsx] Nouvel onglet 'Liens' dans la page de statistiques (style Telegram avec preview de métadonnées)",
      "🔗 Liste tous les liens extraits des messages texte du tchat, du plus récent au plus vieux",
      "🔗 Extraction des URLs via regex `/(https?:\\/\\/[^\\s<>\"']+)/gi` sur les messages `message_type = 'text'`",
      "🔗 [group-chat/index.ts] Nouvelle action `get_links` : lecture de 800 messages texte maximum, extraction des liens, déduplication par couple `(message_id, url)`",
      "🔗 Fetch des métadonnées OpenGraph pour chaque lien : `og:title`, `twitter:title`, `og:description`, `og:image` — avec fallback sur `<title>`",
      "🔗 Limite de 40 liens enrichis pour contrôler la latence (timeout 4s par requête fetch)",
      "🔗 Nettoyage des entités HTML (`&amp;`, `&quot;`, `&#39;`, `&#\d+;`)",
      "🔗 Preview affichée : favicon Google S2, image OG (16:8), titre, description, domaine, auteur et date relative",
      "🔗 Clic sur un lien → ouverture dans un nouvel onglet (`target='_blank'`, `rel='noopener noreferrer'`)",
      "🔗 Rate-limiting : 30 requêtes par minute sur l'action `chat_links`",

      "━━━━━━━━━━ 🔍 RECHERCHE ET TRI DES MEMBRES ━━━━━━━━━━",
      "🔍 [ChatMembersPage.tsx] Nouvelle barre de recherche dans l'onglet Membres (input avec icône Search et bouton d'effacement X)",
      "🔍 Recherche case-insensitive sur le pseudo nettoyé (suppression du @ et remplacement tg\d+ par 'Utilisateur Telegram')",
      "🔍 Bouton filtre `SlidersHorizontal` qui ouvre une popup de tri avec 3 options :",
      "🔍   1. Messages reçus plus récent (par défaut) — tri par `last_seen_at` décroissant",
      "🔍   2. Plus de messages envoyés — tri par `message_count` décroissant",
      "🔍   3. Par ordre alphabétique — tri par nom nettoyé avec `localeCompare('fr', { sensitivity: 'base' })`",
      "🔍 Le tri et la recherche sont combinés via `useMemo` pour des performances optimales",
      "🔍 Message 'Aucun membre trouvé' si la recherche ne retourne rien",

      "━━━━━━━━━━ 📋 RÉSUMÉ POUR UPDATE DE REMIX ━━━━━━━━━━",
      "📋 Fichiers à copier : `src/pages/ChatMembersPage.tsx`, `supabase/functions/group-chat/index.ts`",
      "📋 Aucune migration DB requise",
      "📋 Edge function `group-chat` à redéployer (nouvelles actions `get_audio` et `get_links`)",
      "📋 Aucune action post-sync manuelle requise",
    ],
    files: {
      modified: [
        "src/pages/ChatMembersPage.tsx",
        "supabase/functions/group-chat/index.ts",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.75.1",
    date: "2026-05-25",
    title: "Tchat — fluidité du scroll, chargement progressif, bulle scroll-down & fix lightbox",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 🛡️ AUTHENTIFICATION PAGE STATS ━━━━━━━━━━",
      "🛡️ [ChatMembersPage.tsx] Ajout d'un guard d'authentification : si l'utilisateur n'est pas connecté (web) et n'ouvre pas depuis Telegram WebApp, redirection automatique vers /chat",
      "🛡️ Les requêtes get_members et get_media sont bloquées tant que l'utilisateur n'est pas authentifié, évitant les erreurs 401 Unauthorized",
      "🛡️ Affichage d'un loader pendant la vérification des deux méthodes d'authentification (web + Telegram)",

      "━━━━━━━━━━ 🔄 FLUIDITÉ DU SCROLL ━━━━━━━━━━",
      "🔄 [GroupChatPage.tsx] `content-visibility: auto` sur les groupes de date et chaque message pour sauter le rendu des messages hors-écran (gain énorme sur les longues conversations)",
      "🔄 `contain: layout paint style` sur chaque message pour isoler le rendu des bulles et éviter les re-rendus coûteux",
      "🔄 GPU-compositing sur le viewport (`transform: translateZ(1px)`, `overflow-anchor: none`, `-webkit-overflow-scrolling: touch`) pour un scroll fluide sans saccades",
      "🔄 Remplacement ultérieur de `content-visibility` par `contain: layout paint` + `transform: translate3d(1px,1px,0)` pour éviter les sauts de scroll",
      "🔄 Suppression du `backdrop-blur` sur les bulles pour réduire la charge GPU pendant le scroll",
      "🔄 Ajout de `decoding='async'` sur les images et GIFs pour libérer le thread principal pendant le scroll",

      "━━━━━━━━━━ 🔒 VERROU DE SCROLL MANUEL ━━━━━━━━━━",
      "🔒 [GroupChatPage.tsx] Nouveau `manualScrollLockRef` qui reste actif tant que l'utilisateur scrolle manuellement vers le haut",
      "🔒 Annulation automatique de tous les auto-scrolls, timers d'ancrage et `onLoad` de médias pendant le verrou",
      "🔒 Tampon `pendingFreshMessagesRef` : les nouveaux messages reçus pendant la lecture de l'historique sont différés et affichés uniquement quand l'utilisateur revient en bas",
      "🔒 Handlers `onWheel` et `onTouchMove` sur le viewport qui activent le verrou dès que l'utilisateur remonte",
      "🔒 Paramètre `force` sur `scrollToBottom` : si `false`, le verrou bloque l'ancrage ; si `true`, il force le bas (envoi de message, clic scroll-down)",

      "━━━━━━━━━━ 🧠 MÉMOÏSATION & POLLING INTELLIGENT ━━━━━━━━━━",
      "🧠 [GroupChatPage.tsx] `renderedMessages` et `groupedMessages` sont maintenant mémoïsés via `useMemo` pour réduire les recalculs DOM pendant le scroll",
      "🧠 Suspension du polling `fetchLatestMessages` automatiquement quand l'utilisateur remonte dans l'historique, évitant les interruptions de progression",
      "🧠 Reprise du polling uniquement quand l'utilisateur revient en bas du tchat",

      "━━━━━━━━━━ ⏳ CHARGEMENT PROGRESSIF DES ANCIENS MESSAGES (style Telegram) ━━━━━━━━━━",
      "⏳ [GroupChatPage.tsx] Au démarrage, seuls les 34 derniers messages sont rendus (INITIAL_VISIBLE_MESSAGES = 34)",
      "⏳ Les messages précédents apparaissent progressivement par lots de 16 (INITIAL_STAGE_BATCH = 16) toutes les 80 ms",
      "⏳ Spinner 'Chargement des anciens messages...' sticky en haut du tchat pendant l'hydratation initiale",
      "⏳ `hydrateTimersRef` pour nettoyer proprement tous les timers de révélation au démontage ou au changement de page",
      "⏳ Le chargement incrémental d'historique (scroll vers le haut) est bloqué pendant l'hydratation initiale pour éviter les conflits",

      "━━━━━━━━━━ ⬇️ BULLE 'REVENIR AU DERNIER MESSAGE' ━━━━━━━━━━",
      "⬇️ [GroupChatPage.tsx] Nouvelle bulle flottante `fixed right-3 z-[9998]` avec icône `ChevronDown` affichée quand l'utilisateur s'éloigne de plus de 320 px du bas",
      "⬇️ Badge de notification indiquant le nombre de messages reçus pendant la lecture de l'historique (pendingFreshMessages)",
      "⬇️ Clic sur la bulle → `scrollToBottom(true, 300, true)` pour forcer le retour en bas et afficher les messages en attente",
      "⬇️ Priorité aux mentions : la bulle de mentions/réponses reste toujours prioritaire sur la bulle scroll-down si les deux sont actives",

      "━━━━━━━━━━ 🖼️ FIX LIGHTBOX IMAGE UNIQUE ━━━━━━━━━━",
      "🖼️ [GroupChatPage.tsx] Correction du bug où cliquer sur une image seule (ou GIF) n'ouvrait pas la popup : mise à jour systématique de `lightboxGroup`, `lightboxIndex` et `lightboxUrl`",
      "🖼️ Suppression du `preventDefault` du long-press du message parent qui bloquait le clic/tap sur l'image",
      "🖼️ Encapsulation de l'image unique dans un `<button type='button'>` avec `stopPropagation` sur `onTouchStart` et `onMouseDown` pour isoler le clic",
      "🖼️ Affichage via `createPortal` sur `document.body` pour que la popup s'ouvre au-dessus de tout élément, sans interférence du DOM parent",
      "🖼️ Loader sur l'image unique si le message est encore en cours d'upload (`msg.uploading`)",

      "━━━━━━━━━━ 📋 RÉSUMÉ POUR UPDATE DE REMIX ━━━━━━━━━━",
      "📋 Fichiers à copier : `src/pages/GroupChatPage.tsx`, `src/pages/ChatMembersPage.tsx`",
      "📋 Aucune migration DB requise",
      "📋 Aucune edge function à redéployer",
      "📋 Aucune action post-sync manuelle requise",
    ],
    files: {
      modified: [
        "src/pages/GroupChatPage.tsx",
        "src/pages/ChatMembersPage.tsx",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.75.0",
    date: "2026-05-25",
    title: "Tchat — navigation mentions, carrousel médias stats, limite input & fix UI",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 💬 NAVIGATION MENTIONS & RÉPONSES (style Telegram) ━━━━━━━━━━",
      "💬 [GroupChatPage.tsx] Nouvelle bulle flottante en haut à droite du tchat affichant le nombre de mentions/réponses non lues",
      "💬 Clic sur la bulle → scroll automatique au premier message concerné, puis au suivant dans l'ordre chronologique",
      "💬 Le message ciblé reçoit un surlignage temporaire (ring + bg accent) visible pendant 1.8 s puis disparaît",
      "💬 Le surlignage est responsive et ne déborde plus de l'écran sur mobile",
      "💬 Le message est marqué comme 'vu' : la mention est retirée de la bulle et de la DB",

      "━━━━━━━━━━ 🖼️ CARROUSEL MÉDIAS DANS L'ONGLET STATS ━━━━━━━━━━",
      "🖼️ [ChatMembersPage.tsx] L'onglet Médias de la page de statistiques utilise désormais le carrousel ImageLightbox complet",
      "🖼️ Navigation swipe + flèches + compteur entre TOUS les médias du tchat (pas seulement ceux d'un message)",
      "🖼️ [ImageLightbox.tsx] Support vidéo intégré : lecture auto et contrôles natifs pour les fichiers MP4/WebM/MOV",

      "━━━━━━━━━━ 📍 'VOIR DANS LE TCHAT' DEPUIS L'ONGLET MÉDIAS ━━━━━━━━━━",
      "📍 [ChatMembersPage.tsx] Long-press (500 ms) sur un média de la grille ouvre un menu contextuel",
      "📍 Option 'Voir dans le tchat' redirige vers le fil de discussion et scroll jusqu'au message d'origine",
      "📍 Si le message est hors du batch actif, chargement automatique de l'historique jusqu'à le retrouver (max 20 tentatives)",
      "📍 Surlignage temporaire identique à celui des mentions sur le message cible",

      "━━━━━━━━━━ 👥 NOMBRE D'UTILISATEURS EN SLOGAN ━━━━━━━━━━",
      "👥 [GroupChatPage.tsx] Remplacement du slogan statique 'Chiffrement AES' par le nombre réel d'utilisateurs uniques du tchat",
      "👥 Le compteur se met à jour automatiquement via une requête PostgREST sur group_chat_participants",

      "━━━━━━━━━━ ✏️ LIMITE DE L'INPUT À 5 LIGNES ━━━━━━━━━━",
      "✏️ [GroupChatPage.tsx] La zone de saisie de message est limitée à 5 lignes visibles maximum",
      "✏️ Au-delà, l'utilisateur scrolle à l'intérieur du textarea pour naviguer dans son long message",
      "✏️ Après envoi, l'input retrouve automatiquement sa hauteur initiale (1 ligne)",

      "━━━━━━━━━━ 🔧 FIXES UI ━━━━━━━━━━",
      "🔧 Surlignage temporaire de message (ring accent) ajusté pour être pleinement visible et responsive sans déborder",
      "🔧 Ajout de padding en haut de l'input de saisie pour éviter que le surlignage de focus soit caché par les éléments au-dessus",

      "━━━━━━━━━━ 📋 RÉSUMÉ POUR UPDATE DE REMIX ━━━━━━━━━━",
      "📋 Fichiers à copier : `src/pages/GroupChatPage.tsx`, `src/pages/ChatMembersPage.tsx`, `src/components/ImageLightbox.tsx`",
      "📋 Aucune migration DB requise",
      "📋 Aucune edge function à redéployer",
      "📋 Aucune action post-sync manuelle requise",
    ],
    files: {
      modified: [
        "src/pages/GroupChatPage.tsx",
        "src/pages/ChatMembersPage.tsx",
        "src/components/ImageLightbox.tsx",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.74.6",
    date: "2026-05-24",
    title: "Admin — compression client des images produits & optimisation upload médias",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 🗜️ COMPRESSION CLIENT — Upload images produits (Admin) ━━━━━━━━━━",
      "🗜️ [src/lib/imageCompression.ts] Extension du module avec options personnalisées : maxDim, quality, minSizeBytes",
      "🗜️ [src/components/AdminProductsSection.tsx] Compression WebP + redimensionnement à 2048 px max (qualité 0.85) avant envoi au storage",
      "🗜️ Images < 200 Ko conservées telles quelles (pas de re-encodage inutile)",
      "🗜️ Si le résultat compressé est plus lourd que l'original, l'original est conservé",
      "🗜️ Réduction typique : photo iPhone 12 Mo → 600 Ko–1.5 Mo (gain de 8-20×)",
      "🗜️ Limite d'upload existante de 10 Mo inchangée — la compression fait passer les photos largement en dessous",

      "━━━━━━━━━━ 💰 RÉDUCTION COÛTS CLOUD — Pas de limite admin ajoutée ━━━━━━━━━━",
      "💰 Les vidéos ne sont PAS restreintes pour les admin — aucune limite d'upload supplémentaire",
      "💰 Seule la compression image réduit la facture Cloud (storage + bandwidth)",
      "💰 Les admins peuvent continuer d'uploader des vidéos sans restriction de format/durée/résolution",

      "━━━━━━━━━━ 📋 RÉSUMÉ POUR UPDATE DE REMIX ━━━━━━━━━━",
      "📋 Fichiers à copier : `src/lib/imageCompression.ts`, `src/components/AdminProductsSection.tsx`",
      "📋 Aucune migration DB requise",
      "📋 Aucune edge function à redéployer",
      "📋 Aucune action post-sync manuelle requise",
    ],
    files: {
      modified: [
        "src/lib/imageCompression.ts",
        "src/components/AdminProductsSection.tsx",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.74.5",
    date: "2026-05-24",
    title: "Tchat : viewer médias, upload multiple, compression client, upload direct & purge auto",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 📊 PAGE STATISTIQUE DU GROUPE — Onglets Membres & Médias ━━━━━━━━━━",
      "📊 [ChatMembersPage.tsx] Renommage de la page et ajout d'une navigation par onglets (Membres / Médias)",
      "📊 Onglet Membres : liste des participants du tchat triés par dernière activité, avec avatar, pseudo, badge source (app/telegram) et nombre de messages",
      "📊 Onglet Médias : grille de 4 médias par ligne (photos + vidéos du tchat) avec infinite scroll lazy loading",
      "📊 Popup viewer adaptatif au clic sur un média de la grille — lecture vidéo ou zoom image, fermeture par overlay ou bouton X pour revenir à la liste",
      "📊 Guard admin (Shield) conservé — accès réservé aux admins, redirection des visiteurs",

      "━━━━━━━━━━ 🖼️ MÉDIAS CLIQUABLES DANS LE TCHAT ━━━━━━━━━━",
      "🖼️ [GroupChatPage.tsx] Les images et vidéos envoyées dans les bulles de message sont désormais cliquables",
      "🖼️ Clic sur un média → ouverture d'un popup viewer plein écran avec lecture vidéo ou zoom image",
      "🖼️ Fermeture du popup par clic sur l'overlay sombre ou la croix en haut à droite — retour immédiat au fil du tchat",

      "━━━━━━━━━━ 📤 UPLOAD MULTIPLE (jusqu'à 9 médias) ━━━━━━━━━━",
      "📤 [GroupChatPage.tsx] Sélection multiple jusqu'à 9 fichiers image/vidéo simultanément depuis le picker mobile",
      "📤 Les médias sélectionnés s'affichent en grille dans la zone de composition avant envoi",
      "📤 Affichage en grille également dans le message final envoyé (jusqu'à 9 miniatures organisées en grid responsive)",

      "━━━━━━━━━━ ⏳ GRID PREVIEW AVEC SPINNER DE PROGRESSION ━━━━━━━━━━",
      "⏳ Lors de l'envoi de plusieurs médias, chaque fichier affiche sa propre preview avec un spinner de progression animé",
      "⏳ Le spinner indique l'avancement de l'upload fichier par fichier dans la grille de prévisualisation",
      "⏳ Une fois l'upload terminé, le spinner disparaît et la miniature devient cliquable",

      "━━━━━━━━━━ 📏 LIMITE D'UPLOAD AUGMENTÉE À 25 Mo ━━━━━━━━━━",
      "📏 [group-chat/index.ts] Limite MAX_IMAGE_SIZE passée de 5 Mo à 25 Mo (25 * 1024 * 1024)",
      "📏 Couvre les photos haute résolution des iPhone Pro Max (48MP, 3-15 Mo en JPEG HEIF)",
      "📏 Message d'erreur mis à jour : 'max 25 Mo' au lieu de 'max 5 Mo'",

      "━━━━━━━━━━ 🗜️ COMPRESSION CLIENT D'IMAGES — WebP + Resize ━━━━━━━━━━",
      "🗜️ [src/lib/imageCompression.ts] Nouveau module de compression 100 % côté client avant envoi",
      "🗜️ Redimensionnement : longueur du plus grand côté limitée à 1600 px (downscale si besoin, pas d'upscale)",
      "🗜️ Conversion WebP avec qualité 0.82 (fallback JPEG si WebP indisponible)",
      "🗜️ Images < 200 Ko et GIF conservés tels quels (pas de re-encodage inutile)",
      "🗜️ Si le résultat compressé est plus lourd que l'original, l'original est conservé",
      "🗜️ createImageBitmap gère l'orientation EXIF (rotation auto des photos iPhone)",
      "🗜️ Compression séquentielle (file par file) pour éviter la saturation mémoire sur mobile",
      "🗜️ Réduction typique : photo iPhone 12 Mo → 400-800 Ko (gain de 10-20× sur storage + bandwidth)",

      "━━━━━━━━━━ 🚀 UPLOAD DIRECT — Bypass Edge Function (Signed URLs) ━━━━━━━━━━",
      "🚀 [group-chat/index.ts] Nouvelle action `prepare_image_uploads` : génère des Signed Upload URLs pour le bucket `chat-images`",
      "🚀 [group-chat/index.ts] Nouvelle action `commit_image_uploads` : chiffre les URLs finales (AES-GCM) et insère les messages en DB",
      "🚀 [GroupChatPage.tsx] Le client upload directement via `supabase.storage.uploadToSignedUrl` — les octets ne transitent plus par l'Edge Function",
      "🚀 Réduction des coûts Edge : suppression du double transit (client → edge → storage), seule la préparation et le commit passent par l'edge",
      "🚀 Résilience : si l'upload échoue, le commit n'est pas appelé — pas de message fantôme en DB",

      "━━━━━━━━━━ 🧹 PURGE AUTOMATIQUE DES MÉDIAS ANCIENS ━━━━━━━━━━",
      "🧹 [supabase/functions/purge-old-chat-media/index.ts] Nouvelle edge function qui supprime les médias de tchat de +90 jours",
      "🧹 Déchiffrement AES-GCM des URLs `encrypted_content` pour extraire les chemins Storage à supprimer",
      "🧹 Suppression des fichiers physiques dans le bucket `chat-images` puis nettoyage des lignes `group_messages`",
      "🧹 Traitement par batch de 200 lignes pour éviter les timeouts",
      "🧹 Cron job `pg_cron` programmé quotidiennement à 4h00 du matin via migration SQL",
      "🧹 Réduction de la facture Cloud : stockage cumulé des images/voice nettoyé automatiquement",

      "━━━━━━━━━━ 🗄️ MIGRATION DB ━━━━━━━━━━",
      "🗄️ [Migration 20260524220829] Ajout colonne `media_group_id` (uuid) sur `group_messages` + index `idx_group_messages_media_group_id` pour grouper les uploads multiples",

      "━━━━━━━━━━ 📋 RÉSUMÉ POUR UPDATE DE REMIX ━━━━━━━━━━",
      "📋 Fichiers à copier : `src/pages/GroupChatPage.tsx`, `src/pages/ChatMembersPage.tsx`, `src/lib/imageCompression.ts`, `supabase/functions/group-chat/index.ts`",
      "📋 Edge functions à créer/déployer : `purge-old-chat-media` (nouvelle)",
      "📋 Edge function à redéployer : `group-chat`",
      "📋 Migration DB à exécuter : `20260524220829_b69e2879-1854-4657-a14b-70b2884cd4c4.sql` (media_group_id + index)",
      "📋 Optionnel : activer `pg_cron` et planifier l'appel à `purge-old-chat-media` si le remix utilise le tchat groupe",
      "📋 Aucune action post-sync manuelle requise",
    ],
    files: {
      created: [
        "src/lib/imageCompression.ts",
        "supabase/functions/purge-old-chat-media/index.ts",
      ],
      modified: [
        "src/pages/GroupChatPage.tsx",
        "src/pages/ChatMembersPage.tsx",
        "supabase/functions/group-chat/index.ts",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.72.4",
    date: "2026-05-24",
    title: "Tchat : icône app, page membres, liens visibles & fix sécurité upload admin-website",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 🔗 LIENS VISIBLES DANS BULLE ENVOYEUR ━━━━━━━━━━",
      "🔗 [GroupChatPage.tsx] Les URLs dans les messages de l'envoyeur étaient peu visibles (couleur proche du fond de bulle)",
      "🔗 Classe CSS `font-bold text-white underline break-all` appliquée aux liens pour un contraste maximal sur fond coloré",
      "🔗 Les liens restent cliquables (`target='_blank'`, `rel='noopener noreferrer nofollow ugc'`) et se distinguent clairement du texte normal",

      "━━━━━━━━━━ 🖼️ ICÔNE APP EN HAUT DU TCHAT ━━━━━━━━━━",
      "🖼️ [GroupChatPage.tsx] Remplacement de l'appel edge function `admin-website` `get_settings` par une requête PostgREST directe sur `site_settings` (table publique, requête instantanée)",
      "🖼️ Suppression du cache `localStorage` pour l'icône — récupération live à chaque ouverture du tchat",
      "🖼️ Optimisation image via Storage Render (`/storage/v1/render/image/public/...?width=96&height=96&quality=70&resize=cover`) — fichier réduit à ~5-10 Ko pour chargement quasi-instantané",
      "🖼️ L'icône affichée est toujours synchronisée avec l'upload dans Admin → Website → Icône de l'application",

      "━━━━━━━━━━ 👥 PAGE MEMBRES DU TCHAT (/chat/members) ━━━━━━━━━━",
      "👥 [ChatMembersPage.tsx] Nouvelle page accessible via le clic sur la photo de l'app en haut du tchat (comportement style Telegram)",
      "👥 Liste des membres ayant participé au tchat, triés du plus récent au plus ancien (par `last_seen_at`)",
      "👥 Affichage : avatar, pseudo (sans @), date relative de dernière activité (`à l'instant`, `il y a X min/h/j`), nombre de messages",
      "👥 Badge source (`app` ou `telegram`) indiquant d'où vient l'utilisateur",
      "👥 Guard admin (`Shield`) pour accès réservé — les visiteurs non-connectés ou non-admins sont redirigés",
      "👥 Retrait du `@` devant le pseudo — pas de page profil public, le pseudo s'affiche tel quel",

      "━━━━━━━━━━ 🛡️ FIX SÉCURITÉ UPLOAD ADMIN-WEBSITE — Bucket site-banners ━━━━━━━━━━",
      "🛡️ [admin-website/index.ts] `upload_banner` : avant, `storage.list()` sans filtre supprimait TOUS les fichiers du bucket, y compris `pwa_icon_*` et `social_icon_*`",
      "🛡️ Nouveau comportement safe : filtre `name.startsWith('banner_')` avant suppression + upload du nouveau fichier AVANT le nettoyage de l'ancien",
      "🛡️ `upload_pwa_icon` : filtre `name.startsWith('pwa_icon_')` — ne touche jamais les banners ni les icônes sociales",
      "🛡️ `remove_pwa_icon` : même filtre `pwa_icon_` sur la suppression",
      "🛡️ `remove_banner` : filtre `name.startsWith('banner_')` ajouté — suppression ciblée, impossible d'effacer l'icône app ou les icônes sociales par erreur",
      "🛡️ Ordre sécurisé : upload nouveau → update DB → puis suppression ancien. Si l'upload échoue, l'ancienne image reste intacte.",

      "━━━━━━━━━━ 🧹 MIGRATION — NETTOYAGE URL ICÔNE MORTE ━━━━━━━━━━",
      "🧹 [Migration 20260524213053] `UPDATE site_settings SET pwa_icon_url = NULL WHERE pwa_icon_url LIKE '%pwa_icon_1779495307795%'`",
      "🧹 Nettoie l'URL d'icône d'application morte (supprimée par le bug `upload_banner`) pour permettre un ré-upload propre",

      "━━━━━━━━━━ 📋 RÉSUMÉ POUR UPDATE DE REMIX ━━━━━━━━━━",
      "📋 Fichiers à copier : `src/pages/GroupChatPage.tsx`, `src/pages/ChatMembersPage.tsx`, `src/App.tsx`, `supabase/functions/admin-website/index.ts`, `supabase/functions/group-chat/index.ts`",
      "📋 Migration SQL à exécuter : `20260524213053_89e489ea-2bd8-4dce-974f-c858fa690e31.sql` (nettoyage URL icône morte)",
      "📋 Edge function à redéployer : `admin-website`, `group-chat`",
      "📋 Aucune action post-sync manuelle requise",
    ],
    files: {
      created: [
        "src/pages/ChatMembersPage.tsx",
        "supabase/migrations/20260524213053_89e489ea-2bd8-4dce-974f-c858fa690e31.sql",
      ],
      modified: [
        "src/pages/GroupChatPage.tsx",
        "src/pages/ChatMembersPage.tsx",
        "src/App.tsx",
        "supabase/functions/admin-website/index.ts",
        "supabase/functions/group-chat/index.ts",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.72.3",
    date: "2026-05-24",
    title: "Système de synchronisation cross-remix — changelog scopes & REMIX_SYNC.md",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 🏷️ CHAMPS SCOPE — Filtrage intelligent des mises à jour ━━━━━━━━━━",
      "🏷️ [src/data/changelogs.ts] Nouveau type `ChangelogScope = 'safe-remix' | 'requires-config' | 'breaking' | 'source-only'`",
      "🏷️ Champ `scope?: ChangelogScope` ajouté à `ChangelogEntry` — défaut `safe-remix` si absent",
      "🏷️ V2.71.2 déjà tagguée `safe-remix` — les 3 fixes de sécurité (Realtime, RESTRICTIVE, Storage) sont auto-applicables à tout remix",
      "🏷️ Objectif : permettre à une IA de synchronisation de trier les entrées à migrer sans devoir analyser le code",

      "━━━━━━━━━━ 📋 REMIX_SYNC.md — Guide officiel de synchronisation cross-remix ━━━━━━━━━━",
      "📋 Fichier créé à la racine du projet : `REMIX_SYNC.md`",
      "📋 Définition des fichiers PROTÉGÉS (jamais à écraser) : `src/data/products.ts`, `src/index.css` (palette), `tailwind.config.ts`, `index.html`, `public/`, `src/assets/`, `supabase/config.toml`",
      "📋 Définition des fichiers AUTO-GÉNÉRÉS (jamais à copier) : `src/integrations/supabase/client.ts`, `src/integrations/supabase/types.ts`, `.env`",
      "📋 Définition des fichiers SAFE à copier : `src/components/**`, `src/hooks/**`, `src/pages/**`, `src/lib/**`, `supabase/functions/**`, `supabase/migrations/**`",
      "📋 Sémantique `scope` documentée avec tableau récapitulatif et actions associées",
      "📋 Versionnage semver (patch/minor/major) mappé sur les scopes",
      "📋 Checklist manuelle des secrets et config par remix (TELEGRAM_BOT_TOKEN, TENOR_API_KEY, wallets BTCPay/ETH/LTC, webhooks plugins, compte admin, message bienvenue, méthodes de livraison, thème)",
      "📋 Ordre d'application d'un batch : migrations SQL → fichiers frontend → build check → version suivante",
      "📋 Prompt prêt-à-copier/coller dans le chat d'un remix cible (avec @Plugs Market v2)",

      "━━━━━━━━━━ 🎨 ADMINCHANGELOGS — Badges de portée visuels ━━━━━━━━━━",
      "🎨 [src/components/AdminChangelogs.tsx] Affichage de badges colorés pour chaque entrée selon son `scope`",
      "🎨 Badge vert (`safe-remix`) — sécurité / refacto / fix UI sans impact",
      "🎨 Badge ambre (`requires-config`) — nouvelle feature nécessitant config admin ou secret post-sync",
      "🎨 Badge rouge (`breaking`) — breaking change nécessitant confirmation explicite",
      "🎨 Badge gris (`source-only`) — spécifique au source (branding, produits), ignorer lors du remix",

      "━━━━━━━━━━ 🧠 MÉMOIRE PROJET — Règles du système changelog ━━━━━━━━━━",
      "🧠 [mem://features/changelog-system.md] Mise à jour avec les règles critiques : champ `scope` obligatoire dès qu'il s'agit d'une feature sécurité ou breaking, format date ISO (YYYY-MM-DD), liste exhaustive des fichiers créés/modifiés/supprimés, résumé remix en fin de changes",

      "━━━━━━━━━━ 📋 RÉSUMÉ POUR UPDATE DE REMIX ━━━━━━━━━━",
      "📋 Fichiers à copier : `src/data/changelogs.ts`, `src/components/AdminChangelogs.tsx`, `REMIX_SYNC.md`",
      "📋 Aucune migration DB requise",
      "📋 Aucune edge function à redéployer",
      "📋 Action post-sync manuelle : vérifier les secrets listés dans REMIX_SYNC.md § Secrets et config par remix",
    ],
    files: {
      created: [
        "REMIX_SYNC.md",
      ],
      modified: [
        "src/data/changelogs.ts",
        "src/components/AdminChangelogs.tsx",
      ],
    },
  },
  {
    version: "2.71.2",
    date: "2026-05-24",
    title: "Sécurité : renforcement RLS Realtime, policies RESTRICTIVE et bucket Storage",
    scope: "safe-remix",
    changes: [
      "━━━━━━━━━━ 🔐 REALTIME MESSAGES — Suppression de la diffusion publique ━━━━━━━━━━",
      "🔐 [Migration] `ALTER PUBLICATION supabase_realtime DROP TABLE public.group_messages` — retire la table `group_messages` du flux temps réel public",
      "🔐 Aucun client (même authentifié) ne peut plus s'abonner au canal `postgres_changes` sur `group_messages` et écouter les messages en direct",
      "🔐 [GroupChatPage.tsx] Désactivation du `useEffect` temps réel (`supabase.channel('group-chat-realtime')`) — remplacé par un commentaire indiquant que le polling 5s + refresh au focus prend le relais",
      "🔐 [useChatMentions.tsx] Désactivation du `useEffect` temps réel (`supabase.channel('chat-mentions-realtime')`) sur `group_messages` — remplacé par un commentaire indiquant que le poll 30s + refresh suffit pour le badge de mentions",
      "🔐 Impact utilisateur : AUCUN — le tchat continue de fonctionner normalement via le polling 5s (messages) et 30s (badge mentions) déjà en place",

      "━━━━━━━━━━ 🛡️ POLICIES RESTRICTIVES — Blocage PERMISSIVE → RESTRICTIVE ━━━━━━━━━━",
      "🛡️ [Migration] Table `shipping_methods` : suppression et recréation des 3 policies `deny_delete`, `deny_update`, `deny_write` en mode `RESTRICTIVE` (au lieu de `PERMISSIVE`)",
      "🛡️ Table `theme_settings` : même conversion des 3 policies `deny_delete`, `deny_update`, `deny_write` de `PERMISSIVE` → `RESTRICTIVE`",
      "🛡️ Une policy `RESTRICTIVE` avec `USING (false)` / `WITH CHECK (false)` bloque TOUJOURS l'opération, même si une autre policy `PERMISSIVE` grant existe — impossible à contourner par ajout futur de grants",
      "🛡️ Les edge functions admin utilisant `service_role` bypassent RLS et ne sont pas affectées — lecture/écriture admin inchangée",
      "🛡️ Impact utilisateur : AUCUN — les tables `shipping_methods` et `theme_settings` restent en lecture seule pour les visiteurs, admin uniquement en écriture",

      "━━━━━━━━━━ 🗂️ STORAGE BUCKET — Suppression du listing public ━━━━━━━━━━",
      "🗂️ [Migration] `DROP POLICY IF EXISTS 'Public read chat-stickers' ON storage.objects` — retire la règle SELECT publique sur le bucket `chat-stickers`",
      "🗂️ Avant : n'importe quel visiteur (anon) pouvait lister TOUS les fichiers du bucket via une requête SELECT sur `storage.objects`",
      "🗂️ Après : le listing est interdit ; les fichiers restent accessibles via leurs URLs publiques directes (le bucket reste public en lecture)",
      "🗂️ Les stickers s'affichent toujours normalement dans le tchat car les URLs directes (`/storage/v1/object/public/chat-stickers/...`) ne passent pas par RLS",
      "🗂️ Les edge functions admin (`admin-stickers`) bypassent RLS et continuent de lister/gérer les fichiers sans changement",
      "🗂️ Impact utilisateur : AUCUN — affichage des stickers, envoi et réception inchangés",

      "━━━━━━━━━━ 📋 RÉSUMÉ POUR UPDATE DE REMIX ━━━━━━━━━━",
      "📋 3 migrations SQL à exécuter (dans l'ordre) :",
      "   1. `ALTER PUBLICATION supabase_realtime DROP TABLE public.group_messages`",
      "   2. Recréation RESTRICTIVE des policies `shipping_methods` et `theme_settings`",
      "   3. `DROP POLICY 'Public read chat-stickers' ON storage.objects`",
      "📋 Fichiers frontend à copier (si remix a déjà le tchat temps réel) : `src/pages/GroupChatPage.tsx`, `src/hooks/useChatMentions.tsx`",
      "📋 Aucune edge function à redéployer",
    ],
    files: {
      created: [
        "supabase/migrations/20260524200741_eab4f872-3052-4670-89fe-61980dee3f6c.sql",
        "supabase/migrations/20260524201653_dc2fe7a9-45c9-442d-82db-fd7074482165.sql",
        "supabase/migrations/20260524202625_cb2589b9-66e3-4aa6-bd5c-5e29a7be3c7e.sql",
      ],
      modified: [
        "src/pages/GroupChatPage.tsx",
        "src/hooks/useChatMentions.tsx",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.71.0",
    date: "2026-05-24",
    title: "Tchat groupe : linkification URLs, formatage texte Markdown-like et audit sécurité XSS",
    changes: [
      "━━━━━━━━━━ 🔗 LINKIFICATION AUTOMATIQUE DES URLs ━━━━━━━━━━",
      "🔗 [GroupChatPage.tsx] Détection automatique de toute URL http(s) dans le contenu texte des messages via regex `/(https?:\\/\\/[^\\s<>\"']+)/gi`",
      "🔗 Rendu en `<a>` avec `target=\"_blank\"`, `rel=\"noopener noreferrer nofollow ugc\"` — empêche le tabnabbing et signale le contenu UGC aux moteurs de recherche",
      "🔗 Ponctuation finale (`. , ; : ! ?`) sortie du lien cliquable pour éviter les URLs cassées du type `https://x.com).`",
      "🔗 Classe CSS `underline break-all text-primary hover:opacity-80` pour un rendu lisible et responsive sur mobile",

      "━━━━━━━━━━ ✍️ FORMATAGE TEXTE (style Telegram) ━━━━━━━━━━",
      "✍️ [GroupChatPage.tsx] Support de `**gras**` → rendu `<strong>` avec `font-bold`",
      "✍️ Support de `__italique__` → rendu `<em>` avec `italic`",
      "✍️ Support de `~~barré~~` → rendu `<s>` avec `line-through`",
      "✍️ Support de `||spoiler||` → composant `<Spoiler>` avec blur + opacité réduite ; clic pour révéler le texte",
      "✍️ Support de `` `code` `` → rendu `<code>` avec `bg-muted px-1.5 py-0.5 rounded text-xs font-mono`",
      "✍️ Parsing séquentiel : les URLs restent prioritaires, le formatage s'applique ensuite sur les segments texte restants",
      "✍️ Les emojis (natifs et custom) sont toujours rendus inline dans les parties texte via la map existante",

      "━━━━━━━━━━ 🛡️ SÉCURITÉ XSS — Audit & renforcement ━━━━━━━━━━",
      "🛡️ Helper `safeHttpUrl()` ajouté : whitelist stricte des schémas — seuls `http:` et `https:` sont acceptés ; rejet immédiat de `javascript:`, `data:`, `vbscript:`, `blob:`, `file:`",
      "🛡️ Tous les attributs `href` des liens sont validés par `safeHttpUrl()` avant rendu — lien invalide rendu comme texte brut non cliquable",
      "🛡️ Tous les attributs `src` des images (avatar, image, sticker, GIF, emoji custom) sont validés par `safeHttpUrl()` — fallback « Image invalide » si URL non conforme",
      "🛡️ `referrerPolicy=\"no-referrer\"` ajouté sur toutes les balises `<img>` du tchat pour empêcher le leak de l'URL de session vers des CDNs externes",
      "🛡️ `rel` des liens enrichi de `nofollow ugc` en plus de `noopener noreferrer`",
      "🛡️ Cap anti-ReDoS / DoS : `MAX_RENDER_LEN = 8000` — tout message dépassant cette limite est tronqué avant parsing regex (formatage + URLs), évitant tout backtracking catastrophique sur input malicieux",
      "🛡️ Regex URL durcie : `[^\\s<>\"']+` au lieu de `\\S+` — refuse les caractères `<`, `>`, `\"`, `'` dans l'URL (défense en profondeur contre injection d'attributs)",
      "🛡️ Voice messages (`<audio>`) : attribut `src` également validé par `safeHttpUrl()`",
      "🛡️ Vérification de l'absence totale de `dangerouslySetInnerHTML` et `innerHTML` dans le code du tchat — le rendu reste 100 % React typé (éléments JSX purs)",
      "🛡️ Reply preview (`reply_to_content`) affiché comme texte brut sans interprétation HTML — impossible d'injecter du markup via une réponse à un message",

      "━━━━━━━━━━ 📋 RÉSUMÉ POUR UPDATE DE REMIX ━━━━━━━━━━",
      "📋 Fichier unique à copier : `src/pages/GroupChatPage.tsx`",
      "📋 Aucune migration DB requise",
      "📋 Aucune edge function à redéployer",
    ],
    files: {
      modified: [
        "src/pages/GroupChatPage.tsx",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.70.0",
    date: "2026-05-22",
    title: "Tchat groupe : stickers packs, picker emojis/GIFs, performance & fiabilité",
    changes: [
      "━━━━━━━━━━ 🖼️ STICKERS — Icônes de packs ━━━━━━━━━━",
      "🖼️ [AdminStickers.tsx] Ajout d'un champ `icon_url` pour chaque pack de stickers (upload image dédiée) — affiché dans la barre d'onglets de packs en bas du picker tchat (`ChatComposerPicker.tsx`, section sticker packs tabs)",
      "🖼️ [admin-stickers/index.ts] Actions `create_pack` / `update_pack` : ajout du paramètre `icon_url` (string nullable) persisté en DB sur `sticker_packs.icon_url`",
      "🖼️ [ChatComposerPicker.tsx] Rendu de l'icône du pack dans la bulle de sélection (fallback emoji par défaut si `icon_url` absent)",

      "━━━━━━━━━━ 😀 PICKER EMOJIS — Packs en tête + recherche ━━━━━━━━━━",
      "😀 [ChatComposerPicker.tsx] Réordonnancement de l'onglet « Emojis » : les packs d'emojis personnalisés (custom) sont rendus AVANT la liste des emojis natifs Unicode",
      "🔍 [ChatComposerPicker.tsx] Ajout d'un `<input type=\"search\">` en haut de l'onglet emojis avec state local `emojiQuery`, filtrage par `name`/`keywords` sur les packs custom + natifs (matching `toLowerCase().includes()`)",
      "⌨️ [ChatComposerPicker.tsx] Fix clavier mobile : l'input search était dans un conteneur avec `onPointerDown` / `tabIndex={-1}` qui volait le focus. Ajout de `onPointerDown={(e) => e.stopPropagation()}` sur l'input + retrait du blocage focus parent pour que le clavier virtuel s'ouvre au tap",

      "━━━━━━━━━━ 🎞️ GIFs — API Tenor & trending par défaut ━━━━━━━━━━",
      "🎞️ [tenor-search/index.ts] Migration API Tenor v2 → v1 : URL `tenor.googleapis.com/v2/search` remplacée par `g.tenor.com/v1/search` (compatible clé démo publique `LIVDSRZULELA` sans secret requis)",
      "🔥 [tenor-search/index.ts] Endpoint trending : `v2/featured` → `v1/trending` — appelé sans `q` pour afficher les GIFs populaires du moment par défaut à l'ouverture de l'onglet GIF",
      "🛠️ [tenor-search/index.ts] Gestion d'erreur améliorée : `r.text().catch(() => \"\")` pour récupérer le détail Tenor + réponse `status: 200` avec `{ success: false, detail: text.slice(0, 200) }` pour debug front",
      "🛠️ [tenor-search/index.ts] Paramètre `media_filter=minimal` au lieu de `tinygif,gif` (compat v1)",

      "━━━━━━━━━━ ⚡ PERFORMANCE — GIFs picker & envoi ━━━━━━━━━━",
      "⚡ [ChatComposerPicker.tsx] Cache module persistant : `const gifCache = new Map<string, { ts: number; gifs: Gif[] }>()` avec `GIF_TTL = 5 * 60_000` — clé = `trending` ou `search:<query>`, vérification `Date.now() - cached.ts < GIF_TTL` avant fetch",
      "⚡ [ChatComposerPicker.tsx] Préchargement : dès l'ouverture du picker (avant clic sur onglet GIF), fetch silencieux du `trending` pour remplir le cache",
      "⚡ [ChatComposerPicker.tsx] Debounce de la recherche GIF : `setTimeout` 350ms → 250ms pour réactivité accrue",
      "📦 [GroupChatPage.tsx, ~ligne 1126, `onPickGif`] Envoi de `g.preview || g.url` (tinygif ~10× plus léger) au lieu de `g.url` (GIF pleine résolution) — affichage quasi-instantané dans la liste des messages",

      "━━━━━━━━━━ 🛡️ FIABILITÉ — Messages optimistes (temp-) ━━━━━━━━━━",
      "🛡️ [GroupChatPage.tsx, `handleDeleteOwn`] Guard `if (messageId.startsWith(\"temp-\")) return;` pour éviter l'appel edge sur un message pas encore persisté en DB",
      "🛡️ [GroupChatPage.tsx, `handleDeleteOwn`] Bloc `try/catch` autour de `supabase.functions.invoke(\"group-chat\", …)` pour éviter l'écran blanc (`has_blank_screen: true`) en cas d'erreur 404",
      "🛡️ [GroupChatPage.tsx, `handleEditSubmit`] Même guard `temp-` + `try/catch` : restauration du `content` original du message dans le state local en cas d'échec de l'action `edit_message`",

      "━━━━━━━━━━ 📋 RÉSUMÉ POUR UPDATE DE REMIX ━━━━━━━━━━",
      "📋 Fichiers à copier : `src/components/AdminStickers.tsx`, `src/components/chat/ChatComposerPicker.tsx`, `src/pages/GroupChatPage.tsx`, `supabase/functions/admin-stickers/index.ts`, `supabase/functions/tenor-search/index.ts`",
      "📋 Migration DB requise : colonne `icon_url TEXT NULL` sur `sticker_packs` (si absente dans le remix)",
      "📋 Edge functions à redéployer : `admin-stickers`, `tenor-search` (auto-déploy via Lovable)",
    ],
    files: {
      modified: [
        "src/components/AdminStickers.tsx",
        "src/components/chat/ChatComposerPicker.tsx",
        "src/pages/GroupChatPage.tsx",
        "supabase/functions/admin-stickers/index.ts",
        "supabase/functions/tenor-search/index.ts",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.69.0",
    date: "2026-05-22",
    title: "Corrections design & UX tchat groupe + panel admin",
    changes: [
      "🛠️ Dashboard admin : suppression du double affichage du menu après la dernière mise à jour",
      "💾 Panel admin Telegram : sauvegarde du message d'accueil réparée (redeploy edge function `admin-telegram`)",
      "📱 Tchat groupe : bulles de messages qui débordaient hors écran à droite — contraintes de largeur renforcées (`max-w-[100dvw]`, `min-w-0`, `overflow-x-hidden`)",
      "✉️ Bulles envoyées (outgoing) recadrées correctement à droite sans dépasser le viewport (`max-w-[86%] sm:max-w-[75%]`, `box-border`)",
      "🧱 Wrapper parent et zone de scroll du tchat passés en `w-full max-w-[100dvw]` avec centrage `mx-auto max-w-2xl` pour une meilleure ergonomie mobile",
      "🔁 Remplacement du `ScrollArea` racine par un `div` natif `overflow-y-auto overflow-x-hidden overscroll-contain` pour fiabiliser le wrap des messages longs",
      "💬 Barre de saisie contrainte à `max-w-full min-w-0 overflow-hidden` pour éviter tout débordement horizontal",
    ],
    files: {
      modified: [
        "src/pages/GroupChatPage.tsx",
        "src/components/AdminPanel.tsx",
        "supabase/functions/admin-telegram/index.ts",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.68.1",
    date: "2026-05-20",
    title: "Tchat groupe : corrections suppression admin, bannissement & temps réel",
    changes: [
      "🔧 Suppression admin réparée : migration DB `ALTER PUBLICATION supabase_realtime ADD TABLE public.group_messages WITH (publish = 'insert, update, delete')` — la publication Realtime bloquait les `DELETE` sur `group_messages`, rendant la suppression admin impossible",
      "🔄 Temps réel fiabilisé : hybride Supabase Realtime + polling toutes les 5 secondes (`CHAT_POLL_INTERVAL`) + rechargement au `focus` et `visibilitychange` de la page — les messages arrivent désormais même si le WebSocket est instable",
      "🚫 Accès bloqué pour utilisateurs bannis : l'action `get_messages` de l'edge function retourne une erreur 403 dès qu'un utilisateur banni tente de charger le tchat — le frontend affiche un écran d'accès refusé avec icône Shield et vide les messages + cache",
      "🔀 Bannissement / Débannissement toggle : le bouton admin affiche « Bannir » ou « Débannir » selon l'état actif (`bannedTargets`), avec chargement initial des bans via `get_bans` — un second clic sur un utilisateur banni le déban",
      "📛 Edge function `unban_user` : support du débannissement par `username` (lookup dans `app_users`) ou `telegram_chat_id` (Mini App), mise à jour `is_active = false` sur tous les bans actifs de la cible",
      "🧹 Nettoyage du cache local (`sessionStorage`) quand un ban est détecté (erreur 403) pour éviter l'affichage fantôme des anciens messages",
    ],
    files: {
      created: [
        "supabase/migrations/20260520220132_4db86f17-22d9-4060-8ef1-bd69e89e65f3.sql",
      ],
      modified: [
        "src/pages/GroupChatPage.tsx",
        "supabase/functions/group-chat/index.ts",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.68.0",
    date: "2026-05-20",
    title: "Tchat groupe : accès Mini App Telegram, pagination inversée, scroll auto & modération admin fiabilisée",
    changes: [
      "📱 Tchat ouvert aux utilisateurs Mini App Telegram sans compte : détection automatique du contexte Telegram, utilisation de l'initData (id, @username, prénom) comme identité d'expéditeur — aucune inscription requise",
      "🗄️ Nouvelle table `telegram_chat_messages` : colonnes `telegram_user_id`, `telegram_username`, `telegram_first_name` pour stocker les messages des visiteurs Telegram",
      "📜 Pagination inversée : chargement des 100 derniers messages à l'ouverture, puis chargement automatique des lots de 50 messages précédents lors du scroll vers le haut — fluidifie l'affichage et réduit le temps de chargement initial",
      "⬇️ Scroll initial fiable vers le bas : helper `getViewport()` qui cible le viewport Radix ScrollArea, `scrollToBottom()` avec retry multi-niveaux (`requestAnimationFrame` + `setTimeout` à 60/140/320/650/1100/1700/2400 ms) pour gérer les images en cours de chargement et garantir l'arrivée sur le dernier message",
      "🚫 Bannissement corrigé pour utilisateurs Telegram : l'edge function `group-chat` gère désormais le ban via `telegram_chat_id` quand l'utilisateur n'a pas de compte `app_users` — le frontend détecte les IDs préfixés `tg:` et transmet le bon identifiant",
      "🗑️ Suppression admin fiable : `handleAdminDelete` dans `GroupChatPage` sauvegarde un `prevSnapshot` avant suppression, et restaure instantanément le message en cas d'échec de la requête Supabase — évite l'effet de réapparition",
      "🔒 Edge function `group-chat` : validation CORS stricte, vérification d'origine, chiffrement AES-GCM des contenus sensibles, rate-limiting intégré",
    ],
    files: {
      created: [
        "supabase/migrations/20260520210218_1f80f30f-0c81-46d3-96d7-30acf5e0cafb.sql",
      ],
      modified: [
        "src/pages/GroupChatPage.tsx",
        "supabase/functions/group-chat/index.ts",
        "src/integrations/supabase/types.ts",
        "src/lib/telegram.ts",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.67.2",
    date: "2026-05-20",
    title: "Navigation : scroll-to-top unifié sur toutes les navigations internes",
    changes: [
      "📜 Création d'un helper `scrollToPageTop()` dans `src/lib/scroll.ts` : combine `window.scrollTo`, `document.scrollingElement.scrollTo`, `document.documentElement.scrollTop`, `document.body.scrollTop`, avec double `requestAnimationFrame` + `setTimeout` pour forcer le scroll en tête de page malgré les rendus React asynchrones",
      "🔄 Composant `ScrollToTop` (`src/components/ScrollToTop.tsx`) : utilise `useLayoutEffect` + `window.history.scrollRestoration = 'manual'` pour intercepter les changements de route (PUSH/REPLACE) et scroller en haut, tout en préservant la position de scroll sur POP (retour arrière)",
      "📱 Page d'accueil (`src/pages/Index.tsx`) : `handleTabChange` appelle `scrollToPageTop()` à chaque changement d'onglet (Menu/Avis/Infos/Profil)",
      "👤 Profil (`src/components/ProfileSection.tsx`) : helper `openPanel()` qui exécute l'action (commandes, casino, settings…) puis `scrollToPageTop()`",
      "🛠️ Panel Admin (`src/components/AdminPanel.tsx`) : helper `navigateAdmin()` qui change l'onglet actif puis scrolle en haut — toutes les transitions (Dashboard → Users/Shop/Website/etc. et retour) l'utilisent",
      "🛍️ Admin Boutique (`src/components/AdminShop.tsx`) : `goToSection()` pour naviguer entre Dashboard, Produits, Catégories, Commandes, Stocks, Coupons, et retour",
      "🌐 Admin Website (`src/components/AdminWebsite.tsx`) : `goToSection()` pour naviguer entre home, pages, legal-pages, menu, theme, changelogs, et retour",
      "🤖 Admin Telegram (`src/components/AdminTelegram.tsx`) : `goToSection()` pour naviguer entre home, welcome, bot-config, contact-links, community, announcements, et retour",
      "⚠️ À appliquer sur toute app React Router avec navigation par onglets/panels internes : wrapper chaque changement d'état de navigation par le helper `scrollToPageTop()` pour éviter de rester en milieu de page",
    ],
    files: {
      created: ["src/lib/scroll.ts", "src/components/ScrollToTop.tsx"],
      modified: [
        "src/pages/Index.tsx",
        "src/components/ProfileSection.tsx",
        "src/components/AdminPanel.tsx",
        "src/components/AdminShop.tsx",
        "src/components/AdminWebsite.tsx",
        "src/components/AdminTelegram.tsx",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.67.0",
    date: "2026-05-20",
    title: "Avis produits : ouverts à tous les utilisateurs (app + Mini App Telegram) avec modération admin",
    changes: [
      "🌐 Tout utilisateur connecté peut désormais laisser un avis sur un produit, qu'il l'ait acheté ou non",
      "📱 Les visiteurs non connectés ouvrant le site via la Mini App Telegram peuvent aussi poster un avis — leur Telegram id, @username et prénom sont utilisés comme infos d'expéditeur (même format que les avis du bot)",
      "🔐 Validation cryptographique de l'initData Telegram (HMAC-SHA256 avec le token bot principal/secours) côté edge function — toute soumission non signée est rejetée",
      "🛡️ Tous les avis (app + Telegram Mini App + bot) sont en statut « pending » et n'apparaissent publiquement qu'après validation par un admin",
      "✉️ Notification Telegram admin envoyée à chaque nouvel avis en attente",
      "🧹 Suppression du gating « Achetez ce produit pour pouvoir laisser un avis » et du contrôle d'achat côté edge function",
      "🆕 Nouvelle action edge function : add_telegram_review",
      "🐛 Fix syntaxique critique dans l'edge function product-reviews : ajout d'une accolade fermante manquante qui bloquait Deno.serve",
      "📱 Détection Telegram Mini App corrigée : ajout de la détection par User-Agent Telegram + chargement du script web-app.js dans index.html pour garantir la reconnaissance du contexte Telegram",
      "🔄 Ajustement du hook useTelegram : la condition isTelegram accepte désormais une plateforme connue ou un User-Agent Telegram, même sans initData signée",
      "🚫 Masquage du message « Connectez-vous pour laisser un avis » pendant le chargement de la détection Telegram (tgLoading) pour éviter un affichage erroné dans la Mini App",
    ],
    files: {
      modified: [
        "supabase/functions/product-reviews/index.ts",
        "src/components/ProductReviews.tsx",
        "src/lib/telegram.ts",
        "index.html",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.66.2",
    date: "2026-05-20",
    title: "Bot Telegram : flux d'accueil optimisé, avis avec modération et redirection secours",
    changes: [
      "🤫 Vérification silencieuse : après le captcha ou /start, si l'utilisateur est déjà membre de tous les canaux/bots requis, le message de confirmation redondant n'est plus envoyé — il ne s'affiche que sur action volontaire via « Vérifier l'abonnement »",
      "🤖 Redirection automatique du bot de secours vers le bot principal quand le message d'accueil est désactivé (message de succès d'abonnement + bouton « 🤖 BOT PRINCIPAL » via @username configuré)",
      "📥 Avis Telegram sans compte lié : capture automatique du @username, prénom et chat ID comme infos d'expéditeur (user_id nullable)",
      "🏷️ Nouvelles colonnes DB : source (app|telegram), status (pending|approved|rejected), telegram_chat_id, telegram_username, telegram_first_name",
      "🛡️ Avis Telegram soumis à modération : statut « En attente » par défaut, validation admin requise avant publication",
      "✅ Panel Admin > Avis : onglet « En attente » avec compteur dynamique, badges source/statut, bouton « Approuver »",
      "🔒 Endpoints publics get_reviews et get_all_reviews filtrent sur status = approved — les avis non validés sont invisibles",
      "👤 Affichage de l'expéditeur Telegram en public : @pseudo (Telegram) ou prénom de fallback",
      "🔧 Nouvelle action admin admin_approve_review côté edge function product-reviews",
    ],
    files: {
      created: [
        "supabase/migrations/20260515212406_25415f32-9ad7-4918-9a25-ccca49cc0d68.sql",
      ],
      modified: [
        "supabase/functions/telegram-webhook/index.ts",
        "supabase/functions/product-reviews/index.ts",
        "src/components/AdminReviews.tsx",
        "src/integrations/supabase/types.ts",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.65.1",
    date: "2026-05-15",
    title: "Fix : noms de produits déchiffrés dans le bot Telegram",
    changes: [
      "🔓 Correction de la dérivation de clé AES dans telegram-webhook (hex 64 → bytes ou SHA-256)",
      "🏷️ Les noms de produits s'affichent désormais correctement dans la liste « Déposer un avis »",
      "🔐 Clé produits isolée de la clé Telegram pour ne pas casser les anciens champs chiffrés",
    ],
    files: {
      modified: ["supabase/functions/telegram-webhook/index.ts", "src/data/changelogs.ts"],
    },
  },
  {
    version: "2.65.0",
    date: "2026-05-15",
    title: "Bot Telegram : dépôt d'avis sans quitter le chat",
    changes: [
      "⭐ Nouveau type de bouton « Avis » dans le message de bienvenue Telegram",
      "💬 Conversation guidée dans le bot : choix produit (paginé) → note 1-5 → commentaire",
      "📝 L'avis est publié automatiquement sur la fiche produit de l'app (compte lié via telegram_id)",
      "⏱️ Sessions auto-expirées 15 min, /skip pour publier sans commentaire, /cancel pour annuler",
    ],
    files: {
      created: [
        "supabase/migrations/telegram_review_sessions.sql",
      ],
      modified: [
        "src/components/AdminTelegramWelcome.tsx",
        "supabase/functions/telegram-webhook/index.ts",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.64.2",
    date: "2026-05-15",
    title: "Vignettes produits : hiérarchie des badges revue",
    changes: [
      "⭐ Le badge \"En vedette\" devient une petite étoile discrète (icône seule) pour laisser la priorité visuelle aux types de produit",
      "🏷️ Les labels de type (Service, Postal, Digital…) restent pleinement lisibles, alignés à gauche sans troncature",
      "📐 Layout en flex top-bar : les badges de gauche et l'étoile de droite cohabitent proprement sans se chevaucher",
      "✅ Correctif appliqué en mode grille (card) ET en mode liste (compact)",
    ],
    files: {
      modified: ["src/components/ProductCard.tsx", "src/data/changelogs.ts"],
    },
  },
  {
    version: "2.64.0",
    date: "2026-05-15",
    title: "Retour au produit : conservation de la position de scroll",
    changes: [
      "🎯 Le retour depuis une page produit ramène désormais à l'endroit exact où se trouve le produit dans le listing",
      "♻️ Restauration automatique du nombre de produits chargés (lazy loading) pour retrouver instantanément la même vue",
      "💾 Sauvegarde via `sessionStorage` au clic sur une carte produit, restauration en double `requestAnimationFrame` après rendu",
    ],
    files: {
      modified: ["src/pages/Index.tsx", "src/components/ProductCard.tsx", "src/data/changelogs.ts"],
    },
  },
  {
    version: "2.63.0",
    date: "2026-05-15",
    title: "Stats casino détaillées dans le panel admin",
    changes: [
      "👥 Compteurs cliquables (Joueurs / Acheteurs / Retraits) ouvrant un dialog avec la liste des joueurs casino",
      "🔍 Recherche par pseudo + onglets (tous, acheteurs, retraits) avec tri auto par dépense, retrait ou spins",
      "📊 Fiche détaillée par joueur : crédits, jetons en cours, achats (€ dépensés, parties achetées), retraits (jetons et € crédités), activité de jeu et bilan maison",
      "🗄️ Nouvelles tables `casino_purchases` et `casino_conversions` qui journalisent chaque achat de pack et chaque retrait de gains",
      "🔧 `casino-game` insère dans ces tables et `admin-casino` expose l'action `list_users`",
    ],
    files: {
      modified: [
        "src/components/AdminCasino.tsx",
        "supabase/functions/admin-casino/index.ts",
        "supabase/functions/casino-game/index.ts",
      ],
    },
  },
  {
    version: "2.62.0",
    date: "2026-05-15",
    title: "Performance : chargement progressif des produits (12 par 12)",
    changes: [
      "⚡ La page d'accueil ne rend plus que 12 produits à la fois et charge la suite automatiquement au scroll via IntersectionObserver (déclenchement 600px avant le bas)",
      "🔄 Réinitialisation automatique de la pagination au changement de catégorie, sous-catégorie, tri ou recherche",
      "🚀 Réduction significative du temps d'affichage initial pour les boutiques avec beaucoup de produits",
    ],
    files: {
      modified: [
        "src/pages/Index.tsx",
      ],
    },
  },
  {
    version: "2.61.0",
    date: "2026-05-15",
    title: "Nouveau module : Casino Slot Machine",
    changes: [
      "🎰 Nouveau jeu Casino Slot Machine intégré avec machine à sous 3 rouleaux et symboles pondérés (🍒🍋🍇🔔⭐💎7️⃣)",
      "🎁 Bonus quotidien de 50 jetons réclamables une fois par jour, crédités directement sur les jetons gagnés",
      "🆓 10 parties gratuites par jour, compteur réinitialisé chaque jour",
      "💰 Packs de parties payants achetables avec le solde du wallet : 10 parties (5€), 50 parties (10€), 250 parties (20€)",
      "💸 Conversion des jetons gagnés en € sur le wallet (250 jetons = 1€, multiples uniquement, minimum 250 jetons)",
      "🏆 Tableau des gains : 3 symboles identiques jusqu'à 50 000 jetons (Mega Jackpot 7️⃣), Diamant 10 000, Étoile 1 000, Cloche 250",
      "📊 Historique des parties avec filtres (gains/pertes/neutres) et tris (récent, plus gros gain, etc.) + statistiques globales",
      "🗄️ Nouvelles tables `casino_state` (état du joueur) et `casino_spins` (historique des parties) avec RLS",
      "🔧 Nouvelle edge function `casino-game` : actions get_state, spin, claim_daily, buy_plays, convert_winnings, get_history",
    ],
    files: {
      created: [
        "src/components/CasinoSlotMachine.tsx",
        "supabase/functions/casino-game/index.ts",
      ],
    },
  },
  {
    version: "2.60.0",
    date: "2026-05-14",
    title: "Telegram : commande via contact dédié pour les produits MEET-UP",
    changes: [
      "💬 Nouvelle page admin « Liens de contact » dans l'onglet Telegram Bot : CRUD de liens t.me assignables à une ou plusieurs catégories de la boutique",
      "🛒 Nouveau bouton « COMMANDER VIA TELEGRAM » dans le panier (`CartPage`) lorsque les produits MEET-UP correspondent à au moins une catégorie d'un lien actif",
      "📋 Récapitulatif détaillé de la commande (produits, variantes, prix, total, pseudo) auto-copié dans le presse-papiers et pré-rempli via `?text=` à l'ouverture du lien Telegram",
      "🔁 Fallback automatique sur le ticket de vérification habituel si aucun lien n'est configuré pour les catégories du panier",
      "🗄️ Nouvelle table `telegram_contact_links` (label, telegram_url, category_ids[], sort_order, is_active) avec RLS",
      "🔧 Nouveaux endpoints edge `admin-telegram` : `list_contact_links`, `upsert_contact_link`, `delete_contact_link`",
      "🔓 Catégories correctement déchiffrées dans l'admin via `admin-shop.get_public_shop_data` (au lieu de la lecture brute chiffrée)",
    ],
    files: {
      created: [
        "src/components/AdminTelegramContactLinks.tsx",
        "supabase/migrations/20260514192604_2011bc47-6124-45ff-9fbb-ed49e5212c6f.sql",
      ],
      modified: [
        "src/components/AdminTelegram.tsx",
        "src/pages/CartPage.tsx",
        "supabase/functions/admin-telegram/index.ts",
        "src/integrations/supabase/types.ts",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.59.0",
    date: "2026-05-14",
    title: "Stocks : label « Rupture » fiabilisé & reset des stats P&L par produit",
    changes: [
      "🏷️ Label « Rupture » corrigé sur `ProductCard` : il ne s'affiche plus si au moins une variante reste réellement achetable (calcul par groupe avec `stock_deduction` au lieu du seul total global)",
      "♻️ Nouveau bouton « Réinitialiser bénéfices & CA » sur la page d'édition de stock de chaque produit (`AdminStocks`) : remet à zéro le dépensé / encaissé / marge en effaçant les prix des mouvements (historique conservé)",
      "🔧 Nouvelle action edge `admin-shop.reset_product_stock_pnl` qui passe `total_price` à NULL pour tous les `stock_movements` du produit ciblé",
    ],
    files: {
      modified: [
        "src/components/ProductCard.tsx",
        "src/components/AdminStocks.tsx",
        "supabase/functions/admin-shop/index.ts",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.58.0",
    date: "2026-05-14",
    title: "Règles panier : MEET-UP en ticket de vérification & exclusion mutuelle avec ENVOI POSTAL",
    changes: [
      "🤝 Les produits MEET-UP ne passent plus par le tunnel de paiement classique : le panier affiche un bandeau « Vérification d'identité requise » et un bouton « Créer le ticket de vérification »",
      "🎫 Nouvel endpoint `cart-api.meetup_checkout` : crée la commande (status `en_attente`, payment_method `meetup`), ouvre automatiquement un support ticket avec un message système demandant la photo CNI recto + selfie+CNI, vide le panier",
      "🔁 Redirection automatique vers le ticket fraîchement créé via le paramètre `?ticket=<orderId>` propagé jusqu'à `UserOrders` qui ouvre directement `UserTicketChat`",
      "🚫 Exclusion mutuelle MEET-UP / ENVOI POSTAL : impossible d'avoir les deux types dans le panier — vérifié côté client (`useCart.addToCart`) et appliqué côté serveur dans `cart-api.add_to_cart` avec message d'erreur explicite",
      "💳 Les options de paiement (solde, BTC, LTC, ETH, PCS) restent affichées uniquement quand le panier contient des produits ENVOI POSTAL",
    ],
    files: {
      modified: [
        "src/hooks/useCart.tsx",
        "src/pages/CartPage.tsx",
        "src/pages/Index.tsx",
        "src/components/ProfileSection.tsx",
        "src/components/UserOrders.tsx",
        "supabase/functions/cart-api/index.ts",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.57.0",
    date: "2026-05-14",
    title: "Système de stock complet : déduction variantes, statistiques détaillées & rupture côté visiteurs",
    changes: [
      "🧮 Déduction de stock par variante : chaque déclinaison peut définir une quantité déduite à la vente (`stock_deduction` sur `product_variants`), prise en compte automatiquement lors d'un achat",
      "🛡️ Protection des stocks à l'édition : modifier ou ajouter une variante ne supprime/réinitialise plus le stock existant côté admin-shop",
      "📈 Bouton « Voir les statistiques détaillées » dans la fiche stock produit : popup analytique (entrées/sorties, dépensé, encaissé, marge, ventilation par groupe de variantes) calculée depuis l'historique des mouvements",
      "👁️ Toggle « Détection du stock côté visiteurs » par produit (`stock_tracking_enabled` sur `products`) : quand activé, un produit en rupture devient bloqué à l'ajout panier et au checkout",
      "🚫 Badge « Rupture » sur ProductCard et bouton « Rupture de stock » désactivé sur ProductPage si le suivi est actif et la quantité disponible ≤ 0 (en tenant compte de `stock_deduction` de la variante)",
      "🔒 Validations cart-api renforcées : `add_to_cart` et `checkout` revérifient le stock disponible pour chaque article suivi avant d'autoriser l'opération",
      "🛠️ Nouvel endpoint admin-shop `set_stock_tracking` + données publiques enrichies (`stocks`, `stock_tracking_enabled`) consommées par `useShopData`",
    ],
    files: {
      created: [
        "supabase/migrations/add_variant_stock_deduction.sql",
        "supabase/migrations/add_stock_tracking_enabled.sql",
      ],
      modified: [
        "src/components/AdminStocks.tsx",
        "src/components/ProductCard.tsx",
        "src/pages/ProductPage.tsx",
        "src/hooks/useShopData.ts",
        "src/integrations/supabase/types.ts",
        "supabase/functions/admin-shop/index.ts",
        "supabase/functions/cart-api/index.ts",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.56.0",
    date: "2026-05-14",
    title: "Stocks : unités (uniter/grammes), mouvements +/− avec prix, P&L admin",
    changes: [
      "⚖️ Unité de mesure par produit (à l'unité OU grammes) avec override possible par variante (champ `stock_unit` sur `products` et `product_variants`)",
      "🔢 `product_stocks.quantity` passé en `numeric` pour supporter les décimales (grammes)",
      "📚 Nouvelle table `stock_movements` (admin only, RLS deny-all) : type (add/remove/adjust), delta signé, prix total, unité, note, admin auteur, horodatage",
      "🛒 Boutons « Ajouter / Retirer » par produit ou par variante avec saisie de quantité + prix total + note → enregistre un mouvement comptable",
      "🧾 Nouveaux endpoints admin-shop : `add_stock_movement`, `list_stock_movements`, `set_product_unit`, `set_variant_unit` (les `set_stock` / `set_stocks_bulk` consignent désormais un mouvement « adjust »)",
      "📊 Onglet « Historique » dans Admin > Boutique > Stocks : liste des mouvements + résumé P&L (Dépensé / Encaissé / Marge)",
      "🎨 Sélecteurs d'unité dans la fiche produit, affichage suffixé (ex: « 250 g » ou « 18 ») partout dans la page",
      "🔐 Aucune donnée de mouvement exposée publiquement : tout passe par admin-shop avec validation `validateAdmin`",
    ],
    files: {
      created: [
        "supabase/migrations/stock_movements_and_units.sql",
      ],
      modified: [
        "src/components/AdminStocks.tsx",
        "src/hooks/useShopData.ts",
        "supabase/functions/admin-shop/index.ts",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.55.0",
    date: "2026-05-14",
    title: "Outil de gestion des stocks (admin)",
    changes: [
      "📦 Nouvelle table `product_stocks` (product_id + variant_id optionnel + quantity), RLS deny-all, indexes uniques partiels (avec/sans variante)",
      "🛠️ Nouveaux endpoints admin-shop : `list_stocks`, `set_stock`, `set_stocks_bulk` (admin uniquement)",
      "🎛️ Page Admin > Boutique > Stocks : recherche produit, total stock par produit, sélection puis édition par déclinaison",
      "🔍 Détection automatique des déclinaisons : si le produit en a, un input par variante (groupes affichés) ; sinon un input global",
      "🧮 Calcul live du total (somme des déclinaisons) avant sauvegarde, sauvegarde en bulk en un appel",
    ],
    files: {
      modified: [
        "src/components/AdminStocks.tsx",
        "supabase/functions/admin-shop/index.ts",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.54.0",
    date: "2026-05-14",
    title: "Refonte complète du listing « Mes Commandes » (profil utilisateur)",
    changes: [
      "🏷️ Titre de la commande basé sur le produit acheté (au lieu d'un ID anonyme), avec compteur d'articles supplémentaires (+N)",
      "🔓 Décryptage automatique côté serveur des noms de produits et déclinaisons (AES-256-GCM) pour un affichage lisible dans la liste et le détail",
      "🧹 Filtrage des lignes techniques (Livraison:, Coupon:, Rechargement) du titre — elles restent visibles dans le détail",
      "🎨 Nouvelle carte ergonomique : barre d'accent colorée par statut, icône produit thumbnail, dot de statut, prix mis en avant en couleur primaire, date compacte",
      "📊 Compteur global « X commande(s) » sous le titre de la page",
      "🧾 Footer de carte enrichi : badge ticket (ouvert / fermé / résolu), badge méthode de paiement crypto (BTC/LTC/ETH) pour les commandes en attente, heure, et bouton Détails / Masquer avec chevron",
      "✨ Animation d'ouverture (fade + slide), ombre néon sur la carte active, bordure primaire au survol",
      "📦 Détail enrichi : liste des articles dans des tuiles secondaires (nom + déclinaison + ×qty + sous-total), total récapitulé, bouton « Reprendre le paiement » pour les commandes crypto en attente, bouton ticket contextuel (Voir / Ouvrir)",
      "📱 100% responsive mobile-first (414px) avec touches actives (active:scale) et typographie hiérarchisée",
    ],
    files: {
      modified: [
        "src/components/UserOrders.tsx",
        "supabase/functions/cart-api/index.ts",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.52.0",
    date: "2026-05-14",
    title: "Statistiques de vente par produit (admin & affichage public)",
    changes: [
      "📊 Nouveau panneau « Statistiques de vente » accessible depuis la popup d'édition d'un produit (KPIs complets, évolution 6 mois, ventes par déclinaison)",
      "👁️ Nouveau toggle « Stats publiques / privées » : laisse l'admin décider si les utilisateurs peuvent consulter les stats du produit",
      "🛒 Bouton « Voir les statistiques de vente » affiché sur la page produit quand le toggle public est activé",
      "🙈 Vue publique simplifiée : côté utilisateur, seul le nombre total de fois que le produit a été vendu est affiché (les KPIs détaillés, CA, panier moyen, évolution mensuelle et déclinaisons restent réservés aux admins)",
      "🐛 Correctif stats : les commandes annulées (`annulee`) sont désormais comptées en plus des `payee` / `livree` (les `en_attente` non confirmées restent exclues)",
      "🎨 Refonte du design « Mes commandes » : carte plus ergonomique avec barre d'accent colorée par statut, icône produit, dot de statut, prix mis en avant, footer avec ticket/méthode de paiement/heure et chevron Détails. Animation d'ouverture, ombre néon sur la carte active, total récapitulé dans le détail.",
      "🗄️ Backend : ajout de `stats_public` sur `products` + nouvelle action `get_product_stats` (admin always, public si stats_public=true)",

    ],
    files: {
      created: [
        "src/components/ProductStatsDialog.tsx",
        "supabase/migrations/add_products_stats_public.sql",
      ],
      modified: [
        "src/components/AdminProductsSection.tsx",
        "src/pages/ProductPage.tsx",
        "src/hooks/useShopData.ts",
        "supabase/functions/admin-shop/index.ts",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.51.0",
    date: "2026-05-14",
    title: "Multi-grades par utilisateur + nouvel éditeur de grades repensé",
    changes: [
      "🎚️ Un même utilisateur peut désormais cumuler plusieurs grades (ex: Membre + Clients, ou Clients + Admin)",
      "✨ Nouvel éditeur de grades dans la liste utilisateurs : chips toggleables avec couleurs distinctes par grade (Membre / Clients / Admin) et état actif clairement visible",
      "🏷️ Affichage en badges multiples sur la fiche utilisateur (au lieu d'un seul badge mono-grade)",
      "🛡️ Garde-fou : impossible de retirer le rôle Admin du dernier administrateur du système",
      "🗄️ Backend : nouvelle colonne `grades text[]` sur `app_users` + déclencheur de synchronisation automatique du champ scalaire `grade` (priorité Admin > premier grade > membre) pour préserver toutes les vérifications existantes",
      "⚡ La promotion automatique en « Clients » ajoute maintenant le grade au tableau sans écraser les autres",
      "🔌 API admin-users : nouvelle action `update_grades` (multi-grades), `update_grade` reste compatible (mono-grade)",
    ],
    files: {
      created: ["supabase/migrations/add_users_grades_array.sql"],
      modified: [
        "src/components/AdminUsersList.tsx",
        "supabase/functions/admin-users/index.ts",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.50.0",
    date: "2026-05-14",
    title: "Nouveau grade « Clients » + promotion automatique à la première commande payée",
    changes: [
      "👥 Nouveau grade secondaire « Clients » assignable manuellement depuis le panel admin (Liste utilisateurs > Modifier grade)",
      "⚡ Promotion automatique : tout utilisateur de grade « membre » est promu « Clients » dès qu'une de ses commandes passe en statut payée ou livrée",
      "🛡️ Les grades supérieurs (Admin, Demo Admin) ne sont jamais écrasés par la promotion auto",
      "🗄️ Backend : déclencheur SQL `auto_promote_to_clients` sur la table `orders` (couvre paiements solde, crypto BTC/ETH/LTC et validation admin)",
    ],
    files: {
      created: ["supabase/migrations/add_auto_promote_clients_trigger.sql"],
      modified: [
        "src/components/AdminUsersList.tsx",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.49.0",
    date: "2026-05-14",
    title: "Mise en avant produits : prix promo par déclinaison & épinglage en tête de boutique",
    changes: [
      "🏷️ Prix promo par déclinaison : nouveau champ optionnel « Promo » sur chaque variante de prix",
      "💸 Si aucun prix promo n'est renseigné, seul le prix normal s'affiche (comportement inchangé)",
      "📊 Tableau des déclinaisons admin redesigné : en-têtes de colonnes (Paramètre / Prix / Promo), grille alignée, inputs compacts, suppression visible",
      "🎨 Dans l'admin, le prix normal apparaît automatiquement barré lorsqu'un prix promo est défini",
      "🛒 Carte produit & page produit : prix promo mis en avant en couleur primaire, prix d'origine barré à côté pour souligner la réduction",
      "📌 Nouveau toggle « Épingler en tête de boutique » sous les déclinaisons dans l'éditeur produit",
      "✨ Les produits épinglés remontent automatiquement en tête de la page d'accueil (tri serveur par `is_pinned`)",
      "🌈 Carte produit en vedette : bordure primaire, gradient cyan/violet, glow néon et badge « En vedette »",
      "💫 Page produit : bandeau gradient + badge identique pour signaler la mise en avant en haut de l'écran",
      "🗄️ Backend : ajout des colonnes `promo_price` (numeric, nullable) sur `product_variants` et `is_pinned` (boolean) sur `products`, propagées dans l'API admin-shop",
    ],
    files: {
      created: [
        "supabase/migrations/add_variant_promo_price.sql",
        "supabase/migrations/add_products_is_pinned.sql",
      ],
      modified: [
        "src/components/AdminProductsSection.tsx",
        "src/components/ProductCard.tsx",
        "src/pages/ProductPage.tsx",
        "src/hooks/useShopData.ts",
        "src/data/changelogs.ts",
        "supabase/functions/admin-shop/index.ts",
      ],
    },
  },
  {
    version: "2.47.0",
    date: "2026-05-14",
    title: "Médias produits : multi-upload, photo principale, carrousels & liaison aux types de variantes",
    changes: [
      "📸 Multi-upload photos : ajoutez plusieurs images par produit avec barre de progression (comme pour les vidéos)",
      "🎬 Multi-upload vidéos consolidé avec la même UX (drag & drop, progression en temps réel)",
      "⭐ Définition d'une photo principale par produit (utilisée sur les cartes et aperçus)",
      "🖼️ Page produit : nouveau carrousel d'images (swipe mobile, flèches, indicateurs, compteur) lorsque plusieurs photos existent",
      "🎞️ Lecteur vidéo passé en carrousel multi-vidéos (navigation fluide entre médias)",
      "🔗 Chaque photo et vidéo peut être assignée à un type de variante précis (ou « Tous les types ») via un sélecteur sous chaque miniature",
      "🎯 Sélectionner un type de variante sur la page produit recentre automatiquement les carrousels photo + vidéo sur le média associé",
      "👁️ Les médias non assignés restent visibles dans tous les types ; aucun saut intempestif lors des re-renders (changement uniquement sur action utilisateur)",
      "🧱 Intégration visuelle améliorée : les images respectent désormais les coins arrondis du widget produit",
    ],
    files: {
      created: [
        "src/components/ProductImageCarousel.tsx",
        "supabase/migrations/20260514055653_27656a46-984c-4750-b894-b26c20e358ab.sql",
        "supabase/migrations/20260514075029_98217fe2-e3cd-4f56-950c-2cb99c585277.sql",
      ],
      modified: [
        "supabase/functions/admin-shop/index.ts",
        "src/hooks/useShopData.ts",
        "src/components/AdminProductsSection.tsx",
        "src/components/ProductCard.tsx",
        "src/components/ProductVideoPlayer.tsx",
        "src/pages/ProductPage.tsx",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.45.0",
    date: "2026-05-05",
    title: "Widget produit : alignement et UX des combolists de déclinaisons",
    changes: [
      "🏷️ Suppression du label « À partir de » sur les cartes produits",
      "📐 Alignement de la combolist des déclinaisons sur la même ligne pour tous les produits du widget (slot type réservé même sans groupes)",
      "🎯 Bouton « VOIR LE PRODUIT » aligné de manière homogène sur toute la grille",
      "🪟 Combolists ouvertes affichées au premier plan (z-index élevé) au-dessus des autres produits",
      "↕️ Espacement ajouté entre la description et la combolist des déclinaisons",
    ],
    files: {
      modified: [
        "src/components/ProductCard.tsx",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.44.0",
    date: "2026-05-05",
    title: "Produits : groupes de déclinaisons (types) avec duplication",
    changes: [
      "🧱 Nouvelle hiérarchie : Type de produit → Paramètre + Prix (ex: Bleu → 1g 10€, 3.5g 30€)",
      "📋 Bouton dupliquer un type entier (paramètres + prix) en un clic",
      "🛒 Fiche produit : sélection en 2 étapes (Type puis Déclinaison) quand des groupes existent",
      "🔁 Rétrocompatibilité totale : produits sans groupe gardent leurs déclinaisons existantes intactes",
      "🗄️ Nouvelle table product_variant_groups + colonne group_id (nullable) sur product_variants",
    ],
    files: {
      created: [
        "supabase/migrations/20260505_variant_groups.sql",
      ],
      modified: [
        "supabase/functions/admin-shop/index.ts",
        "src/hooks/useShopData.ts",
        "src/components/AdminProductsSection.tsx",
        "src/pages/ProductPage.tsx",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.43.4",
    date: "2026-05-05",
    title: "Lecteur vidéo produit : plein écran fonctionnel (mobile + iOS)",
    changes: [
      "🖥️ Bouton plein écran : utilise maintenant requestFullscreen avec fallback webkitRequestFullscreen",
      "📱 iOS Safari : fallback automatique sur webkitEnterFullscreen (mode plein écran natif vidéo)",
      "🔄 Verrouillage automatique en orientation paysage sur mobile pour les vidéos horizontales",
      "↩️ Le bouton bascule en sortie de plein écran si déjà actif",
    ],
    files: {
      modified: [
        "src/components/ProductVideoPlayer.tsx",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.43.3",
    date: "2026-05-05",
    title: "Admin produits : multi-upload vidéos avec barre de progression",
    changes: [
      "🎬 Multi-sélection : ajout de plusieurs vidéos à la fois sur un produit (input multiple)",
      "📊 Barre de progression réelle par vidéo (XHR upload direct vers le storage)",
      "🚀 Upload direct via URL signée (createSignedUploadUrl) — supporte jusqu'à 1 Go par vidéo",
      "🔢 File d'attente : affichage 'Vidéo n/total — nom (xx%)' pendant le batch",
      "❌ Bouton Annuler qui interrompt l'upload en cours et stoppe la file",
      "🗂️ Aperçu en grille des vidéos uploadées avec badge #index et bouton suppression",
      "🛠️ Backend admin-shop : nouvelle action create_product_video_upload_url + persistance video_urls (tableau) sur add_product / update_product",
    ],
    files: {
      modified: [
        "src/components/AdminProductsSection.tsx",
        "supabase/functions/admin-shop/index.ts",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.43.2",
    date: "2026-05-03",
    title: "Wallet ETH admin : retrait vers wallet externe (sweep multi-adresses)",
    changes: [
      "💸 Nouveau bouton « Retirer mes ETH » dans Admin > Outils > Wallet ETH",
      "🔍 Estimation préalable : gas price live, frais par tx, total net à recevoir + détail des adresses sources",
      "🧹 Sweep automatique de toutes les adresses dérivées avec solde > frais de gaz",
      "🛡️ Confirmation par mot de passe admin + rate-limit (3 tentatives / 30 min)",
      "📜 Audit log persistant dans la table eth_withdrawals (RLS deny all, accès edge function uniquement)",
    ],
    files: {
      created: ["supabase/migrations (eth_withdrawals)"],
      modified: [
        "supabase/functions/admin-eth-wallet/index.ts",
        "src/components/AdminEthWallet.tsx",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.43.1",
    date: "2026-05-03",
    title: "Wallets admin : scan complet des adresses dérivées (BTC/LTC/ETH)",
    changes: [
      "🐛 Correction critique : le solde, les transactions et les retraits ne scannaient que les 10 (BTC/LTC) ou 5 (ETH) premières adresses dérivées, ignorant les paiements reçus sur les indices supérieurs",
      "📡 Scan dynamique basé sur next_derivation_index + gap BIP44 (20 adresses) pour BTC, LTC et ETH",
      "💰 Le solde global du wallet HD inclut désormais toutes les adresses dérivées utilisées par les factures",
      "💸 Les retraits BTC/LTC peuvent maintenant consommer les UTXO des adresses dérivées au-delà de l'index 10",
    ],
    files: {
      modified: [
        "supabase/functions/admin-wallet/index.ts",
        "supabase/functions/admin-ltc-wallet/index.ts",
        "supabase/functions/admin-eth-wallet/index.ts",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.43.0",
    date: "2026-05-02",
    title: "Modes d'envoi par menu : assignation admin + filtrage panier",
    changes: [
      "🚚 Réintroduction du bouton « Modes d'envoi » sur chaque menu dans Admin > Boutique > Menus (icône camion)",
      "✅ Sélection multi-modes par menu via dialog (cases à cocher) — vide = tous les modes actifs disponibles",
      "🛒 Au paiement du panier (CartPage + CartDrawer), seuls les modes d'envoi autorisés par l'intersection des menus des produits postaux sont proposés",
      "🛡️ Validation côté serveur (cart-api/checkout) : refus si le mode d'envoi choisi n'est pas assigné à toutes les catégories postales du panier",
      "🔗 get_cart enrichi avec category_ids pour permettre le filtrage côté client",
    ],
    files: {
      modified: [
        "src/components/AdminShop.tsx",
        "src/components/CartDrawer.tsx",
        "src/pages/CartPage.tsx",
        "src/hooks/useCart.tsx",
        "src/data/changelogs.ts",
        "supabase/functions/cart-api/index.ts",
      ],
    },
  },
  {
    version: "2.42.0",
    date: "2026-05-02",
    title: "Annonces Telegram : vidéos fiables + boutons collés au message",
    changes: [
      "🎬 Vidéos d'annonce envoyées en upload direct (multipart) à Telegram — finis les médias jamais reçus",
      "🔘 Boutons inline désormais collés sous le texte de l'annonce (plus de smiley parasite ⬆️ entre le contenu et les boutons)",
      "📚 En cas d'album multi-médias avec boutons : l'album est envoyé sans légende, puis un seul message final regroupe le texte et les boutons ensemble",
    ],
    files: {
      modified: [
        "supabase/functions/admin-telegram/index.ts",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.41.0",
    date: "2026-05-02",
    title: "Reprise du paiement crypto depuis Mes Commandes",
    changes: [
      "▶️ Bouton « Reprendre le paiement » sur les commandes en attente (BTC/LTC/ETH) dans Mes Commandes",
      "♻️ Réutilisation automatique de la facture crypto active si encore valide (même adresse, même montant)",
      "⏰ Régénération automatique d'une nouvelle facture si la précédente a expiré",
      "🛡️ Sécurité : validation côté serveur que la commande appartient bien à l'utilisateur et est en attente",
    ],
    files: {
      modified: [
        "src/components/UserOrders.tsx",
        "supabase/functions/cart-api/index.ts",
        "supabase/functions/invoice-api/index.ts",
        "supabase/functions/ltc-invoice-api/index.ts",
        "supabase/functions/eth-invoice-api/index.ts",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.40.0",
    date: "2026-05-02",
    title: "Paiement direct du panier (Solde / BTC / LTC / ETH / PCS)",
    changes: [
      "💳 Choix du moyen de paiement à la validation du panier — plus besoin de recharger le wallet au préalable",
      "👛 Le solde wallet n'est proposé que s'il est suffisant pour couvrir la commande",
      "🔁 Filtrage dynamique des moyens de paiement selon ceux activés dans le panel admin",
      "🪙 Génération d'une adresse crypto unique par commande (pas de conflit entre utilisateurs simultanés)",
      "🎫 Paiement PCS : création automatique d'un ticket support avec instructions",
      "✅ Validation auto de la commande à la confirmation blockchain (pas de double mouvement sur le solde)",
      "🔒 SÉCURITÉ : montant facturé verrouillé côté serveur depuis orders.total (impossible de manipuler amount_eur côté client)",
      "🔒 SÉCURITÉ : refus du sous-paiement pour les commandes — l'ordre n'est marqué payé qu'au paiement intégral",
      "🔒 SÉCURITÉ : une seule facture active par commande (anti-doublon)",
      "🔒 SÉCURITÉ : vérification que la commande appartient bien à l'utilisateur et est en attente",
    ],
    files: {
      created: [
        "src/components/CartCryptoPaymentDialog.tsx",
        "supabase/migrations/20260502101913_56625510-16b4-464b-bc9d-71e07575bfe8.sql",
      ],
      modified: [
        "src/components/CartDrawer.tsx",
        "supabase/functions/cart-api/index.ts",
        "supabase/functions/invoice-api/index.ts",
        "supabase/functions/ltc-invoice-api/index.ts",
        "supabase/functions/eth-invoice-api/index.ts",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.39.4",
    date: "2026-05-01",
    title: "Suppression complète du grade Demo Admin",
    changes: [
      "🗑️ Retrait de toutes les vérifications 'Demo Admin' / lecture seule du panel admin",
      "🧹 Nettoyage des conditions isReadOnly dans AdminPaymentMethods (toggles + statuts éditables sans restriction)",
      "✅ Tous les administrateurs ont désormais un accès complet aux mêmes fonctionnalités",
    ],
    files: {
      modified: [
        "src/components/AdminPaymentMethods.tsx",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.39.3",
    date: "2026-05-01",
    title: "Page Modes de paiement — récapitulatif complet",
    changes: [
      "🆕 Nouvel onglet 'Modes de paiement' dans le panel admin Boutique",
      "✅ Activation/désactivation individuelle de chaque mode (BTC, LTC, ETH, PCS) via un toggle",
      "🔒 Sécurité serveur : création de facture/recharge bloquée (403) si le mode est désactivé",
      "👁️ Les modes désactivés sont automatiquement masqués dans la fenêtre de rechargement utilisateur",
      "📊 Nouvelle table 'Transactions de rechargement' listant toutes les transactions (BTC/LTC/ETH/PCS)",
      "🔍 Filtres rapides par méthode (Tous / BTC / LTC / ETH / PCS)",
      "📋 Colonnes affichées : date, méthode, utilisateur, montant en €, statut",
      "🔄 Bouton de rafraîchissement et compteur du nombre de transactions affichées",
      "✏️ Statut cliquable : ouvre un menu pour modifier directement le statut",
      "🎯 Statuts crypto (BTC/LTC/ETH) : pending, confirmed, expired, cancelled",
      "🎯 Statuts PCS : open, completed, cancelled",
      "⚡ Mise à jour optimiste avec rollback automatique en cas d'erreur",
      "🔐 Demo Admin : toggles et modification de statut désactivés (lecture seule)",
      "🗄️ Nouvelle table DB 'payment_methods' (BTC, LTC, ETH, PCS) avec sort_order et is_enabled",
    ],
    files: {
      created: [
        "src/components/AdminPaymentMethods.tsx",
        "src/hooks/usePaymentMethods.ts",
      ],
      modified: [
        "src/components/AdminShop.tsx",
        "src/components/RechargeDialog.tsx",
        "supabase/functions/admin-shop/index.ts",
        "supabase/functions/invoice-api/index.ts",
        "supabase/functions/ltc-invoice-api/index.ts",
        "supabase/functions/eth-invoice-api/index.ts",
        "supabase/functions/cart-api/index.ts",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.39.2",
    date: "2026-05-01",
    title: "Modification du statut des transactions de rechargement",
    changes: [
      "Le statut des transactions est cliquable et ouvre un menu pour le modifier",
      "Statuts crypto (BTC/LTC/ETH) : pending, confirmed, expired, cancelled",
      "Statuts PCS : open, completed, cancelled",
      "Mise à jour optimiste avec rollback en cas d'erreur",
      "Demo Admin : modification désactivée (lecture seule)",
    ],
    files: {
      modified: [
        "src/components/AdminPaymentMethods.tsx",
        "supabase/functions/admin-shop/index.ts",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.39.1",
    date: "2026-05-01",
    title: "Historique des transactions de rechargement",
    changes: [
      "Nouvelle table sous 'Modes de paiement' listant toutes les transactions de rechargement (BTC, LTC, ETH, PCS)",
      "Filtres par méthode (Tous / BTC / LTC / ETH / PCS)",
      "Affichage : date, méthode, utilisateur, montant en €, statut (pending/confirmed/expired/completed)",
      "Bouton de rafraîchissement et indicateur du nombre de transactions affichées",
    ],
    files: {
      modified: [
        "src/components/AdminPaymentMethods.tsx",
        "supabase/functions/admin-shop/index.ts",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.39.0",
    date: "2026-05-01",
    title: "Gestion des modes de paiement (BTC / LTC / ETH / PCS)",
    changes: [
      "Nouvel onglet 'Modes de paiement' dans le panel admin Boutique",
      "Activation/désactivation de chaque mode (Bitcoin, Litecoin, Ethereum, PCS) via un toggle",
      "Les modes désactivés sont masqués côté utilisateur dans la fenêtre de rechargement",
      "Vérification serveur : impossible de créer une facture/recharge pour un mode désactivé (403)",
    ],
    files: {
      created: [
        "src/components/AdminPaymentMethods.tsx",
        "src/hooks/usePaymentMethods.ts",
      ],
      modified: [
        "src/components/AdminShop.tsx",
        "src/components/RechargeDialog.tsx",
        "supabase/functions/admin-shop/index.ts",
        "supabase/functions/invoice-api/index.ts",
        "supabase/functions/ltc-invoice-api/index.ts",
        "supabase/functions/eth-invoice-api/index.ts",
        "supabase/functions/cart-api/index.ts",
      ],
    },
  },
  {
    version: "2.38.6",
    date: "2026-04-29",
    title: "Limite d'upload vidéo augmentée à 1000 Mo",
    changes: [
      "Augmentation de la limite d'upload vidéo de 50 Mo à 1000 Mo pour les annonces Telegram, l'ajout/édition de produits et les bannières vidéo du site",
    ],
    files: {
      modified: [
        "supabase/functions/admin-website/index.ts",
        "src/components/AdminTelegramAnnounce.tsx",
        "src/components/AdminWebsite.tsx",
        "src/components/AdminProductsSection.tsx",
      ],
    },
  },
  {
    version: "2.38.5",
    date: "2026-04-29",
    title: "Bouton BOT PRINCIPAL dans la confirmation",
    changes: [
      "Ajout d'un bouton inline '🤖 BOT PRINCIPAL' dans le message de confirmation d'abonnement (lien vers le bot principal configuré)",
    ],
    files: {
      modified: ["supabase/functions/telegram-webhook/index.ts"],
    },
  },
  {
    version: "2.38.4",
    date: "2026-04-29",
    title: "Confirmation envoyée même quand l'utilisateur a déjà tout rejoint",
    changes: [
      "Le message de confirmation d'abonnement est désormais aussi envoyé lors d'un /start si l'utilisateur a déjà rejoint tous les canaux/bots requis",
      "Correction du cas où aucun message n'était envoyé après une vérification implicite réussie",
    ],
    files: {
      modified: [
        "supabase/functions/telegram-webhook/index.ts",
      ],
    },
  },
  {
    version: "2.38.3",
    date: "2026-04-29",
    title: "Message de confirmation après vérification d'abonnement Telegram",
    changes: [
      "Ajout d'un message de confirmation configurable envoyé après la vérification réussie de l'abonnement",
      "Le message de confirmation est envoyé avant le message de bienvenue",
      "Si le message de bienvenue est désactivé pour ce bot, seul le message de confirmation est envoyé",
      "Champ vide = aucun message de confirmation envoyé",
    ],
    files: {
      modified: [
        "supabase/functions/telegram-webhook/index.ts",
        "supabase/functions/admin-telegram/index.ts",
        "src/components/AdminTelegramWelcome.tsx",
      ],
    },
  },
  {
    version: "2.38.2",
    date: "2026-04-29",
    title: "Correction sauvegarde images Telegram (accueil & vérification)",
    changes: [
      "L'image du message d'accueil n'est plus effacée lors d'une sauvegarde sans réupload",
      "L'image du message de vérification est désormais correctement persistée après upload",
      "Le serveur préserve l'image existante si le client n'envoie ni nouveau fichier ni instruction de suppression",
      "Le client envoie systématiquement l'URL existante en multipart pour éviter tout effacement accidentel",
    ],
    files: {
      modified: [
        "supabase/functions/admin-telegram/index.ts",
        "src/components/AdminTelegramWelcome.tsx",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.38.1",
    date: "2026-04-29",
    title: "Correction vérification Telegram multi-cibles",
    changes: [
      "Le bouton Vérifier contrôle maintenant chaque cible séparément : tous les canaux/groupes et tous les bots configurés doivent être validés",
      "Le bot indique précisément les cibles encore manquantes au lieu de refuser globalement",
      "Les boutons d'invitation ne réapparaissent que pour les canaux/bots encore manquants",
      "La validation d'un bot ne dépend plus d'un captcha en attente sur un autre bot",
    ],
    files: {
      modified: [
        "supabase/functions/telegram-webhook/index.ts",
        "src/components/AdminTelegramWelcome.tsx",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.38.0",
    date: "2026-04-29",
    title: "Image personnalisable dans le message de vérification Telegram",
    changes: [
      "Nouveau champ image dans Admin > Telegram > Message d'accueil > section Vérification d'abonnement",
      "Le webhook envoie le message via sendPhoto (caption + boutons) quand une image est configurée",
      "Migration: ajout de la colonne subscription_image_url sur telegram_welcome",
    ],
    files: {
      created: [
        "supabase/migrations/20260429_add_subscription_image.sql",
      ],
      modified: [
        "src/components/AdminTelegramWelcome.tsx",
        "src/data/changelogs.ts",
        "supabase/functions/admin-telegram/index.ts",
        "supabase/functions/telegram-webhook/index.ts",
      ],
    },
  },
  {
    version: "2.37.0",
    date: "2026-04-29",
    title: "Vérification Telegram : liens canaux fiables + retour du choix de ligne",
    changes: [
      "Liens d'invitation canaux : nouvelle chaîne de fallback (username public → exportChatInviteLink → createChatInviteLink → getChat.invite_link) — fini les boutons qui ouvrent t.me sans rien",
      "Boutons de bot toujours affichés tant que l'utilisateur n'a pas validé (au lieu d'être masqués)",
      "Retour du contrôle 'Ligne' pour grouper plusieurs boutons (canaux + bots) sur la même rangée du clavier inline",
    ],
    files: {
      modified: [
        "supabase/functions/telegram-webhook/index.ts",
        "src/components/AdminTelegramWelcome.tsx",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.36.0",
    date: "2026-04-29",
    title: "Vérification Telegram : 1 bouton par ligne + fallback liens canaux",
    changes: [
      "Chaque canal/bot ajouté à la vérification d'abonnement génère désormais 1 bouton sur sa propre ligne (suppression du contrôle 'Ligne')",
      "Fallback automatique vers t.me/c/<id> quand exportChatInviteLink échoue (bot non admin) — les boutons ne sont plus invisibles",
      "Aperçu admin : affiche dynamiquement les vrais boutons configurés (canaux + bots)",
      "Logs ajoutés côté webhook pour diagnostiquer les liens manquants",
    ],
    files: {
      modified: [
        "supabase/functions/telegram-webhook/index.ts",
        "src/components/AdminTelegramWelcome.tsx",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.34.0",
    date: "2026-04-29",
    title: "Vérification d'abonnement Telegram : multi-canaux/groupes",
    changes: [
      "Possibilité d'ajouter PLUSIEURS canaux/groupes à rejoindre dans le message de vérification d'abonnement",
      "Chaque cible : libellé du bouton personnalisable + numéro de ligne (regroupement) + ordre",
      "Nouveau toggle 'Exiger TOUS les canaux' (sinon un seul suffit)",
      "Webhook : vérification d'appartenance sur tous les canaux + clavier inline généré dynamiquement",
      "Rétrocompatible : l'ancien champ subscription_chat_id reste utilisé en fallback",
    ],
    files: {
      modified: [
        "src/components/AdminTelegramWelcome.tsx",
        "src/data/changelogs.ts",
        "src/integrations/supabase/types.ts",
        "supabase/functions/admin-telegram/index.ts",
        "supabase/functions/telegram-webhook/index.ts",
      ],
      created: ["supabase/migrations/20260429_subscription_targets.sql"],
    },
  },
  {
    version: "2.33.0",
    date: "2026-04-29",
    title: "Vérification d'abonnement : sélection du/des bots dans la même section",
    changes: [
      "Dans la carte 'Vérification d'abonnement', deux switches permettent désormais de cibler le bot principal et/ou le bot de secours",
      "Nouvelle colonne main_subscription_enabled (default true) pour activer/désactiver côté bot principal indépendamment",
      "Switch backup déplacé : il fait maintenant partie de la section subscription (plus de doublon dans la carte 'bot de secours')",
      "Webhook : chaque bot consulte son propre toggle (main/backup) pour décider d'envoyer l'invitation et de traiter le callback verify_subscription",
    ],
    files: {
      modified: [
        "src/components/AdminTelegramWelcome.tsx",
        "src/data/changelogs.ts",
        "src/integrations/supabase/types.ts",
        "supabase/functions/admin-telegram/index.ts",
        "supabase/functions/telegram-webhook/index.ts",
      ],
      created: ["supabase/migrations/20260429_main_subscription_enabled.sql"],
    },
  },
  {
    version: "2.32.0",
    date: "2026-04-29",
    title: "Bot de secours Telegram : toggle vérification d'abonnement",
    changes: [
      "Nouveau toggle 'Vérification d'abonnement sur le bot de secours' dans la carte 'Réception du bot de secours'",
      "Permet de choisir indépendamment si le bot de secours envoie l'invitation + bouton 'Vérifier' ou non",
      "Bot principal toujours piloté par ses propres réglages (subscription_enabled)",
      "Webhook : le bouton 'Vérifier l'abonnement' est ignoré côté bot de secours si désactivé",
    ],
    files: {
      modified: [
        "src/components/AdminTelegramWelcome.tsx",
        "src/data/changelogs.ts",
        "src/integrations/supabase/types.ts",
        "supabase/functions/admin-telegram/index.ts",
        "supabase/functions/telegram-webhook/index.ts",
      ],
      created: [
        "supabase/migrations/20260429_backup_subscription_enabled.sql",
      ],
    },
  },
  {
    version: "2.31.4",
    date: "2026-04-29",
    title: "Bot de secours Telegram : toggles indépendants captcha & message d'accueil",
    changes: [
      "Deux nouveaux toggles dans la carte 'Réception du bot de secours' (Message d'accueil) :",
      "  • Activer/désactiver l'envoi du captcha de vérification sur le bot de secours",
      "  • Activer/désactiver l'envoi du message d'accueil au /start sur le bot de secours",
      "Le bot principal reste piloté par ses propres réglages (inchangés)",
      "Si les deux sont désactivés, le bot de secours reste totalement silencieux au /start",
      "Nouvelles colonnes backup_captcha_enabled / backup_welcome_enabled sur telegram_welcome",
    ],
    files: {
      created: [
        "supabase/migrations/20260429000000_add_backup_welcome_toggles.sql",
      ],
      modified: [
        "src/components/AdminTelegramWelcome.tsx",
        "src/data/changelogs.ts",
        "src/integrations/supabase/types.ts",
        "supabase/functions/admin-telegram/index.ts",
        "supabase/functions/telegram-webhook/index.ts",
      ],
    },
  },
  {
    version: "2.31.3",
    date: "2026-04-28",
    title: "Admin Telegram : badge bot principal / bot secours sur les utilisateurs",
    changes: [
      "Nouveau badge 'Bot principal' / 'Bot secours' sur chaque utilisateur dans la liste Telegram",
      "Affiché sous le compteur de messages, à droite, à côté du username",
      "Suivi automatique via la colonne bot_source de telegram_interactions, alimentée par le webhook selon le secret_token",
    ],
    files: {
      created: [
        "supabase/migrations/add_bot_source_telegram_interactions.sql",
      ],
      modified: [
        "src/components/AdminTelegramUsers.tsx",
        "src/data/changelogs.ts",
        "supabase/functions/telegram-webhook/index.ts",
      ],
    },
  },
  {
    version: "2.31.2",
    date: "2026-04-28",
    title: "Admin Telegram : activation de la réception du bot de secours",
    changes: [
      "Nouveau toggle 'Réception du bot de secours' dans la page Message d'accueil",
      "Quand activé, le bot de secours reçoit les mêmes messages que le bot principal (accueil, captcha, abonnement)",
      "Le webhook du bot backup est posé/retiré dynamiquement avec un secret_token pour différencier les deux bots",
      "Le webhook unique route automatiquement chaque update vers le bon token (principal ou backup)",
      "Désactivation automatique de la réception backup quand le token de secours est supprimé",
    ],
    files: {
      modified: [
        "src/components/AdminTelegramWelcome.tsx",
        "src/data/changelogs.ts",
        "supabase/functions/admin-telegram/index.ts",
        "supabase/functions/telegram-webhook/index.ts",
      ],
    },
  },
  {
    version: "2.31.1",
    date: "2026-04-28",
    title: "Admin Telegram : token de bot de secours",
    changes: [
      "Nouveau champ 'Token de secours' dans la page de configuration du bot Telegram",
      "Permet de stocker un 2ème token (chiffré AES-256-GCM) pour dupliquer rapidement le bot sur un autre token",
      "Validation du token via l'API Telegram (getMe) avant enregistrement",
      "Boutons Enregistrer / Mettre à jour / Supprimer le token de secours",
      "Le token de secours est seulement stocké en référence — non utilisé tant qu'il n'est pas copié dans le champ Token principal",
    ],
    files: {
      created: [
        "supabase/migrations/<add_backup_bot_token_to_telegram_config>.sql",
      ],
      modified: [
        "supabase/functions/admin-telegram/index.ts",
        "src/components/AdminTelegramConfig.tsx",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.31.0",
    date: "2026-04-27",
    title: "Admin : personnalisation des couleurs du thème depuis le panel",
    changes: [
      "Nouvelle table theme_settings (lecture publique, écriture admin uniquement) pré-remplie avec les couleurs actuelles cyan/violet de PLUGS MARKET",
      "Nouvelle section 'Thème & couleurs' dans le panel Website avec 4 palettes prédéfinies (Cyan & Violet, Néon Cyber, Magie Noire, Océan Profond)",
      "Color picker + champs HSL pour personnaliser : fond, texte, couleur principale, secondaire, accent, atténué, bordures, lueurs, dégradés",
      "Aperçu en temps réel dans le panel + sauvegarde via edge function admin-website (actions get_theme / update_theme)",
      "Application instantanée au boot via script inline dans index.html (cache localStorage) → aucun flash de couleurs au chargement",
      "Hook useThemeSettings hydrate les valeurs depuis la DB et synchronise le cache",
    ],
    files: {
      created: [
        "src/hooks/useThemeSettings.ts",
        "src/components/AdminTheme.tsx",
        "supabase/migrations/<theme_settings_table>.sql",
      ],
      modified: [
        "src/App.tsx",
        "src/components/AdminWebsite.tsx",
        "supabase/functions/admin-website/index.ts",
        "index.html",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.30.2",
    date: "2026-04-27",
    title: "Sécurité : verrouillage des lectures directes sur group_messages",
    changes: [
      "Suppression de la policy permissive 'Authenticated users can read group messages' (USING true) qui exposait toutes les lignes à n'importe quel rôle authenticated",
      "Ajout d'une policy RESTRICTIVE deny-all SELECT sur public.group_messages pour anon et authenticated",
      "Toutes les lectures du tchat passent désormais exclusivement par l'edge function group-chat (service_role + validation du session token custom)",
      "Aucun impact utilisateur : seuls les comptes connectés via la seed phrase voient les messages, comme avant",
    ],
    files: {
      modified: [
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.30.1",
    date: "2026-04-27",
    title: "Sécurité : verrouillage du bucket chat-images contre les uploads directs",
    changes: [
      "Ajout de policies storage explicites bloquant INSERT/UPDATE/DELETE sur le bucket chat-images pour les rôles anon et authenticated",
      "Seule l'edge function group-chat (via service_role) peut désormais écrire dans ce bucket — validation type/taille/auth déjà en place côté serveur",
      "Aucun impact utilisateur : l'envoi d'images et de vocaux du tchat continue de fonctionner normalement",
    ],
    files: {
      created: [
        "supabase/migrations/20260427_chat_images_bucket_lockdown.sql",
      ],
      modified: [
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.30.0",
    date: "2026-04-27",
    title: "Tchat : edge function get_messages drastiquement accélérée",
    changes: [
      "Auth + requête messages exécutées en PARALLÈLE (Promise.all) → ~50% de latence en moins sur le chargement initial",
      "Rate-limit DB rendu non bloquant (fire-and-forget) : suppression de 3 requêtes séquentielles avant la lecture",
      "Cleanup des rate_limits expirés différé (1% des appels) au lieu de bloquer chaque requête",
      "Sélection de colonnes ciblée dans group_messages au lieu de SELECT * (payload réseau réduit)",
    ],
    files: {
      modified: [
        "supabase/functions/group-chat/index.ts",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.29.9",
    date: "2026-04-27",
    title: "Tchat : chargement plus rapide + scroll bas instantané + pagination infinie",
    changes: [
      "Cache sessionStorage des 100 derniers messages : affichage immédiat à l'ouverture, sans attendre le réseau",
      "Atterrissage direct sur le dernier message reçu (scroll instantané, plus de défilement smooth au chargement)",
      "Pagination infinie vers le haut : remontée près du sommet → chargement automatique des 50 messages plus anciens (préservation de la position visible)",
      "Charge initiale limitée à 100 messages côté front (paramètre INITIAL_LIMIT)",
    ],
    files: {
      modified: [
        "src/pages/GroupChatPage.tsx",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.29.8",
    date: "2026-04-27",
    title: "Performance : chargement images & vidéo header optimisé",
    changes: [
      "ProductCard : decoding=async + fetchpriority high pour les 2 premières images, lazy loading à partir de la 5ème",
      "Réduction de l'animation cascade des cartes (max 8 × 40ms au lieu de N × 80ms) pour un rendu visible plus rapide",
      "HeroBanner : preload=metadata + poster sur la vidéo pour différer le téléchargement du flux complet",
    ],
    files: {
      modified: [
        "src/components/ProductCard.tsx",
        "src/components/HeroBanner.tsx",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.29.7",
    date: "2026-04-27",
    title: "UI : alignement uniforme des cartes produits (grid & list)",
    changes: [
      "Hauteurs réservées pour la description (min-h 28px = 2 lignes) et la zone variantes (min-h 58px = 2 lignes)",
      "Ajout d'un spacer quand un produit n'a qu'une seule variante ou aucune (prix unique) pour éviter les décalages",
      "Bouton 'Voir le produit' poussé en bas via mt-auto + h-full sur la carte pour aligner le bas de toutes les cartes d'une rangée",
    ],
    files: {
      modified: ["src/components/ProductCard.tsx", "src/data/changelogs.ts"],
    },
  },
  {
    version: "2.29.6",
    date: "2026-04-26",
    title: "Sécurité : suppression de l'upload public sur chat-images",
    changes: [
      "Suppression de la policy RLS 'Service role uploads chat images' qui autorisait n'importe qui (rôle public/anon) à uploader dans le bucket chat-images",
      "Les uploads d'images du tchat continuent de fonctionner via l'edge function group-chat (clé de service, qui contourne RLS)",
    ],
    files: {},
  },
  {
    version: "2.29.5",
    date: "2026-04-26",
    title: "Résilience : retry automatique sur admin-shop",
    changes: [
      "Le chargement initial du catalogue (useShopData) utilise désormais invokeWithRetry avec 3 tentatives et backoff exponentiel",
      "Évite les écrans blancs lors des erreurs 503 transitoires (cold start) de l'edge function admin-shop",
    ],
    files: {
      modified: ["src/hooks/useShopData.ts"],
    },
  },
  {
    version: "2.29.4",
    date: "2026-04-26",
    title: "Sécurité : interdiction du listing des buckets publics",
    changes: [
      "Suppression des règles RLS de SELECT trop permissives sur storage.objects pour les buckets publics (avatars, chat-images, product-images, site-banners, site-banner-videos, telegram-images)",
      "Les fichiers restent accessibles via leur URL publique directe, mais l'énumération du contenu des buckets depuis le client n'est plus possible",
      "Les opérations admin (upload/listing/suppression) continuent de fonctionner via les edge functions avec la clé de service",
    ],
    files: {
      modified: ["src/data/changelogs.ts"],
    },
  },
  {
    version: "2.29.3",
    date: "2026-04-26",
    title: "Résilience aux erreurs 503 transitoires (cart-api)",
    changes: [
      "Ajout d'un wrapper invokeWithRetry avec retry automatique et backoff exponentiel sur les erreurs transitoires (503, timeout, network)",
      "Application du wrapper à tous les appels de l'edge function cart-api (panier, commandes, recharge) pour éviter les écrans blancs lors des cold starts",
    ],
    files: {
      created: ["src/lib/invokeWithRetry.ts"],
      modified: [
        "src/hooks/useCart.tsx",
        "src/pages/CartPage.tsx",
        "src/components/CartDrawer.tsx",
        "src/components/RechargeDialog.tsx",
        "src/components/UserOrders.tsx",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.29.2",
    date: "2026-04-26",
    title: "Espace global réservé sous la navbar flottante",
    changes: [
      "Ajout d'un padding-bottom global sur le body pour empêcher tout bouton ou contenu d'être masqué par la navbar flottante en bas de page",
      "Prise en compte de la safe-area iOS (env(safe-area-inset-bottom)) pour les appareils à encoche",
      "Correctif applicable à l'ensemble du site (pas uniquement à un bouton spécifique)",
    ],
    files: {
      modified: [
        "src/index.css",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.29.1",
    date: "2026-04-26",
    title: "Correction notification persistante du tchat",
    changes: [
      "Correction du badge de notification du tchat qui restait affiché même après consultation des messages",
      "Les messages sont désormais marqués comme vus dès leur affichage sur la page de tchat (sans nécessiter de réponse)",
      "Synchronisation immédiate du timestamp de lecture lors de la réception d'un nouveau message en temps réel si l'utilisateur est déjà sur la page",
    ],
    files: {
      modified: [
        "src/pages/GroupChatPage.tsx",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.29.0",
    date: "2026-04-26",
    title: "Recherche rapide & réorganisation page d'accueil",
    changes: [
      "Ajout d'une barre de recherche rapide de produits sur la page d'accueil (filtre par nom et description, avec bouton pour effacer)",
      "Réorganisation : les filtres de catégorie sont désormais affichés sous le titre 'Produits' et au-dessus de l'input de recherche",
      "Ajustements d'espacement : marge ajoutée au-dessus du titre 'Produits', padding réduit entre le titre et les filtres, légère marge entre les filtres et la barre de recherche",
    ],
    files: {
      modified: [
        "src/pages/Index.tsx",
        "src/components/CategoryFilter.tsx",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.28.1",
    date: "2026-04-25",
    title: "Fix persistance badge tchat après refresh",
    changes: [
      "Correction : le badge de notification du tchat ne réapparaît plus après un rafraîchissement de la page si les messages ont déjà été vus",
      "Mise à jour du timestamp de dernière lecture lors de la fermeture de l'onglet, du refresh ou de la sortie de la page Tchat",
    ],
    files: {
      modified: [
        "src/hooks/useChatMentions.tsx",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.28.0",
    date: "2026-04-25",
    title: "Notifications mentions tchat",
    changes: [
      "Navbar : badge rouge avec compteur au-dessus de l'icône Tchat lorsqu'un autre utilisateur répond à un de vos messages ou vous mentionne via @pseudo",
      "Le badge n'apparaît que si vous êtes connecté et qu'il y a des messages non lus vous concernant",
      "Le compteur se réinitialise automatiquement à l'ouverture de la page Tchat",
      "Mise à jour en temps réel grâce à Realtime + polling de secours toutes les 30 s",
    ],
    files: {
      created: ["src/hooks/useChatMentions.tsx"],
      modified: ["src/components/BottomNav.tsx", "src/data/changelogs.ts"],
    },
  },
  {
    version: "2.27.0",
    date: "2026-04-25",
    title: "Photo de profil personnalisable",
    changes: [
      "Profil → Paramètres : nouveau bouton appareil photo sur l'avatar permettant d'uploader une image (JPG, PNG, WebP — max 2 Mo)",
      "L'avatar est affiché sur la page Profil et dans les Paramètres",
      "Backend : nouvelle action upload_avatar dans auth-login (gestion automatique du remplacement de l'ancien avatar)",
      "Base de données : ajout du champ avatar_url sur les utilisateurs et création du bucket public 'avatars'",
    ],
    files: {
      created: [
        "supabase/migrations/[timestamp]_add_user_avatars.sql",
      ],
      modified: [
        "src/components/SettingsPage.tsx",
        "src/components/ProfileSection.tsx",
        "src/hooks/useAuth.tsx",
        "supabase/functions/auth-login/index.ts",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.26.0",
    date: "2026-04-25",
    title: "Modification du pseudo depuis les paramètres",
    changes: [
      "Profil → Paramètres : nouveau bouton crayon sur la ligne 'Nom d'utilisateur' permettant de modifier son pseudo",
      "Le changement requiert la phrase de récupération (16 mots) + le mot de passe actuel pour des raisons de sécurité",
      "Vérification de l'unicité du pseudo (3-30 caractères, normalisé en minuscules)",
      "Toutes les sessions actives sont invalidées après le changement → reconnexion automatique",
    ],
    files: {
      modified: [
        "src/components/SettingsPage.tsx",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.25.3",
    date: "2026-04-25",
    title: "Correction upload vidéo bannière (admin)",
    changes: [
      "admin-website : la validation du type de fichier est désormais conditionnelle à l'action (image vs vidéo). L'upload de vidéos de bannière (MP4/WebM/MOV) ne renvoie plus l'erreur 'Format non supporté (JPG, PNG, WebP)'",
    ],
    files: {
      modified: [
        "supabase/functions/admin-website/index.ts",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.25.2",
    date: "2026-04-25",
    title: "Correction affichage par défaut produits & résilience panier",
    changes: [
      "Page d'accueil : application correcte du mode d'affichage par défaut (grille/liste) configuré dans l'admin, tant que l'utilisateur n'a pas choisi manuellement",
      "useCart : ajout d'un retry automatique (jusqu'à 3 tentatives avec backoff progressif) sur l'appel cart-api pour absorber les erreurs 503 transitoires (cold start Edge)",
    ],
    files: {
      modified: [
        "src/pages/Index.tsx",
        "src/hooks/useCart.tsx",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.25.0",
    date: "2026-04-25",
    title: "Vidéos d'arrière-plan dans l'en-tête du site",
    changes: [
      "Admin → Website → Site : nouvelle section 'Vidéos d'arrière-plan' permettant d'uploader plusieurs vidéos (MP4, WebM, MOV — max 50 Mo)",
      "HeroBanner : lecture automatique en boucle ; si plusieurs vidéos, enchaînement séquentiel auto",
      "Les vidéos remplacent l'image de bannière lorsqu'elles sont présentes (overlay sombre conservé pour la lisibilité du titre)",
      "Backend : nouveau bucket public 'site-banner-videos', actions upload_banner_video et remove_banner_video",
      "Base de données : nouvelle colonne banner_videos (liste d'URLs) dans site_settings",
    ],
    files: {
      created: [
        "supabase/migrations/[timestamp]_add_banner_videos.sql",
      ],
      modified: [
        "src/components/AdminWebsite.tsx",
        "src/components/HeroBanner.tsx",
        "supabase/functions/admin-website/index.ts",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.24.0",
    date: "2026-04-24",
    title: "Nouveau type de produit — Vitrine (non achetable)",
    changes: [
      "Ajout du type de produit 'VITRINE' sélectionnable depuis l'admin (cases à cocher)",
      "Page produit : badge 'Vitrine' affiché et bouton 'Ajouter au panier' remplacé par un message 'Produit vitrine — non disponible à l'achat'",
      "Si le produit propose plusieurs types incluant Vitrine, sélectionner Vitrine désactive l'achat",
      "Sécurité : l'API cart-api refuse l'ajout d'un produit Vitrine au panier (défense côté serveur)",
      "ProductCard : badge Vitrine visible dans la grille",
    ],
    files: {
      modified: [
        "src/hooks/useShopData.ts",
        "src/pages/ProductPage.tsx",
        "src/components/ProductCard.tsx",
        "supabase/functions/cart-api/index.ts",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.23.0",
    date: "2026-04-24",
    title: "Produits multi-types — sélection à l'ajout au panier",
    changes: [
      "Admin produits : sélection multiple des types (Meet-up, Postal, Service) sur un même produit (cases à cocher)",
      "Page produit : badges multiples affichés pour chaque type configuré",
      "Page produit : sélecteur de type obligatoire sous les déclinaisons quand le produit a plusieurs types",
      "Le type choisi est mémorisé par ligne du panier (selected_product_type) — chaque ligne est dédupliquée par produit + variante + type",
      "Panier : affichage du type choisi sous le nom du produit",
      "Checkout : la détection 'Envoi postal' utilise désormais le type choisi par l'utilisateur (et non plus le 1er type du produit)",
      "Stockage côté DB : product_type stocke plusieurs types séparés par virgules ; nouvelle colonne cart_items.selected_product_type",
    ],
    files: {
      created: [
        "supabase/migrations/20260424_add_selected_product_type_to_cart_items.sql",
      ],
      modified: [
        "src/components/AdminProductsSection.tsx",
        "src/components/ProductCard.tsx",
        "src/pages/ProductPage.tsx",
        "src/hooks/useCart.tsx",
        "src/pages/CartPage.tsx",
        "src/components/CartDrawer.tsx",
        "supabase/functions/cart-api/index.ts",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.22.1",
    date: "2026-04-22",
    title: "Correction affichage — Wallet Bitcoin Admin",
    changes: [
      "Correction du widget de suppression du wallet Bitcoin qui s'affichait en permanence",
      "Suppression du texte brut parasite (confirmDelete, ternaire JSX non enveloppé)",
    ],
    files: {
      modified: ["src/components/AdminWallet.tsx"],
    },
  },
  {
    version: "2.22.0",
    date: "2026-04-22",
    title: "Wallet Ethereum (ETH) — Système complet",
    changes: [
      "Nouveau wallet Ethereum HD (BIP44, coin type 60)",
      "Génération, révélation seed, suppression, liste adresses dérivées",
      "Consultation solde et transactions blockchain via Blockscout",
      "Système de facturation ETH pour recharge solde utilisateur",
      "Option Ethereum ajoutée dans le dialog de recharge",
      "Page admin Wallet ETH accessible depuis Outils",
    ],
    files: {
      created: [
        "supabase/functions/admin-eth-wallet/index.ts",
        "supabase/functions/eth-invoice-api/index.ts",
        "src/components/AdminEthWallet.tsx",
      ],
      modified: [
        "src/components/AdminPanel.tsx",
        "src/components/AdminTools.tsx",
        "src/components/AdminBottomNav.tsx",
        "src/components/RechargeDialog.tsx",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.21.0",
    date: "2026-04-22",
    title: "Wallet Litecoin (LTC) — Système complet",
    changes: [
      "Nouveau wallet Litecoin HD (BIP84 SegWit natif, coin type 2)",
      "Génération, révélation seed, suppression, liste adresses dérivées",
      "Consultation solde, transactions blockchain via litecoinspace.org",
      "Retrait LTC avec vérification mot de passe et rate-limiting",
      "Système de facturation LTC pour recharge solde utilisateur",
      "Option Litecoin ajoutée dans le dialog de recharge",
      "Page admin Wallet LTC accessible depuis Outils",
    ],
    files: {
      created: [
        "supabase/functions/admin-ltc-wallet/index.ts",
        "supabase/functions/ltc-invoice-api/index.ts",
        "src/components/AdminLtcWallet.tsx",
      ],
      modified: [
        "src/components/AdminPanel.tsx",
        "src/components/AdminBottomNav.tsx",
        "src/components/AdminTools.tsx",
        "src/components/RechargeDialog.tsx",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.20.0",
    date: "2026-04-22",
    title: "Filtres de tri sur la page admin tickets",
    changes: [
      "Ajout de filtres par statut de ticket (ouvert, répondu, fermé)",
      "Tri chronologique (plus récents / plus anciens)",
    ],
    files: {
      modified: [
        "src/components/AdminTickets.tsx",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.19.0",
    date: "2026-04-22",
    title: "Filtres de tri sur la page admin des commandes",
    changes: [
      "Ajout de filtres par statut de commande, statut de ticket et tri chronologique",
      "Filtrage combinable avec la recherche textuelle existante",
    ],
    files: {
      modified: [
        "src/components/AdminOrders.tsx",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.18.0",
    date: "2026-04-22",
    title: "Filtres de tri sur la page admin produits",
    changes: [
      "Ajout des filtres menu, catégorie et tri sur la gestion des produits admin",
      "Réutilisation du composant FiltersPopup existant",
    ],
    files: {
      modified: [
        "src/components/AdminProductsSection.tsx",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.17.0",
    date: "2026-04-21",
    title: "Menu action wallet mobile — Dialog",
    changes: [
      "Remplacement du Popover par un Dialog pour le menu d'action wallet sur le pseudo utilisateur",
      "Corrige le problème d'ouverture/affichage sur mobile",
    ],
    files: {
      modified: [
        "src/components/AdminOrders.tsx",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.16.0",
    date: "2026-04-21",
    title: "Menu action wallet admin sur les commandes",
    changes: [
      "Pseudo utilisateur cliquable dans la liste des commandes admin",
      "Menu d'action pour ajouter ou retirer de l'argent du solde wallet",
    ],
    files: {
      modified: [
        "src/components/AdminOrders.tsx",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.15.0",
    date: "2026-04-21",
    title: "Rechargement par coupon PCS",
    changes: [
      "Nouvelle méthode de rechargement via coupon PCS dans la boîte de dialogue de recharge",
      "Choix entre Bitcoin (automatique) et PCS (validation manuelle)",
      "Création automatique d'une commande + ticket support avec message d'instruction",
      "L'utilisateur est redirigé vers le ticket pour envoyer ses codes PCS en photo",
      "L'administrateur valide manuellement et crédite le solde",
    ],
    files: {
      modified: [
        "src/components/RechargeDialog.tsx",
        "supabase/functions/cart-api/index.ts",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.14.0",
    date: "2026-04-21",
    title: "Notifications Telegram pour les utilisateurs",
    changes: [
      "Notification Telegram envoyée à l'utilisateur quand le statut d'une commande change",
      "Notification Telegram envoyée quand un admin répond à un ticket de support",
      "Notification Telegram envoyée quand un rechargement de wallet est crédité",
      "Panel admin : onglet 'Utilisateurs' dans les notifications bot pour personnaliser les messages",
      "Les notifications ne sont envoyées qu'aux utilisateurs ayant lié leur compte Telegram",
    ],
    files: {
      created: ["supabase/functions/_shared/notify-user.ts"],
      modified: [
        "supabase/functions/admin-shop/index.ts",
        "supabase/functions/support-tickets/index.ts",
        "supabase/functions/invoice-api/index.ts",
        "supabase/functions/admin-telegram/index.ts",
        "src/components/AdminTelegramNotifications.tsx",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.13.0",
    date: "2026-04-21",
    title: "Liaison Telegram dans les Paramètres",
    changes: [
      "Section Telegram ajoutée dans la page Paramètres (sous Sécurité)",
      "Bouton désactivé avec message si l'utilisateur n'est pas sur la Mini App Telegram",
      "Liaison/déliaison du compte Telegram depuis les paramètres",
      "Un telegram_id ne peut être lié qu'à un seul compte à la fois",
    ],
    files: {
      modified: [
        "src/components/SettingsPage.tsx",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.12.0",
    date: "2026-04-21",
    title: "Suppression du grade Demo Admin",
    changes: [
      "Suppression complète du grade Demo Admin et du mode lecture seule",
      "Seul le grade Admin a accès au panel d'administration",
      "Nettoyage de tous les composants frontend (suppression isReadOnly, isDemoAdmin)",
      "Nettoyage de toutes les Edge Functions (suppression des checks Demo Admin)",
      "Grades disponibles : membre, Admin",
    ],
    files: {
      modified: [
        "src/components/AdminPanel.tsx",
        "src/components/AdminWallet.tsx",
        "src/components/AdminShop.tsx",
        "src/components/AdminUsersList.tsx",
        "src/components/AdminTools.tsx",
        "src/components/AdminWebsite.tsx",
        "src/components/AdminFAQ.tsx",
        "src/components/AdminTelegram.tsx",
        "src/components/AdminTelegramConfig.tsx",
        "src/components/AdminTelegramGroups.tsx",
        "src/components/AdminTelegramUsers.tsx",
        "src/components/AdminTelegramWelcome.tsx",
        "src/components/AdminTelegramNotifications.tsx",
        "src/components/AdminTelegramGroupDetail.tsx",
        "src/components/AdminChatManagement.tsx",
        "src/components/AdminChangelogs.tsx",
        "src/components/AdminCoupons.tsx",
        "src/components/AdminDatabase.tsx",
        "src/components/AdminOrders.tsx",
        "src/components/AdminPlugins.tsx",
        "src/components/AdminProductsSection.tsx",
        "src/components/AdminReviews.tsx",
        "src/components/AdminShipping.tsx",
        "src/components/AdminStats.tsx",
        "src/components/AdminTickets.tsx",
        "src/components/ProfileSection.tsx",
        "src/pages/FeaturesPage.tsx",
        "supabase/functions/admin-wallet/index.ts",
        "supabase/functions/admin-btcpay/index.ts",
        "supabase/functions/admin-faq/index.ts",
        "supabase/functions/admin-shop/index.ts",
        "supabase/functions/admin-stats/index.ts",
        "supabase/functions/admin-telegram/index.ts",
        "supabase/functions/admin-users/index.ts",
        "supabase/functions/admin-website/index.ts",
        "supabase/functions/group-chat/index.ts",
        "supabase/functions/plugin-api/index.ts",
        "supabase/functions/product-reviews/index.ts",
        "supabase/functions/support-tickets/index.ts",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.11.0",
    date: "2026-04-21",
    title: "Sécurisation des retraits Bitcoin",
    changes: [
      "Re-validation obligatoire du mot de passe admin avant chaque retrait",
      "Seuls les admins complets (grade Admin) peuvent retirer — Demo Admin bloqué",
      "Rate limiting sur les retraits : max 3 tentatives par 30 min",
      "Plafond de 1 BTC par transaction et fee rate limité (1-500 sat/vB)",
      "Champ mot de passe dans l'UI de confirmation de retrait",
    ],
    files: {
      modified: [
        "supabase/functions/admin-wallet/index.ts",
        "src/components/AdminWallet.tsx",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.10.0",
    date: "2026-04-21",
    title: "Retrait Bitcoin vers wallet externe",
    changes: [
      "Nouvelle fonction de retrait BTC depuis le wallet admin vers une adresse externe",
      "Collecte automatique des UTXOs et construction de transaction signée",
      "Sélection du fee rate (sat/vB) personnalisable",
      "Double confirmation avant envoi avec résumé de la transaction",
      "Diffusion automatique via Blockstream API",
      "Estimation des frais et conversion EUR en temps réel",
    ],
    files: {
      modified: [
        "supabase/functions/admin-wallet/index.ts",
        "src/components/AdminWallet.tsx",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.9.0",
    date: "2026-04-21",
    title: "Solde Bitcoin en temps réel dans Admin Wallet",
    changes: [
      "Affichage du solde total du wallet en BTC et EUR",
      "Scan automatique des 20 adresses dérivées (réception + change) via Blockstream API",
      "Taux BTC/EUR en temps réel (CoinGecko + fallback blockchain.info)",
      "Bouton de rafraîchissement du solde",
    ],
    files: {
      modified: [
        "supabase/functions/admin-wallet/index.ts",
        "src/components/AdminWallet.tsx",
        "src/data/changelogs.ts",
      ],
    },
  },
  {
    version: "2.8.0",
    date: "2026-04-20",
    title: "Système de changelogs intégré",
    changes: [
      "Ajout d'un fichier de changelogs statique dans le code (src/data/changelogs.ts)",
      "Viewer changelogs dans Admin > Outils > Changelogs",
      "Mis à jour automatiquement par l'IA à chaque modification du projet",
      "Chaque entrée inclut la liste des fichiers modifiés pour faciliter les mises à jour cross-projet",
    ],
    files: {
      created: [
        "src/data/changelogs.ts",
        "src/components/AdminChangelogs.tsx",
      ],
      modified: [
        "src/components/AdminTools.tsx",
        "src/components/AdminPanel.tsx",
        "src/components/AdminBottomNav.tsx",
      ],
    },
  },
  {
    version: "2.7.0",
    date: "2026-04-20",
    title: "Liaison compte Telegram",
    changes: [
      "Widget de liaison Telegram ↔ compte utilisateur sur la page Profil",
      "Visible uniquement depuis une Telegram Mini App",
      "Possibilité de lier/délier/remplacer le profil Telegram",
    ],
    files: {
      created: [
        "src/components/TelegramLinkWidget.tsx",
      ],
      modified: [
        "src/components/ProfileSection.tsx",
        "supabase/functions/auth-login/index.ts",
      ],
    },
  },
  {
    version: "2.6.0",
    date: "2026-04-20",
    title: "Sauvegarde Telegram & détection suppressions",
    changes: [
      "Archivage automatique des messages Telegram (texte + média chiffré)",
      "Détection et nettoyage automatique des messages supprimés sur Telegram",
      "Interface admin pour activer/désactiver l'archivage par groupe",
    ],
    files: {
      modified: [
        "supabase/functions/telegram-webhook/index.ts",
        "src/components/AdminTelegramGroupDetail.tsx",
      ],
    },
  },
];
