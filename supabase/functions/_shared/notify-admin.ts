// Helper partagé pour envoyer une notification Telegram à l'admin principal.
// Lecture: telegram_admin_notifications (event_key) + app_users (Admin avec telegram_id) + telegram_config.
// Si désactivée, ou si pas d'admin avec telegram_id lié, no-op silencieux.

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

export interface NotifyAdminButton {
  text: string;
  url: string;
}

export async function notifyAdmin(
  supabase: ReturnType<typeof createClient>,
  eventKey: string,
  vars: Record<string, string | number | null | undefined>,
  miniAppButton?: NotifyAdminButton,
): Promise<void> {
  try {
    const { data: notif } = await supabase
      .from("telegram_admin_notifications")
      .select("message_template, is_enabled, buttons")
      .eq("event_key", eventKey)
      .maybeSingle();

    if (!notif || !notif.is_enabled || !notif.message_template?.trim()) return;

    const { data: admin } = await supabase
      .from("app_users")
      .select("telegram_id")
      .eq("grade", "Admin")
      .not("telegram_id", "is", null)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();

    if (!admin?.telegram_id) return;

    const { data: cfg } = await supabase
      .from("telegram_config")
      .select("bot_token_encrypted")
      .eq("id", 1)
      .maybeSingle();

    if (!cfg?.bot_token_encrypted) return;

    const botToken = await decryptToken(cfg.bot_token_encrypted);
    const text = applyTemplate(notif.message_template, vars);

    const body: Record<string, unknown> = {
      chat_id: admin.telegram_id,
      text,
      parse_mode: "HTML",
      disable_web_page_preview: true,
    };
    const configured = buildInlineKeyboard((notif as any).buttons, vars);
    if (configured) {
      body.reply_markup = configured;
    } else if (miniAppButton?.text && miniAppButton?.url) {
      body.reply_markup = {
        inline_keyboard: [[{ text: miniAppButton.text, web_app: { url: miniAppButton.url } }]],
      };
    }

    await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch (err) {
    console.error("notifyAdmin error:", err);
  }
}
