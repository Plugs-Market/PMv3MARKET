// Server-only. Rapport d'abus best-effort vers le panel de licence (PMv2 TOOLS).
// Ne jette JAMAIS, n'écrit jamais en base, ne bloque jamais un bannissement.

import { licensePanelUrl } from "@/lib/license.server";

export type BanReportInput = {
  platform: "telegram" | "site";
  account_id: string;
  account_ref?: string | null;
  telegram_id?: string | null;
  username?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  reason?: string | null;
  banned: boolean;
  banned_at?: string | null;
  ban_until?: string | null;
};

const TIMEOUT_MS = 8000;

async function postOnce(body: BanReportInput, key: string): Promise<boolean> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${licensePanelUrl()}/api/public/pmv2-bot/ban-report`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": key },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(t);
  }
}

/** Envoi best-effort : 8 s max, une seule reprise, aucune exception propagée. */
export async function reportBan(input: BanReportInput): Promise<void> {
  try {
    const key = process.env["LICENSE_API_KEY"];
    if (!key || !input?.account_id) return;
    const body: BanReportInput = {
      platform: input.platform === "telegram" ? "telegram" : "site",
      account_id: String(input.account_id),
      account_ref: input.account_ref ?? null,
      telegram_id: input.telegram_id ?? null,
      username: input.username ?? null,
      first_name: input.first_name ?? null,
      last_name: input.last_name ?? null,
      reason: input.reason ?? null,
      banned: Boolean(input.banned),
      banned_at: input.banned_at ?? (input.banned ? new Date().toISOString() : null),
      ban_until: input.ban_until ?? null,
    };
    const ok = await postOnce(body, key);
    if (!ok) await postOnce(body, key);
  } catch {
    /* silencieux : jamais bloquant */
  }
}

async function dec(value: unknown): Promise<string | null> {
  if (typeof value !== "string" || !value) return null;
  try {
    const { decryptAES } = await import("@/lib/crypto/aes.server");
    return await decryptAES(value);
  } catch {
    return value;
  }
}

/** Rapport pour un compte de la boutique (app_users). */
export async function reportAppUserBan(
  userId: string,
  opts: { banned: boolean; reason?: string | null; ban_until?: string | null },
): Promise<void> {
  try {
    if (!userId) return;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await supabaseAdmin
      .from("app_users")
      .select("id, username, telegram_id")
      .eq("id", userId)
      .maybeSingle();
    const telegramId = data?.["telegram_id"];
    await reportBan({
      platform: telegramId ? "telegram" : "site",
      account_id: String(telegramId ?? userId),
      username: await dec(data?.["username"]),
      reason: opts.reason ?? null,
      banned: opts.banned,
      ban_until: opts.ban_until ?? null,
    });
  } catch {
    /* silencieux */
  }
}

/** Rapport pour un compte Telegram (telegram_interactions). */
export async function reportTelegramBan(
  chatId: string | number,
  opts: { banned: boolean; reason?: string | null; ban_until?: string | null },
): Promise<void> {
  try {
    if (chatId === null || chatId === undefined || chatId === "") return;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await supabaseAdmin
      .from("telegram_interactions")
      .select("chat_id, username, first_name, last_name")
      .eq("chat_id", Number(chatId))
      .maybeSingle();
    await reportBan({
      platform: "telegram",
      account_id: String(chatId),
      username: await dec(data?.["username"]),
      first_name: await dec(data?.["first_name"]),
      last_name: await dec(data?.["last_name"]),
      reason: opts.reason ?? null,
      banned: opts.banned,
      ban_until: opts.ban_until ?? null,
    });
  } catch {
    /* silencieux */
  }
}

/** Rapport pour un compte Discord vérifié. */
export async function reportDiscordBan(
  discordId: string,
  opts: { banned: boolean; reason?: string | null; ban_until?: string | null },
): Promise<void> {
  try {
    if (!discordId) return;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await supabaseAdmin
      .from("discord_verified_users")
      .select("discord_id, discord_username, app_user_id")
      .eq("discord_id", String(discordId))
      .maybeSingle();
    await reportBan({
      platform: "site",
      account_id: String(data?.["app_user_id"] ?? discordId),
      username: await dec(data?.["discord_username"]),
      reason: opts.reason ?? null,
      banned: opts.banned,
      ban_until: opts.ban_until ?? null,
    });
  } catch {
    /* silencieux */
  }
}
