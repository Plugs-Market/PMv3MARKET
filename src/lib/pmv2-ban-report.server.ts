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
const TG_TABLES = [
  "telegram_interactions",
  "telegram_users",
  "telegram_bot_users",
  "telegram_subscribers",
] as const;
// users.id (UUID) n'est JAMAIS un candidat Telegram : chat_id numérique est
// la seule identité Telegram directe ; l'UUID demeure uniquement account_ref.
const TG_LINK_COLS = [
  "user_id",
  "app_user_id",
  "shop_user_id",
  "linked_user_id",
  "customer_id",
  "account_id",
] as const;
const TG_ID_COLS = ["chat_id", "telegram_id", "telegram_chat_id", "telegram_user_id"] as const;
const TG_SELECT =
  "chat_id, telegram_id, telegram_chat_id, telegram_user_id, username, first_name, last_name";

function normUsername(value: unknown): string {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/^@+/, "")
    .replace(/[\s\-_]/g, "");
}

function pickTelegramId(row: Record<string, unknown> | null | undefined): string | null {
  if (!row) return null;
  for (const c of TG_ID_COLS) if (isTelegramNumericId(row[c])) return String(row[c]);
  return null;
}

async function safeSelect(
  db: any,
  table: string,
  select: string,
  col: string,
  value: unknown,
): Promise<Record<string, unknown> | null> {
  try {
    const { data, error } = await db.from(table).select(select).eq(col, value).limit(1);
    if (error) return null; // colonne ou table absente : jamais bloquant
    return ((data ?? [])[0] as Record<string, unknown>) ?? null;
  } catch {
    return null;
  }
}

async function applyTelegramRow(target: BanTarget, row: Record<string, unknown>) {
  const id = pickTelegramId(row);
  if (id) {
    target.telegram_id = id;
    target.account_id = id;
    target.platform = "telegram";
  }
  const u = await dec(row["username"]);
  if (u) target.username = u;
  const f = await dec(row["first_name"]);
  if (f) target.first_name = f;
  const l = await dec(row["last_name"]);
  if (l) target.last_name = l;
}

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

    // 1) Un identifiant numérique est TOUJOURS Telegram, quelle que soit la source.
    const internalRefs: string[] = [];
    if (isTelegramNumericId(ref)) {
      target.telegram_id = ref;
      target.account_id = ref;
      target.platform = "telegram";
    } else {
      // Relit la ligne boutique complète : une colonne absente n'échoue jamais.
      const user =
        (await safeSelect(
          db,
          "app_users",
          "id, username, telegram_id, telegram_chat_id, telegram_user_id, chat_id",
          "id",
          ref,
        )) ?? (await safeSelect(db, "app_users", "id, username, telegram_id", "id", ref));
      if (user) {
        target.username = await dec(user["username"]);
        const direct = pickTelegramId({
          chat_id: user["chat_id"],
          telegram_id: user["telegram_id"],
          telegram_chat_id: user["telegram_chat_id"],
          telegram_user_id: user["telegram_user_id"],
        });
        if (direct) {
          target.telegram_id = direct;
          target.account_id = direct;
          target.platform = "telegram";
        }
        for (const c of ["telegram_id", "telegram_chat_id", "telegram_user_id", "chat_id"]) {
          const v = user[c];
          if (v && !isTelegramNumericId(v)) internalRefs.push(String(v));
        }
      }
    }

    // 2) Fiche Telegram : liaisons puis repli par pseudo normalisé.
    const row =
      (await findTelegramRow(db, target.telegram_id, internalRefs, ref)) ??
      (await findTelegramByUsername(db, target.username));
    if (row) await applyTelegramRow(target, row);

    if (target.telegram_id) {
      target.platform = "telegram";
      target.account_id = target.telegram_id;
    } else {
      // Observabilité : résolution impossible, journalisée SANS identifiant
      // ni donnée personnelle — jamais avalée silencieusement.
      console.warn("[pmv2-ban-report] telegram_id unresolved; fallback to site platform");
    }
  } catch {
    /* silencieux : on renvoie ce qui a pu être résolu */
  }
  return target;
}

async function findTelegramRow(
  db: any,
  chatId: string | null,
  internalRefs: string[],
  appUserId: string,
): Promise<Record<string, unknown> | null> {
  if (chatId) {
    for (const table of TG_TABLES) {
      for (const col of TG_ID_COLS) {
        const row =
          (await safeSelect(db, table, TG_SELECT, col, Number(chatId))) ??
          (await safeSelect(db, table, TG_SELECT, col, chatId));
        if (row) return row;
      }
    }
  }
  const values = [...new Set([...internalRefs, appUserId].filter(Boolean))];
  for (const table of TG_TABLES) {
    for (const col of TG_LINK_COLS) {
      for (const value of values) {
        const row = await safeSelect(db, table, TG_SELECT, col, value);
        if (row) return row;
      }
    }
  }
  return null;
}

/** Repli : rapprochement par pseudo normalisé sur les profils Telegram déchiffrés. */
async function findTelegramByUsername(
  db: any,
  username: string | null,
): Promise<Record<string, unknown> | null> {
  const wanted = normUsername(username);
  if (!wanted) return null;
  for (const table of TG_TABLES) {
    try {
      const { data, error } = await db.from(table).select(TG_SELECT).limit(2000);
      if (error) continue;
      for (const row of (data ?? []) as Record<string, unknown>[]) {
        const raw = row["username"];
        const plain = (await dec(raw)) ?? String(raw ?? "");
        if (normUsername(plain) === wanted && pickTelegramId(row)) return row;
      }
    } catch {
      /* table absente : ignorée */
    }
  }
  return null;
}

/** Identité lue et déchiffrée AVANT le clic, dans la liste Telegram. */
export type BanReportContext = {
  telegramId?: string | number | null;
  username?: string | null;
  firstName?: string | null;
  lastName?: string | null;
};

/**
 * Le contexte vérifié (telegramId numérique, champs déchiffrés) prévaut
 * TOUJOURS sur toute heuristique : aucune relecture, aucune reconstruction.
 */
function targetFromContext(ref: string, ctx?: BanReportContext | null): BanTarget | null {
  if (!ctx) return null;
  const tg = ctx.telegramId;
  if (!isTelegramNumericId(tg)) return null;
  const id = String(tg).trim();
  return {
    platform: "telegram",
    account_id: id,
    account_ref: ref || null,
    telegram_id: id,
    username: ctx.username ? String(ctx.username) : null,
    first_name: ctx.firstName ? String(ctx.firstName) : null,
    last_name: ctx.lastName ? String(ctx.lastName) : null,
  };
}

/** Rapport pour un compte de la boutique (app_users). */
export async function reportAppUserBan(
  userId: string,
  opts: { banned: boolean; reason?: string | null; ban_until?: string | null },
  context?: BanReportContext | null,
): Promise<void> {
  try {
    if (!userId) return;
    const t = targetFromContext(userId, context) ?? (await resolveBanTarget(userId));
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
  context?: BanReportContext | null,
): Promise<void> {
  try {
    if (chatId === null || chatId === undefined || chatId === "") return;
    const t = targetFromContext(String(chatId), context) ?? (await resolveBanTarget(String(chatId)));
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
