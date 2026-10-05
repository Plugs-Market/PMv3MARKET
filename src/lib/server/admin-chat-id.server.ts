/**
 * Source unique de l'ID Telegram de l'admin (4.113.0).
 * Relu à CHAQUE envoi, sans cache mémoire. Priorité :
 *   1. réglage enregistré par le panel (ligne du bot, colonnes alias) ;
 *   2. Telegram du compte Admin principal (secours historique) ;
 *   3. variable d'environnement, en tout dernier recours.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";

export const TELEGRAM_BOT_TABLE = "telegram_config";

export const ADMIN_CHAT_ID_COLUMNS = [
  "admin_chat_id",
  "admin_telegram_id",
  "telegram_admin_id",
  "admin_id",
  "admin_user_id",
  "owner_chat_id",
  "notification_chat_id",
] as const;

const clean = (v: unknown): string => {
  if (v === null || v === undefined) return "";
  const s = String(v).trim();
  return /^-?\d+$/.test(s) ? s : "";
};

export async function getAdminChatId(): Promise<string | null> {
  const db = supabaseAdmin as any;
  try {
    const { data: row } = await db.from(TELEGRAM_BOT_TABLE).select("*").eq("id", 1).maybeSingle();
    for (const col of ADMIN_CHAT_ID_COLUMNS) {
      const v = clean(row?.[col]);
      if (v) return v;
    }
  } catch { /* on passe au secours */ }
  try {
    const { data } = await db
      .from("app_users")
      .select("telegram_id")
      .eq("grade", "Admin")
      .not("telegram_id", "is", null)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();
    const v = clean(data?.telegram_id);
    if (v) return v;
  } catch { /* on passe au dernier recours */ }
  const env = clean(process.env["ADMIN_CHAT_ID"]) || clean(process.env["TELEGRAM_ADMIN_ID"]);
  return env || null;
}
