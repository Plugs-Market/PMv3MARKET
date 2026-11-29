/**
 * Registre unique des tables sauvegardées / exportées.
 *
 * Une seule source de vérité pour :
 *  - la sauvegarde automatique Google Drive (`src/lib/backup/backup.server.ts`)
 *  - l'export / import manuel et par tranches (`src/lib/database/database-admin.server.ts`)
 *  - le pont de pilotage (actions `database.*`)
 *
 * L'ordre ci-dessous est un tri topologique des clés étrangères : les tables
 * parentes viennent avant leurs enfants, ce qui permet de rejouer un import
 * dans cet ordre (et une purge dans l'ordre inverse).
 */

/** Tables volontairement exclues : éphémères, régénérables ou risquées à restaurer. */
export const BACKUP_EXCLUDED_TABLES: readonly string[] = [
  "rate_limits",                     // limitation de débit, régénérée
  "ai_rate_limit",                   // idem
  "session_tokens",                  // jetons de session : ne jamais restaurer
  "discord_login_states",            // états OAuth temporaires
  "discord_link_intents",            // intentions de liaison temporaires
  "discord_automod_spam_seen",       // cache anti-spam
  "discord_member_snapshot",         // snapshot recalculé
  "telegram_captcha",                // captchas temporaires
  "telegram_broadcast_deliveries",   // journal de diffusion volumineux
  "schema_migrations",               // géré par la plateforme
  "automation_secrets",              // secrets propres à chaque remix
  "app_cron_config",                 // config cron propre à chaque remix
  "mcp_audit_log",                   // journal d'audit
  "plugin_webhook_logs",             // journal de webhooks
  "automation_leases",               // verrous d'automatisation temporaires
  "backup_jobs",                     // file de travail de sauvegarde
  "kit_schema_locks",                // verrous d'installation du kit
  "pmv2_blacklist_sync_bans",        // synchronisation PMV2 KEY, régénérée
  "pmv2_blacklist_sync_state",       // idem
  "pmv2_chat_ban_sync",              // idem
  "pmv2_chat_ban_sync_bans",         // idem
  "telegram_captcha_challenges",     // captchas temporaires
  "telegram_group_welcome_log",      // anti-doublon de bienvenue
  "telegram_reachability_jobs",      // tâches temporaires
  "user_session_events",             // journal de sessions
];

/** Ordre d'import (parents → enfants). Sert aussi de liste blanche d'export. */
export const BACKUP_TABLES_ORDERED: readonly string[] = [
  "admin_widget_orders", "ai_conversations", "ai_messages", "api_credentials", "app_users",
  "lottery_giveaways", "rocket_bankroll", "rocket_rounds", "telegram_saved_messages",
  "telegram_group_messages",
  "backup_history", "backup_settings", "backup_media_index", "banned_visitors", "bitcoin_wallet", "blog_categories",
  "blog_posts", "categories", "chat_bans", "chat_members", "coupons", "recharge_coupons", "custom_emoji_packs",
  "custom_emojis", "custom_pages", "discord_announcements", "discord_automod_invite_filters",
  "discord_automod_link_filters", "discord_automod_mention_filters",
  "discord_automod_spam_filters", "discord_automod_word_filters", "discord_button_actions",
  "discord_changelog_config", "discord_changelog_posts", "discord_config",
  "discord_member_event_runs", "discord_member_events_config", "discord_pending_unbans",
  "discord_product_autopost_config", "discord_product_autopost_posts", "discord_pull_jobs",
  "discord_stats_channels", "discord_ticket_panels", "discord_verification_links",
  "discord_verified_users", "discord_voice_hubs", "discord_voice_temp_channels", "eth_invoices",
  "eth_withdrawals", "ethereum_wallet", "faq_items", "farms", "group_message_reactions",
  "group_messages", "invoices", "key_delivery_dismissals", "key_packs", "litecoin_wallet",
  "ltc_invoices", "ton_wallet", "ton_invoices", "ton_withdrawals", "btcpay_settings", "btcpay_invoices", "btcpay_webhook_events", "mcp_oauth_admins", "mcp_tool_settings", "media_albums", "media_metadata",
  "meetup_order_forms", "nav_menus", "orders", "payment_methods", "paypal_ff_payment_attempts",
  "paypal_ff_settings", "paypal_ff_used_transaction_ids", "paypal_ipn_logs", "plugins",
  "points_rewards_config", "points_rewards_pending", "product_reviews", "product_variant_groups",
  "referral_cashback_credits", "referral_tiers", "reseller_api_keys", "reseller_archives",
  "reseller_sales", "reseller_sources", "seo_settings", "shipping_methods", "site_settings",
  "social_icon_presets", "social_links", "sticker_packs", "stickers", "stock_movements",
  "subcategories", "support_tickets", "telegram_admin_notifications",
  "telegram_announce_templates", "telegram_archived_messages", "telegram_broadcast_jobs",
  "telegram_chat_archives", "telegram_config", "telegram_contact_links", "telegram_groups",
  "telegram_interactions", "telegram_media_file_ids", "telegram_review_sessions",
  "telegram_secretary_profiles", "telegram_subscription_validations",
  "telegram_support_conversations", "telegram_support_messages", "telegram_user_notifications",
  "telegram_welcome", "theme_palettes", "theme_settings", "themes", "ticket_messages",
  "ticket_participants", "user_session_history", "blog_comments", "blog_post_views",
  "category_shipping_methods", "coupon_uses", "discord_announcement_runs",
  "discord_pull_job_items", "discord_ticket_buttons", "discord_tickets",
  "discord_verification_uses", "key_pack_variants", "media_album_items", "order_items",
  "order_shipping_fields", "plugin_api_keys", "plugin_webhooks", "product_stocks", "products",
  "reseller_order_forwards", "reseller_payouts", "stored_keys", "bitrefill_invoices",
  "discord_ticket_messages", "key_variant_links", "kinguin_orders", "product_categories",
  "product_subcategories", "product_variants", "stored_key_reveals", "gift_items",
  "gift_redemptions", "cart_items",
  "balance_adjustments", "telegram_point_gifts",
  "lottery_prizes", "lottery_tickets", "lottery_winners",
  "rocket_bankroll_ledger", "rocket_round_secrets", "rocket_bets", "rocket_bot_bets",
  "rocket_pending_bets",
  "contact_cart_requests", "contact_cart_request_items", "site_subdomains",
  "telegram_star_donations", "telegram_support_participants",
];

/** Liste blanche d'export (identique à l'ordre d'import). */
export const BACKUP_EXPORTABLE_TABLES: readonly string[] = BACKUP_TABLES_ORDERED;

/** Taille maximale d'une tranche d'export / import. */
export const BACKUP_MAX_CHUNK = 500;

/**
 * Colonne servant de filtre pour purger une table qui n'a pas de colonne `id`.
 * (PostgREST exige un filtre sur les suppressions.)
 */
export const BACKUP_PURGE_KEYS: Record<string, string> = {
  admin_widget_orders: "key",
  api_credentials: "provider",
  banned_visitors: "visitor_id",
  chat_members: "subject_key",
  discord_automod_link_filters: "guild_id",
  discord_automod_word_filters: "guild_id",
  discord_button_actions: "custom_id",
  discord_changelog_posts: "version",
  discord_member_events_config: "guild_id",
  discord_product_autopost_posts: "product_id",
  key_delivery_dismissals: "order_item_id",
  mcp_tool_settings: "tool_name",
  media_metadata: "bucket",
  meetup_order_forms: "product_type",
  paypal_ff_used_transaction_ids: "normalized_transaction_id",
  points_rewards_config: "rule_key",
  telegram_review_sessions: "chat_id",
};

export function backupPurgeKey(table: string): string {
  return BACKUP_PURGE_KEYS[table] || "id";
}

export function isBackupTable(table: unknown): table is string {

  return typeof table === "string" && BACKUP_TABLES_ORDERED.includes(table);
}

/**
 * Erreur Postgres indiquant qu'une table n'existe pas dans ce remix.
 * On l'ignore silencieusement au lieu de faire échouer la sauvegarde.
 */
export function isMissingTableError(error: any): boolean {
  const code = String(error?.code || "");
  const msg = String(error?.message || "").toLowerCase();
  return (
    code === "42P01" ||
    code === "PGRST205" ||
    msg.includes("does not exist") ||
    msg.includes("could not find the table")
  );
}

/**
 * Découvre les tables réellement présentes dans le schéma public et renvoie
 * celles qui ne sont ni dans le registre, ni volontairement exclues.
 * Ainsi, une table ajoutée plus tard est quand même sauvegardée.
 */
export async function discoverExtraTables(supabase: any): Promise<string[]> {
  try {
    const { data, error } = await supabase.rpc("list_public_tables");
    if (error || !Array.isArray(data)) return [];
    const known = new Set<string>([...BACKUP_TABLES_ORDERED, ...BACKUP_EXCLUDED_TABLES]);
    return data
      .map((r: any) => (typeof r === "string" ? r : r?.table_name))
      .filter((t: any): t is string => typeof t === "string" && !known.has(t))
      .sort();
  } catch {
    return [];
  }
}
