// Construit un clavier inline Telegram à partir des boutons configurés
// sur une notification (telegram_admin_notifications / telegram_user_notifications).
// Chaque bouton: { text, url, type: "miniapp" | "link", row }
// Les URLs relatives (commençant par "/") sont préfixées par SITE_BASE_URL.

import { SITE_BASE_URL } from "./site-url.ts";

export interface NotifButton {
  text: string;
  url: string;
  type?: "miniapp" | "link";
  row?: number;
}

function applyVars(input: string, vars: Record<string, string | number | null | undefined>): string {
  let out = input;
  for (const [k, v] of Object.entries(vars)) {
    out = out.replace(new RegExp(`\\{${k}\\}`, "g"), v == null ? "" : String(v));
  }
  // Nettoie les variables non fournies
  return out.replace(/\{[a-z0-9_]+\}/gi, "");
}

export function buildInlineKeyboard(
  buttons: unknown,
  vars: Record<string, string | number | null | undefined>,
): { inline_keyboard: unknown[][] } | null {
  if (!Array.isArray(buttons) || buttons.length === 0) return null;

  const rows = new Map<number, unknown[]>();
  (buttons as NotifButton[]).forEach((b, i) => {
    if (!b || typeof b.text !== "string" || typeof b.url !== "string") return;
    const text = applyVars(b.text, vars).trim();
    let url = applyVars(b.url, vars).trim();
    if (!text || !url) return;
    if (url.startsWith("/")) url = `${SITE_BASE_URL}${url}`;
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
