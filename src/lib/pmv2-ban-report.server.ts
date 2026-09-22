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

function isTelegramNumericId(value: unknown): boolean {
  if (value === null || value === undefined || value === "") return false;
  const s = String(value).trim();
  return /^-?\d{4,20}$/.test(s);
}

export type BanTarget = {
  platform: "telegram" | "site";
  account_id: string;
  account_ref: string | null;
  telegram_id: string | null;
  username: string | null;
  first_name: string | null;
  last_name: string | null;
};

/**
 * Résout le VRAI compte signalé avant tout envoi : chat_id Telegram réel si
 * possible, sinon repli sur l'identifiant interne (plateforme "site").
 * Lecture seule, ne jette jamais.
 */
export async function resolveBanTarget(userId: string): Promise<BanTarget | null> {
  const ref = String(userId ?? "").trim();
  if (!ref) return null;
  const target: BanTarget = {
    platform: "site",
    account_id: ref,
    account_ref: ref,
    telegram_id: null,
    username: null,
    first_name: null,
    last_name: null,
  };
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = supabaseAdmin as any;

    // 1) Fiche boutique : un identifiant numérique Telegram est directement utilisable.
    let telegramRef: string | null = null;
    if (isTelegramNumericId(ref)) {
      target.telegram_id = ref;
      target.platform = "telegram";
    } else {
      const { data: user } = await db
        .from("app_users")
        .select("id, username, telegram_id")
        .eq("id", ref)
        .maybeSingle();
      if (user) {
        target.username = await dec(user["username"]);
        const raw = user["telegram_id"];
        if (isTelegramNumericId(raw)) {
          target.telegram_id = String(raw);
          target.platform = "telegram";
        } else if (raw) {
          telegramRef = String(raw); // clé interne d'une fiche Telegram
        }
      }
    }

    // 2) Relecture de la fiche Telegram pour obtenir le chat_id réel + pseudo déchiffré.
    const tg = await findTelegramRow(db, target.telegram_id, telegramRef, ref);
    if (tg) {
      if (isTelegramNumericId(tg["chat_id"])) {
        target.telegram_id = String(tg["chat_id"]);
        target.platform = "telegram";
      }
      const u = await dec(tg["username"]);
      if (u) target.username = u;
      target.first_name = await dec(tg["first_name"]);
      target.last_name = await dec(tg["last_name"]);
    }

    // 3) account_id = compte Telegram dès qu'il est connu, sinon identifiant interne.
    if (target.telegram_id) target.account_id = target.telegram_id;
  } catch {
    /* silencieux : on renvoie ce qui a pu être résolu */
  }
  return target;
}

async function findTelegramRow(
  db: any,
  chatId: string | null,
  internalRef: string | null,
  appUserId: string,
): Promise<Record<string, unknown> | null> {
  const cols = "chat_id, username, first_name, last_name";
  const tryOne = async (table: string, col: string, value: unknown) => {
    try {
      const { data } = await db.from(table).select(cols).eq(col, value).maybeSingle();
      return (data as Record<string, unknown> | null) ?? null;
    } catch {
      return null;
    }
  };
  if (chatId) {
    const byChat =
      (await tryOne("telegram_interactions", "chat_id", Number(chatId))) ??
      (await tryOne("telegram_users", "chat_id", Number(chatId)));
    if (byChat) return byChat;
  }
  for (const table of ["telegram_interactions", "telegram_users"]) {
    for (const [col, value] of [
      ["id", internalRef],
      ["user_id", internalRef],
      ["app_user_id", internalRef],
      ["user_id", appUserId],
      ["app_user_id", appUserId],
    ] as [string, string | null][]) {
      if (!value) continue;
      const row = await tryOne(table, col, value);
      if (row) return row;
    }
  }
  return null;
}

/** Rapport pour un compte de la boutique (app_users). */
export async function reportAppUserBan(
  userId: string,
  opts: { banned: boolean; reason?: string | null; ban_until?: string | null },
): Promise<void> {
  try {
    if (!userId) return;
    const t = await resolveBanTarget(userId);
    if (!t) return;
    await reportBan({
      platform: t.platform,
      account_id: t.account_id,
      account_ref: t.account_ref,
      telegram_id: t.telegram_id,
      username: t.username,
      first_name: t.first_name,
      last_name: t.last_name,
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
    const t = await resolveBanTarget(String(chatId));
    await reportBan({
      platform: "telegram",
      account_id: t?.telegram_id ?? String(chatId),
      account_ref: t?.account_ref ?? null,
      telegram_id: t?.telegram_id ?? String(chatId),
      username: t?.username ?? null,
      first_name: t?.first_name ?? null,
      last_name: t?.last_name ?? null,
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
    const appUserId = data?.["app_user_id"] ? String(data["app_user_id"]) : null;
    const t = appUserId ? await resolveBanTarget(appUserId) : null;
    await reportBan({
      platform: t?.platform ?? "site",
      account_id: t?.account_id ?? String(appUserId ?? discordId),
      account_ref: t?.account_ref ?? appUserId,
      telegram_id: t?.telegram_id ?? null,
      username: (await dec(data?.["discord_username"])) ?? t?.username ?? null,
      first_name: t?.first_name ?? null,
      last_name: t?.last_name ?? null,
      reason: opts.reason ?? null,
      banned: opts.banned,
      ban_until: opts.ban_until ?? null,
    });
  } catch {
    /* silencieux */
  }
}
