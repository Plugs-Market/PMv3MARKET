// Envoie une notification Telegram (template admin) à TOUS les administrateurs
// ainsi qu'aux utilisateurs "support" ajoutés à un ticket.
// Lecture: telegram_admin_notifications (event_key) + app_users + telegram_config.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { buildInlineKeyboard } from "./notif-buttons.ts";

async function getAESKey(): Promise<CryptoKey> {
  const raw = Deno.env.get("AES_ENCRYPTION_KEY")!;
  const keyBytes = new TextEncoder().encode(raw.slice(0, 32).padEnd(32, "0"));
  return crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["encrypt", "decrypt"]);
}

async function decryptToken(b64: string): Promise<string> {
  const key = await getAESKey();
  const combined = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const iv = combined.slice(0, 12);
  const data = combined.slice(12);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, data);
  return new TextDecoder().decode(plain);
}

function applyTemplate(template: string, vars: Record<string, string | number | null | undefined>): string {
  let out = template;
  for (const [k, v] of Object.entries(vars)) {
    out = out.replace(new RegExp(`\\{${k}\\}`, "g"), v == null ? "" : String(v));
  }
  return out;
}

export interface StaffButton {
  text: string;
  url: string;
}

/**
 * Notifie tous les admins + les participants "support" d'un ticket.
 * @param excludeUserIds ids d'utilisateurs à ne pas notifier (ex: l'expéditeur)
 */
export async function notifyTicketStaff(
  supabase: ReturnType<typeof createClient>,
  eventKey: string,
  ticketId: string,
  vars: Record<string, string | number | null | undefined>,
  button?: StaffButton,
  excludeUserIds: string[] = [],
  supportButton?: StaffButton,
): Promise<void> {
  try {
    const { data: notif } = await supabase
      .from("telegram_admin_notifications")
      .select("message_template, is_enabled, buttons")
      .eq("event_key", eventKey)
      .maybeSingle();

    if (!notif || !notif.is_enabled || !notif.message_template?.trim()) return;

    const { data: admins } = await supabase
      .from("app_users")
      .select("id, telegram_id")
      .eq("grade", "Admin")
      .not("telegram_id", "is", null);

    const { data: participants } = await supabase
      .from("ticket_participants")
      .select("user_id")
      .eq("ticket_id", ticketId);

    const participantIds = (participants || []).map((p: any) => p.user_id);
    let supportUsers: any[] = [];
    if (participantIds.length > 0) {
      const { data } = await supabase
        .from("app_users")
        .select("id, telegram_id")
        .in("id", participantIds)
        .not("telegram_id", "is", null);
      supportUsers = data || [];
    }

    const excluded = new Set(excludeUserIds.filter(Boolean));
    const adminIds = new Set((admins || []).map((a: any) => a.id));
    // chatId -> button à utiliser (admin => panel admin, support => Mes commandes)
    const targets = new Map<string, StaffButton | undefined>();
    for (const u of [...(admins || []), ...supportUsers]) {
      if (excluded.has(u.id)) continue;
      if (!u.telegram_id) continue;
      const chatId = String(u.telegram_id);
      const isAdmin = adminIds.has(u.id);
      const btn = isAdmin ? button : (supportButton || button);
      // un admin garde toujours le bouton admin même s'il est aussi participant
      if (!targets.has(chatId) || isAdmin) targets.set(chatId, btn);
    }
    if (targets.size === 0) return;

    const { data: cfg } = await supabase
      .from("telegram_config")
      .select("bot_token_encrypted")
      .eq("id", 1)
      .maybeSingle();

    if (!cfg?.bot_token_encrypted) return;

    const botToken = await decryptToken(cfg.bot_token_encrypted);
    const text = applyTemplate(notif.message_template, vars);

    await Promise.all(
      Array.from(targets.entries()).map(async ([chatId, btn]) => {
        const payload: Record<string, unknown> = {
          chat_id: chatId,
          text,
          parse_mode: "HTML",
          disable_web_page_preview: true,
        };
        const configured = buildInlineKeyboard((notif as any).buttons, vars);
        if (configured && adminIds.has(chatId) === false && btn && supportButton && btn === supportButton) {
          // support: garde son bouton dédié
          payload.reply_markup = { inline_keyboard: [[{ text: btn.text, web_app: { url: btn.url } }]] };
        } else if (configured) {
          payload.reply_markup = configured;
        } else if (btn?.text && btn?.url) {
          payload.reply_markup = {
            inline_keyboard: [[{ text: btn.text, web_app: { url: btn.url } }]],
          };
        }
        try {
          await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          });
        } catch (e) {
          console.error("notifyTicketStaff send error:", e);
        }
      }),
    );

  } catch (err) {
    console.error("notifyTicketStaff error:", err);
  }
}
