// Server-only. Contrat de données exposé au panel.
// Le panel envoie des instructions ; rien n'est exécuté si ce n'est pas déclaré ici.
// Les noms de tables/colonnes ci-dessous correspondent au schéma réel de cette installation.

export type ResourceDef = {
  /** Table réelle dans cette base. */
  table: string;
  /** Colonnes lisibles par le panel (aucune autre ne sera renvoyée). */
  readable: string[];
  /** Colonnes modifiables par le panel (jamais id, mot de passe, seed…). */
  writable: string[];
  /** Colonnes numériques autorisées à l'incrément. */
  incrementable?: string[];
  /** Colonne utilisée par la recherche libre du panel (compat 3.0.0). */
  searchColumn?: string;
  /** Colonnes utilisables par la recherche libre (OU logique). */
  searchColumns?: string[];
  /** Autorise la suppression ciblée (toujours avec filtre). */
  deletable?: boolean;
  /** Colonnes stockées chiffrées dans cette base. */
  encrypted?: string[];
};

export const RESOURCES: Record<string, ResourceDef> = {
  users: {
    table: "app_users",
    readable: [
      "id",
      "username",
      "balance_eur",
      "points_balance",
      "is_banned",
      "ban_reason",
      "ban_until",
      "banned_at",
      "grade",
      "grades",
      "is_verified",
      "telegram_id",
      "referral_code",
      "last_ip",
      "last_ip_at",
      "last_user_agent",
      "created_at",
    ],
    writable: [
      "is_banned",
      "ban_reason",
      "ban_until",
      "banned_at",
      "grade",
      "grades",
      "balance_eur",
      "points_balance",
    ],
    incrementable: ["balance_eur", "points_balance"],
    searchColumn: "username",
    searchColumns: ["username"],
    deletable: true,
    encrypted: ["last_ip", "last_user_agent"],
  },

  // Historique de sessions / empreintes (lecture seule)
  sessions: {
    table: "user_session_history",
    readable: [
      "id",
      "subject_key",
      "user_id",
      "telegram_chat_id",
      "ip_encrypted",
      "user_agent_encrypted",
      "first_seen_at",
      "last_seen_at",
      "seen_count",
      "visitor_uid",
      "fp_combined_hash",
      "device_hash",
    ],
    writable: [],
    encrypted: ["ip_encrypted", "user_agent_encrypted"],
  },

  // Jetons de session : suppression ciblée pour révoquer un accès
  session_tokens: {
    table: "session_tokens",
    readable: ["id", "user_id", "expires_at", "created_at"],
    writable: [],
    deletable: true,
  },

  // Comptes Telegram
  telegram_users: {
    table: "telegram_interactions",
    readable: [
      "id",
      "chat_id",
      "username",
      "first_name",
      "last_name",
      "language_code",
      "message_count",
      "first_seen_at",
      "last_seen_at",
      "last_ip",
      "last_user_agent",
      "is_banned",
      "ban_reason",
      "ban_until",
      "banned_at",
    ],
    writable: ["is_banned", "ban_reason", "ban_until", "banned_at"],
    searchColumns: ["username", "first_name", "last_name"],
    encrypted: [
      "username",
      "first_name",
      "last_name",
      "language_code",
      "last_ip",
      "last_user_agent",
    ],
  },

  // Comptes Discord vérifiés
  discord_users: {
    table: "discord_verified_users",
    readable: [
      "id",
      "discord_id",
      "discord_username",
      "discord_global_name",
      "avatar",
      "email",
      "app_user_id",
      "first_verified_at",
      "last_verified_at",
      "last_ip",
      "last_user_agent",
      "last_country",
      "is_banned",
      "ban_reason",
      "ban_until",
      "banned_at",
    ],
    writable: ["is_banned", "ban_reason", "ban_until", "banned_at"],
    searchColumns: ["discord_username", "discord_global_name", "discord_id"],
    encrypted: ["last_ip", "last_user_agent"],
  },

  products: {
    table: "products",
    readable: [
      "id",
      "name",
      "price",
      "is_active",
      "is_pinned",
      "category_id",
      "subcategory_id",
      "product_type",
      "sort_order",
      "created_at",
    ],
    writable: [
      "name",
      "price",
      "is_active",
      "is_pinned",
      "category_id",
      "subcategory_id",
      "product_type",
      "sort_order",
    ],
    incrementable: ["price", "sort_order"],
    searchColumn: "name",
  },

  orders: {
    table: "orders",
    readable: ["id", "user_id", "total", "status", "payment_method", "archived_at", "created_at"],
    writable: ["status", "archived_at"],
    searchColumn: "status",
  },

  tickets: {
    table: "support_tickets",
    readable: ["id", "user_id", "order_id", "status", "archived_at", "created_at", "updated_at"],
    writable: ["status", "archived_at", "updated_at"],
    searchColumn: "status",
  },
};

/* ---------------- Chiffrement local (méthode réelle de cette app) --------- */
// La clé (AES_ENCRYPTION_KEY) ne quitte JAMAIS cette application.
// Format local : "ivBase64:ciphertextBase64" (AES-256-GCM).

export async function decryptField(value: unknown): Promise<string | null> {
  const v = typeof value === "string" ? value.trim() : "";
  if (!v) return null;
  if (!v.includes(":")) return v; // valeur déjà lisible
  try {
    const { decryptAES } = await import("@/lib/crypto/aes.server");
    const plain = (await decryptAES(v)).trim();
    // decryptAES renvoie l'entrée telle quelle en cas d'échec : on ne fuite rien.
    if (!plain || plain === v) return null;
    return plain;
  } catch {
    return null;
  }
}

export async function encryptField(value: unknown): Promise<string | null> {
  const v = typeof value === "string" ? value : value == null ? "" : String(value);
  if (!v) return null;
  const { encryptAES } = await import("@/lib/crypto/aes.server");
  return encryptAES(v);
}
