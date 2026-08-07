/**
 * Notifications Telegram (server-only) : utilisateur ciblé et staff d'un ticket.
 * Port des helpers edge `notify-user` / `notify-ticket-staff`.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { siteBaseUrl } from "@/lib/server/notify-admin.server";

const db = () => supabaseAdmin as any;

type Vars = Record<string, string | number | null | undefined>;

export interface NotifyButton {
  text: string;
  url: string;
}

function applyTemplate(template: string, vars: Vars, clean = false): string {
  let out = template;
  for (const [k, v] of Object.entries(vars)) {
    out = out.replace(new RegExp(`\\{${k}\\}`, "g"), v == null ? "" : String(v));
  }
  return clean ? out.replace(/\{[a-z0-9_]+\}/gi, "") : out;
}

function buildInlineKeyboard(buttons: unknown, vars: Vars): { inline_keyboard: unknown[][] } | null {
  if (!Array.isArray(buttons) || buttons.length === 0) return null;
  const rows = new Map<number, unknown[]>();
  (buttons as Array<{ text?: string; url?: string; type?: string; row?: number }>).forEach((b, i) => {
    if (!b || typeof b.text !== "string" || typeof b.url !== "string") return;
    const text = applyTemplate(b.text, vars, true).trim();
    let url = applyTemplate(b.url, vars, true).trim();
    if (!text || !url) return;
    if (url.startsWith("/")) url = `${siteBaseUrl()}${url}`;
    if (!/^https?:\/\//i.test(url)) return;
    const entry = b.type === "link" ? { text, url } : { text, web_app: { url } };
    const row = Number.isFinite(b.row as number) ? Number(b.row) : i;
    if (!rows.has(row)) rows.set(row, []);
    rows.get(row)!.push(entry);
  });
  const keyboard = Array.from(rows.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([, v]) => v)
    .filter((r) => r.length > 0);
  return keyboard.length > 0 ? { inline_keyboard: keyboard } : null;
}

/** Déchiffre le token du bot en supportant les deux schémas historiques. */
export async function decryptBotToken(encrypted: string): Promise<string | null> {
  const raw = process.env["AES_ENCRYPTION_KEY"];
  if (!raw || !encrypted) return null;

  // Schéma "iv:ciphertext" (clé = SHA-256 du secret ou hex 32 octets)
  if (encrypted.includes(":")) {
    try {
      const { decryptAES } = await import("@/lib/crypto/aes.server");
      const plain = await decryptAES(encrypted);
      if (plain && plain !== encrypted) return plain;
    } catch {
      /* fallthrough */
    }
  }

  // Schéma legacy : base64(iv || ciphertext), clé = secret tronqué/padé à 32 octets
  try {
    const keyBytes = new TextEncoder().encode(raw.slice(0, 32).padEnd(32, "0"));
    const key = await crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["decrypt"]);
    const combined = Uint8Array.from(atob(encrypted), (c) => c.charCodeAt(0));
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: combined.slice(0, 12) }, key, combined.slice(12));
    return new TextDecoder().decode(plain);
  } catch {
    return null;
  }
}

async function getMainBotToken(): Promise<string | null> {
  const { data: cfg } = await db().from("telegram_config").select("bot_token_encrypted").eq("id", 1).maybeSingle();
  if (!cfg?.bot_token_encrypted) return null;
  return await decryptBotToken(cfg.bot_token_encrypted);
}

async function sendMessage(botToken: string, payload: Record<string, unknown>) {
  try {
    await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  } catch (e) {
    console.error("telegram sendMessage error:", e);
  }
}

/** Notifie un utilisateur ayant lié son compte Telegram. */
export async function notifyUser(
  userId: string,
  eventKey: string,
  vars: Vars,
  miniAppButton?: NotifyButton,
): Promise<void> {
  try {
    const { data: notif } = await db()
      .from("telegram_user_notifications")
      .select("message_template, is_enabled, buttons")
      .eq("event_key", eventKey)
      .maybeSingle();
    if (!notif || !notif.is_enabled || !notif.message_template?.trim()) return;

    const { data: user } = await db().from("app_users").select("telegram_id").eq("id", userId).maybeSingle();
    if (!user?.telegram_id) return;

    const botToken = await getMainBotToken();
    if (!botToken) return;

    const payload: Record<string, unknown> = {
      chat_id: user.telegram_id,
      text: applyTemplate(notif.message_template, vars),
      parse_mode: "HTML",
      disable_web_page_preview: true,
    };
    const configured = buildInlineKeyboard(notif.buttons, vars);
    if (configured) payload.reply_markup = configured;
    else if (miniAppButton?.text && miniAppButton?.url) {
      payload.reply_markup = { inline_keyboard: [[{ text: miniAppButton.text, web_app: { url: miniAppButton.url } }]] };
    }
    await sendMessage(botToken, payload);
  } catch (err) {
    console.error("notifyUser error:", err);
  }
}

/** Notifie tous les admins + les participants support d'un ticket. */
export async function notifyTicketStaff(
  eventKey: string,
  ticketId: string,
  vars: Vars,
  button?: NotifyButton,
  excludeUserIds: string[] = [],
  supportButton?: NotifyButton,
): Promise<void> {
  try {
    const { data: notif } = await db()
      .from("telegram_admin_notifications")
      .select("message_template, is_enabled, buttons")
      .eq("event_key", eventKey)
      .maybeSingle();
    if (!notif || !notif.is_enabled || !notif.message_template?.trim()) return;

    const { data: admins } = await db()
      .from("app_users")
      .select("id, telegram_id")
      .eq("grade", "Admin")
      .not("telegram_id", "is", null);

    const { data: participants } = await db()
      .from("ticket_participants")
      .select("user_id")
      .eq("ticket_id", ticketId);

    const participantIds = (participants || []).map((p: any) => p.user_id);
    let supportUsers: any[] = [];
    if (participantIds.length > 0) {
      const { data } = await db()
        .from("app_users")
        .select("id, telegram_id")
        .in("id", participantIds)
        .not("telegram_id", "is", null);
      supportUsers = data || [];
    }

    const excluded = new Set(excludeUserIds.filter(Boolean));
    const adminIds = new Set((admins || []).map((a: any) => a.id));
    const targets = new Map<string, { btn?: NotifyButton; isAdmin: boolean }>();
    for (const u of [...(admins || []), ...supportUsers]) {
      if (excluded.has(u.id) || !u.telegram_id) continue;
      const chatId = String(u.telegram_id);
      const isAdmin = adminIds.has(u.id);
      const btn = isAdmin ? button : supportButton || button;
      if (!targets.has(chatId) || isAdmin) targets.set(chatId, { btn, isAdmin });
    }
    if (targets.size === 0) return;

    const botToken = await getMainBotToken();
    if (!botToken) return;

    const text = applyTemplate(notif.message_template, vars);
    await Promise.all(
      Array.from(targets.entries()).map(async ([chatId, { btn, isAdmin }]) => {
        const payload: Record<string, unknown> = {
          chat_id: chatId,
          text,
          parse_mode: "HTML",
          disable_web_page_preview: true,
        };
        const configured = isAdmin ? buildInlineKeyboard(notif.buttons, vars) : null;
        if (configured) payload.reply_markup = configured;
        else if (btn?.text && btn?.url) {
          payload.reply_markup = { inline_keyboard: [[{ text: btn.text, web_app: { url: btn.url } }]] };
        }
        await sendMessage(botToken, payload);
      }),
    );
  } catch (err) {
    console.error("notifyTicketStaff error:", err);
  }
}
