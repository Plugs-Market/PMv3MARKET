// Groupes Telegram approuvés par la boutique (kit 4.150.0, audit de sécurité F2 / F4 / F8 / F12).
//
// Le bot peut être ajouté à n'importe quel groupe : être administrateur d'un groupe ne prouve
// donc rien vis-à-vis de la boutique (un inconnu crée son groupe, y ajoute le bot et en est le
// créateur). Les commandes qui agissent sur la boutique (!giftpoints, !ban, !unban, !user, …)
// ne sont donc acceptées que dans un groupe APPROUVÉ :
//   - approuvé depuis le panel (Canaux & Groupes), ou
//   - approuvé automatiquement quand un administrateur de la BOUTIQUE (app_users.grade = Admin,
//     compte Telegram relié) y tape une de ces commandes.
// Les groupes connus avant cette version ont été approuvés par la migration 0057.

/** Commandes de groupe qui touchent aux données ou au solde de la boutique. */
export const SHOP_GROUP_COMMANDS = new Set([
  "giftpoints", "ban", "unban", "mute", "unmute", "purge", "adminadd", "admindel",
  "pin", "unpin", "unpinall", "setmessage", "getmessage", "user",
]);

/** Nom de la commande « !xxx » d'un texte (sans @bot), en minuscules, ou null. */
export function groupCommandName(text: string): string | null {
  const m = String(text || "").trim().match(/^!([a-zA-Z]+)(?:@[\w_]+)?(?:\s|$)/);
  return m ? m[1].toLowerCase() : null;
}

/** Le compte Telegram est-il relié à un administrateur de la boutique ? */
export async function isShopAdminTelegram(supabase: any, telegramId: number): Promise<boolean> {
  if (!telegramId) return false;
  try {
    const { data } = await supabase
      .from("app_users")
      .select("id")
      .eq("grade", "Admin")
      .eq("telegram_id", String(telegramId))
      .limit(1);
    return Array.isArray(data) && data.length > 0;
  } catch {
    return false;
  }
}

/**
 * Le groupe est-il approuvé par la boutique ? Un administrateur de la boutique qui y tape
 * une commande l'approuve. Colonne absente (migration pas encore passée) = refus.
 */
export async function ensureShopGroupTrusted(
  supabase: any,
  chatId: number,
  senderId: number,
): Promise<boolean> {
  let approved = false;
  try {
    const { data, error } = await supabase
      .from("telegram_groups")
      .select("shop_approved")
      .eq("chat_id", chatId)
      .maybeSingle();
    if (!error) approved = data?.shop_approved === true;
  } catch { /* refus par défaut */ }
  if (approved) return true;
  if (!(await isShopAdminTelegram(supabase, senderId))) return false;
  try {
    await supabase.from("telegram_groups").update({ shop_approved: true }).eq("chat_id", chatId);
  } catch { /* la commande passe quand même : l'expéditeur est administrateur de la boutique */ }
  return true;
}
