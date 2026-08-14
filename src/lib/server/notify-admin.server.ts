import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { decryptAES } from "@/lib/server/session.server";
import { getRequestOrigin } from "@/lib/server/site-origin.server";

/**
 * Base URL publique du site.
 * Priorité : origine réelle observée sur les requêtes entrantes (fonctionne
 * immédiatement après un remix) → secret NAME_DOMAINE → repli historique.
 */
export function siteBaseUrl(): string {
  const fromRequest = getRequestOrigin();
  if (fromRequest) return fromRequest;
  const raw = (process.env["NAME_DOMAINE"] || "v2.plugs-market.fr").trim();
  const host = raw.replace(/^https?:\/\//i, "").replace(/\/+$/, "");
  return `https://${host}`;
}

type Vars = Record<string, string | number | null | undefined>;

function applyVars(input: string, vars: Vars, clean = false): string {
  let out = input;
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
    const text = applyVars(b.text, vars, true).trim();
    let url = applyVars(b.url, vars, true).trim();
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

export interface NotifyAdminButton {
  text: string;
  url: string;
}

/** Notification Telegram vers l'admin principal (no-op silencieux si désactivée). */
export async function notifyAdmin(
  eventKey: string,
  vars: Vars,
  miniAppButton?: NotifyAdminButton,
): Promise<void> {
  try {
    const db = supabaseAdmin as any;
    const { data: notif } = await db
      .from("telegram_admin_notifications")
      .select("message_template, is_enabled, buttons")
      .eq("event_key", eventKey)
      .maybeSingle();
    if (!notif || !notif.is_enabled || !notif.message_template?.trim()) return;

    const { data: admin } = await db
      .from("app_users")
      .select("telegram_id")
      .eq("grade", "Admin")
      .not("telegram_id", "is", null)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();
    if (!admin?.telegram_id) return;

    const { data: cfg } = await db
      .from("telegram_config")
      .select("bot_token_encrypted")
      .eq("id", 1)
      .maybeSingle();
    if (!cfg?.bot_token_encrypted) return;

    const botToken = await decryptAES(cfg.bot_token_encrypted);
    if (!botToken) return;

    const body: Record<string, unknown> = {
      chat_id: admin.telegram_id,
      text: applyVars(notif.message_template, vars),
      parse_mode: "HTML",
      disable_web_page_preview: true,
    };
    const configured = buildInlineKeyboard(notif.buttons, vars);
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
