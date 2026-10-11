/**
 * Enregistre l'autorisation « le bot peut m'écrire » donnée dans la Mini App.
 * Le bot est déduit de la signature initData (jamais choisi par le client).
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { verifyTelegramInitData } from "@/lib/server/telegram-verify.server";
import { tryDecryptTelegramToken } from "@/lib/server/telegram-token-crypto.server";

const BOTS = [
  { kind: "main", col: "bot_token_encrypted", flag: "used_main_bot" },
  { kind: "backup", col: "backup_bot_token_encrypted", flag: "used_backup_bot" },
  { kind: "announcements", col: "announcements_token", flag: "used_announcements_bot" },
] as const;

export async function markWriteAccess(initData: string): Promise<{ ok: boolean; bot?: string }> {
  if (!initData) return { ok: false };
  const db = supabaseAdmin as any;
  const { data: cfg } = await db
    .from("telegram_config")
    .select("bot_token_encrypted, backup_bot_token_encrypted, announcements_token")
    .eq("id", 1)
    .maybeSingle();
  for (const b of BOTS) {
    const enc = cfg?.[b.col];
    if (!enc) continue;
    const token = await tryDecryptTelegramToken(enc);
    if (!token) continue;
    const user = await verifyTelegramInitData(initData, [token]);
    if (!user) continue;
    const { data: existing } = await db
      .from("telegram_interactions")
      .select("chat_id")
      .eq("chat_id", user.id)
      .maybeSingle();
    if (existing) {
      await db.from("telegram_interactions").update({ [b.flag]: true }).eq("chat_id", user.id);
    } else {
      await db.from("telegram_interactions").insert({
        chat_id: user.id,
        username: user.username ?? null,
        first_name: user.first_name ?? null,
        [b.flag]: true,
      });
    }
    return { ok: true, bot: b.kind };
  }
  return { ok: false };
}
