export interface ChangelogEntry {
  version: string;
  date: string;
  title: string;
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
