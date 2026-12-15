/**
 * 4.148.0 — Identité d'un bot ciblé par un bouton « bot » de la vérification d'abonnement.
 *
 * Clés : "main" (bot principal), "backup" (bot de secours), "announcements" (bot Annonces),
 * "support" (bot support global), "support:<uuid du profil>" (bot propre à un profil
 * secrétariat). Chaque clé est reconnue EXACTEMENT : une clé inconnue n'est jamais
 * rabattue sur un autre bot (avant 4.148.0, tout ce qui n'était pas « secours » devenait
 * le bot principal).
 */
export type BotKey = "main" | "backup" | "announcements" | "support" | `support:${string}`;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BACKUP = ["backup", "secours", "secondary", "second", "backup_bot", "bot_backup"];
const MAIN = ["main", "principal", "primary", "first", "main_bot", "bot_main"];
const ANNOUNCEMENTS = ["announcements", "announcement", "annonces", "annonce", "announcements_bot", "bot_announcements"];
const SUPPORT = ["support", "support_bot", "bot_support"];

/** Clé exacte, ou null si la valeur ne désigne aucun bot connu. */
export function parseBotKey(value: unknown): BotKey | null {
  const v = String(value ?? "").trim().toLowerCase();
  if (!v) return null;
  if (BACKUP.includes(v)) return "backup";
  if (MAIN.includes(v)) return "main";
  if (ANNOUNCEMENTS.includes(v)) return "announcements";
  if (SUPPORT.includes(v)) return "support";
  const m = /^support:(.+)$/.exec(v);
  if (m && UUID.test(m[1]!)) return `support:${m[1]!.toLowerCase()}`;
  return null;
}

/** Profil secrétariat d'une clé « support:<uuid> ». */
export function supportProfileId(key: string): string | null {
  const m = /^support:(.+)$/.exec(key);
  return m && UUID.test(m[1]!) ? m[1]! : null;
}

/** Libellé par défaut d'un bot (bouton sans texte, liste du panel). */
export function botKeyLabel(key: string, profileName?: string | null): string {
  if (key === "backup") return "Bot de secours";
  if (key === "announcements") return "Bot Annonces";
  if (key === "support") return "Bot support";
  if (key.startsWith("support:")) return profileName ? `Bot support · ${profileName}` : "Bot support (profil)";
  return "Bot principal";
}
