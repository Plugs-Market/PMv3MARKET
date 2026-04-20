export interface ChangelogEntry {
  version: string;
  date: string;
  title: string;
  changes: string[];
}

/**
 * Changelog statique du projet — mis à jour automatiquement par l'IA.
 * Chaque remix hérite de ce fichier et peut voir les nouveautés.
 * Les entrées sont classées de la plus récente à la plus ancienne.
 */
export const changelogs: ChangelogEntry[] = [
  {
    version: "2.8.0",
    date: "2026-04-20",
    title: "Système de changelogs intégré",
    changes: [
      "Ajout d'un fichier de changelogs statique dans le code (src/data/changelogs.ts)",
      "Viewer changelogs dans Admin > Outils > Changelogs",
      "Mis à jour automatiquement par l'IA à chaque modification du projet",
    ],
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
  },
];
