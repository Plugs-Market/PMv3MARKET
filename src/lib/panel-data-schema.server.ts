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
  /**
   * Table à ligne unique (ex. site_settings, id entier = 1) : les filtres
   * envoyés par le panel sont ignorés et la vraie ligne est toujours ciblée.
   */
  singleton?: boolean;
  /** Colonnes stockées chiffrées dans cette base. */
  encrypted?: string[];
  /**
   * Complète les colonnes obligatoires absentes à l'insertion (ex. slug).
   * Exécuté côté application uniquement : les valeurs produites ne passent
   * pas par la liste blanche `writable`.
   */
  defaults?: (values: Record<string, unknown>) => Promise<Record<string, unknown>>;
};

/** Slug URL-safe dérivé d'un libellé, avec repli aléatoire. */
export function slugify(input: unknown): string {
  const base = String(input ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return base || "pack-" + Math.random().toString(36).slice(2, 8);
}

/** Slug unique pour une table donnée (suffixe -2, -3, … si déjà pris). */
async function uniqueSlug(table: string, name: unknown): Promise<string> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const base = slugify(name);
  for (let i = 0; i < 20; i++) {
    const candidate = i === 0 ? base : `${base}-${i + 1}`;
    const { data } = await ((supabaseAdmin as any).from(table) as any)
      .select("id")
      .eq("slug", candidate)
      .maybeSingle();
    if (!data) return candidate;
  }
  return `${base}-${Math.random().toString(36).slice(2, 6)}`;
}

const packDefaults = (table: string) => async (values: Record<string, unknown>) => {
  const slug = String(values["slug"] ?? "").trim();
  return slug ? { slug: slugify(slug) } : { slug: await uniqueSlug(table, values["name"]) };
};

export const RESOURCES: Record<string, ResourceDef> = {
  // Paniers envoyés par bouton de contact externe (MEET-UP / LIVRAISON)
  contact_carts: {
    table: "contact_cart_requests",
    readable: [
      "id",
      "user_id",
      "username",
      "is_guest",
      "source",
      "telegram_id",
      "telegram_username",
      "telegram_first_name",
      "telegram_last_name",
      "contact_label",
      "contact_platform",
      "contact_url",
      "total",
      "items_count",
      "form_data",
      "message",
      "status",
      "archived_at",
      "created_at",
      "updated_at",
    ],
    writable: ["status", "archived_at"],
    searchColumn: "username",
    searchColumns: ["username", "telegram_username", "contact_label"],
    deletable: true,
  },

  contact_cart_items: {
    table: "contact_cart_request_items",
    readable: [
      "id",
      "request_id",
      "product_id",
      "product_name",
      "variant_id",
      "variant_label",
      "product_type",
      "category_name",
      "quantity",
      "price",
      "created_at",
    ],
    writable: [],
    searchColumn: "product_name",
  },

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
      // 4.146.9 — empreinte SHA-256 de l'IP (sans clé) : recherche exacte par IP
      // depuis le panel, même pour les sessions chiffrées avec une ancienne clé.
      "ip_hash",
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
      "source",
      "device_encrypted",
      "hardware_hash",
      "shared_hw_index",
      "shared_model_index",
      "shared_ip_index",
    ],
    writable: [],
    encrypted: ["ip_encrypted", "user_agent_encrypted", "device_encrypted"],
  },

  // 4.99.0 — ouvertures de session (lecture seule)
  session_events: {
    table: "user_session_events",
    readable: ["id", "session_id", "source", "created_at"],
    writable: [],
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
      "bot_source",
      "used_main_bot",
      "used_backup_bot",
      "referral_code",
      "referred_by_chat_id",
      "referred_by_user_id",
    ],
    writable: ["chat_id", "is_banned", "ban_reason", "ban_until", "banned_at"],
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

  // --- Parrainages (nouveau en 3.2.0) --------------------------------------
  referral_tiers: {
    table: "referral_tiers",
    readable: [
      "id",
      "label",
      "min_referrals",
      "icon",
      "sort_order",
      "points_reward",
      "created_at",
      "updated_at",
    ],
    writable: ["label", "min_referrals", "icon", "sort_order", "points_reward"],
    searchColumns: ["label"],
    deletable: true,
  },

  referral_links: {
    table: "telegram_interactions",
    readable: [
      "id",
      "chat_id",
      "username",
      "first_name",
      "last_name",
      "referral_code",
      "referred_by_chat_id",
      "referred_by_user_id",
      "first_seen_at",
      "last_seen_at",
    ],
    writable: [],
    searchColumns: ["username", "first_name", "last_name", "referral_code"],
    encrypted: ["username", "first_name", "last_name"],
  },

  referral_users: {
    table: "app_users",
    readable: [
      "id",
      "username",
      "avatar_url",
      "referral_code",
      "referral_points_claimed",
      "points_balance",
      "telegram_id",
      "referred_by_user_id",
      "referred_by_chat_id",
    ],
    writable: [],
    searchColumns: ["username", "referral_code"],
  },

  // Palettes de couleurs du site (Website / Thème)
  theme_palettes: {
    table: "theme_palettes",
    readable: [
      "id",
      "name",
      "is_default",
      "is_builtin",
      "background",
      "foreground",
      "primary_color",
      "primary_foreground",
      "secondary",
      "accent",
      "muted",
      "muted_foreground",
      "border",
      "card",
      "card_foreground",
      "popover",
      "popover_foreground",
      "destructive",
      "destructive_foreground",
      "glow_violet",
      "glow_blue",
      "gradient_from",
      "gradient_to",
      "created_at",
      "updated_at",
    ],
    writable: [
      "name",
      "is_default",
      "background",
      "foreground",
      "primary_color",
      "primary_foreground",
      "secondary",
      "accent",
      "muted",
      "muted_foreground",
      "border",
      "card",
      "card_foreground",
      "popover",
      "popover_foreground",
      "destructive",
      "destructive_foreground",
      "glow_violet",
      "glow_blue",
      "gradient_from",
      "gradient_to",
    ],
    searchColumns: ["name"],
    deletable: true,
  },

  referral_cashback: {
    table: "referral_cashback_credits",
    readable: ["id", "amount_eur", "buyer_user_id", "referrer_user_id", "order_id", "created_at"],
    writable: [],
  },

  // Liens sociaux affichés sur le site public (Website / Liens sociaux)
  social_links: {
    table: "social_links",
    readable: [
      "id",
      "title",
      "url",
      "description",
      "icon_url",
      "sort_order",
      "is_active",
      "created_at",
    ],
    writable: ["title", "url", "description", "icon_url", "sort_order", "is_active"],
    searchColumns: ["title", "url", "description"],
    deletable: true,
  },

  // Bibliothèque d'icônes réutilisables pour les liens sociaux
  social_icon_presets: {
    table: "social_icon_presets",
    readable: ["id", "label", "icon_url", "created_at"],
    writable: ["label", "icon_url"],
    searchColumns: ["label"],
    deletable: true,
  },

  // Questions/réponses affichées sur le site public (Infos & FAQ)
  faq_items: {
    table: "faq_items",
    readable: ["id", "question", "answer", "sort_order", "created_at"],
    writable: ["question", "answer", "sort_order"],
    searchColumns: ["question", "answer"],
    deletable: true,
  },

  // Packs de stickers (Website / Stickers & Emojis)
  sticker_packs: {
    table: "sticker_packs",
    readable: ["id", "name", "slug", "cover_url", "position", "is_active", "created_at", "updated_at"],
    writable: ["name", "slug", "cover_url", "position", "is_active"],
    searchColumns: ["name", "slug"],
    deletable: true,
    // `slug` est NOT NULL en base : généré ici si le panel ne l'envoie pas.
    defaults: packDefaults("sticker_packs"),
  },

  // Stickers d'un pack
  stickers: {
    table: "stickers",
    readable: ["id", "pack_id", "image_url", "emoji", "position", "created_at"],
    writable: ["pack_id", "image_url", "emoji", "position"],
    searchColumns: ["emoji"],
    deletable: true,
  },

  // Packs d'emojis personnalisés
  emoji_packs: {
    table: "custom_emoji_packs",
    readable: ["id", "name", "slug", "position", "is_active", "created_at", "updated_at"],
    writable: ["name", "slug", "position", "is_active"],
    searchColumns: ["name", "slug"],
    deletable: true,
    defaults: packDefaults("custom_emoji_packs"),
  },

  // Emojis personnalisés (shortcode :nom:)
  emojis: {
    table: "custom_emojis",
    readable: ["id", "pack_id", "shortcode", "image_url", "position", "created_at"],
    writable: ["pack_id", "shortcode", "image_url", "position"],
    searchColumns: ["shortcode"],
    deletable: true,
  },

  // --- Website / Page Builder (nouveau en 4.9.0) ---------------------------
  custom_pages: {
    table: "custom_pages",
    readable: [
      "id",
      "slug",
      "title",
      "description",
      "blocks",
      "is_published",
      "show_in_nav",
      "sort_order",
      "created_at",
      "updated_at",
    ],
    writable: ["slug", "title", "description", "blocks", "is_published", "show_in_nav", "sort_order"],
    searchColumns: ["title", "slug"],
    deletable: true,
  },

  nav_menus: {
    table: "nav_menus",
    readable: ["id", "name", "items", "is_default", "sort_order", "created_at", "updated_at"],
    writable: ["name", "items", "is_default", "sort_order"],
    searchColumns: ["name"],
    deletable: true,
  },

  site_home: {
    table: "site_settings",
    singleton: true,
    readable: [
      "id",
      "home_page_blocks",
      "home_announcements",
      "announcement_bg_color",
      "announcement_text_color",
    ],
    writable: [
      "home_page_blocks",
      "home_announcements",
      "announcement_bg_color",
      "announcement_text_color",
    ],
  },

  // Noms/descriptions chiffrés en base : déchiffrés à la lecture par le pont.
  // `icon_url` est un champ calculé (icon sinon image_url) ajouté par le moteur.
  categories: {
    table: "categories",
    readable: ["id", "name", "description", "icon", "image_url", "sort_order"],
    writable: [],
    searchColumns: [],
    encrypted: ["name", "description"],
  },
};

/* ---------------- Chiffrement local (méthode réelle de cette app) --------- */
// La clé (AES_ENCRYPTION_KEY) ne quitte JAMAIS cette application.
// Deux formats coexistent : "ivBase64:ciphertextBase64" (aes.server)
// et le Base64 compact iv[12] + ciphertext + tag (Telegram / sessions).

const B64 = /^[A-Za-z0-9+/]{24,}={0,2}$/;
let compactKeyPromise: Promise<CryptoKey | null> | null = null;

async function compactFieldKey(): Promise<CryptoKey | null> {
  if (!compactKeyPromise) {
    compactKeyPromise = (async () => {
      const raw = process.env["AES_ENCRYPTION_KEY"] || "";
      if (!raw) return null;
      const bytes = new TextEncoder().encode(raw.slice(0, 32).padEnd(32, "0"));
      return crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["encrypt", "decrypt"]);
    })().catch(() => null);
  }
  return compactKeyPromise;
}

export async function decryptField(value: unknown): Promise<string | null> {
  const v = typeof value === "string" ? value.trim() : "";
  if (!v) return null;
  if (v.includes(":")) {
    try {
      const { decryptAES } = await import("@/lib/crypto/aes.server");
      const plain = (await decryptAES(v)).trim();
      return plain && plain !== v ? plain : null;
    } catch {
      return null;
    }
  }
  // Valeur déjà lisible (pseudo, IP, UA…) : on la laisse telle quelle.
  if (!B64.test(v) || v.length < 32) return v;
  const key = await compactFieldKey();
  if (!key) return null;
  try {
    const bytes = Uint8Array.from(atob(v), (c) => c.charCodeAt(0));
    if (bytes.length <= 28) return null;
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: bytes.slice(0, 12) },
      key,
      bytes.slice(12),
    );
    return new TextDecoder().decode(plain).trim() || null;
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
