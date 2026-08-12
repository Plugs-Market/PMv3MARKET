/**
 * Export / import de la base (portage fidèle de l'edge function `admin-database`).
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { requireAdmin } from "@/lib/server/session.server";

const EXPORTABLE_TABLES = [
  "site_settings","categories","subcategories","farms","products","product_categories",
  "product_subcategories","product_variants","shipping_methods","category_shipping_methods",
  "faq_items","app_users","orders","order_items","order_shipping_fields","cart_items",
  "coupons","coupon_uses","invoices","session_tokens","support_tickets","ticket_messages",
  "product_reviews","bitcoin_wallet","telegram_config","telegram_welcome",
  "telegram_groups","telegram_interactions","telegram_captcha","plugins","plugin_api_keys",
  "plugin_webhooks","plugin_webhook_logs","rate_limits","social_links",
];

const importOrder = [
  "site_settings","categories","subcategories","farms","shipping_methods",
  "category_shipping_methods","products","product_categories","product_subcategories",
  "product_variants","faq_items","app_users","session_tokens","cart_items","orders",
  "order_items","order_shipping_fields","coupons","coupon_uses","invoices",
  "support_tickets","ticket_messages","product_reviews","bitcoin_wallet",
  "telegram_config","telegram_welcome","telegram_groups","telegram_interactions",
  "telegram_captcha","plugins","plugin_api_keys","plugin_webhooks","plugin_webhook_logs",
  "rate_limits","social_links",
];

async function handleExportDB(supabase: any) {
  const dump: Record<string, any[]> = {};
  for (const table of EXPORTABLE_TABLES) {
    const { data: rows, error } = await supabase.from(table).select("*");
    if (error) {
      console.error(`Export error on ${table}:`, error.message);
      dump[table] = [];
    } else {
      dump[table] = rows || [];
    }
  }
  return { success: true, data: dump, exported_at: new Date().toISOString() };
}

async function handleImportDB(supabase: any, data: any) {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return { success: false, error: "Données invalides" };
  }
  const results: Record<string, { deleted: number; inserted: number; error?: string }> = {};
  for (const table of [...importOrder].reverse()) {
    if (!data[table]) continue;
    const { error } = await supabase
      .from(table)
      .delete()
      .neq("id", "00000000-0000-0000-0000-000000000000");
    if (error) {
      const { error: err2 } = await supabase.from(table).delete().gte("id", 0);
      if (err2) console.error(`Delete error on ${table}:`, err2.message);
    }
  }
  for (const table of importOrder) {
    const rows = data[table];
    if (!rows || !Array.isArray(rows) || rows.length === 0) {
      results[table] = { deleted: 0, inserted: 0 };
      continue;
    }
    let inserted = 0;
    let errMsg: string | undefined;
    for (let i = 0; i < rows.length; i += 500) {
      const batch = rows.slice(i, i + 500);
      const { error } = await supabase.from(table).insert(batch);
      if (error) {
        console.error(`Insert error on ${table}:`, error.message);
        errMsg = error.message;
      } else {
        inserted += batch.length;
      }
    }
    results[table] = { deleted: rows.length, inserted, error: errMsg };
  }
  return { success: true, results };
}

export async function handleDatabaseAction(body: Record<string, any>) {
  await requireAdmin(body?.token);
  const supabase = supabaseAdmin as any;
  const action = String(body?.action || "");

  if (action === "export") return handleExportDB(supabase);
  if (action === "import") return handleImportDB(supabase, body?.data);
  return { success: false, error: "Action inconnue" };
}

/* ------------------------------------------------------------------------ */
/* Accès par tranches (utilisé par le pont de pilotage à distance).          */
/* Les appelants sont déjà authentifiés par la signature du pont.            */
/* ------------------------------------------------------------------------ */

export const DB_EXPORTABLE_TABLES = EXPORTABLE_TABLES as readonly string[];
export const DB_IMPORT_ORDER = importOrder as readonly string[];
export const DB_MAX_CHUNK = 500;

export function isExportableTable(table: unknown): table is string {
  return typeof table === "string" && EXPORTABLE_TABLES.includes(table);
}

/** Liste blanche + nombre de lignes de chaque table. */
export async function listExportableTables() {
  const supabase = supabaseAdmin as any;
  const tables: { table: string; rows: number }[] = [];
  for (const t of EXPORTABLE_TABLES) {
    const { count } = await supabase.from(t).select("id", { count: "exact", head: true });
    tables.push({ table: t, rows: count || 0 });
  }
  return { tables, import_order: DB_IMPORT_ORDER, max_chunk: DB_MAX_CHUNK };
}

/** Renvoie une tranche d'une table exportable. */
export async function exportTableChunk(table: string, offset: number, limit: number) {
  if (!isExportableTable(table)) throw new Error("table_not_allowed");
  const size = Math.max(1, Math.min(DB_MAX_CHUNK, Math.floor(limit) || DB_MAX_CHUNK));
  const from = Math.max(0, Math.floor(offset) || 0);
  const supabase = supabaseAdmin as any;
  const { data, error } = await supabase.from(table).select("*").range(from, from + size - 1);
  if (error) throw new Error(error.message);
  const rows = data || [];
  return { table, offset: from, limit: size, rows, count: rows.length, done: rows.length < size };
}

/** Purge les tables fournies, dans l'ordre inverse des dépendances. */
export async function purgeTablesForImport(tables: string[]) {
  const allowed = tables.filter(isExportableTable);
  const supabase = supabaseAdmin as any;
  const purged: string[] = [];
  for (const table of [...DB_IMPORT_ORDER].reverse()) {
    if (!allowed.includes(table)) continue;
    const { error } = await supabase.from(table).delete().neq("id", "00000000-0000-0000-0000-000000000000");
    if (error) {
      const { error: err2 } = await supabase.from(table).delete().gte("id", 0);
      if (err2) console.error(`Delete error on ${table}:`, err2.message);
    }
    purged.push(table);
  }
  return { purged };
}

/** Insère un lot de lignes dans une table exportable. */
export async function importTableChunk(table: string, rows: unknown) {
  if (!isExportableTable(table)) throw new Error("table_not_allowed");
  if (!Array.isArray(rows)) throw new Error("rows_must_be_array");
  if (rows.length === 0) return { table, inserted: 0 };
  if (rows.length > DB_MAX_CHUNK) throw new Error("chunk_too_large");
  const supabase = supabaseAdmin as any;
  const { error } = await supabase.from(table).insert(rows);
  if (error) return { table, inserted: 0, error: error.message };
  return { table, inserted: rows.length };
}

