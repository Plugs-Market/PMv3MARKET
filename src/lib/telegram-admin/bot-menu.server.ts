/**
 * Kit 4.149.0 — lecture des réglages « bouton de menu et commandes » du bot principal et envoi
 * à Telegram. Le jeton du bot n'est jamais journalisé.
 */
import {
  desiredMenuButton,
  readBotMenuSettings,
  sameMenuButton,
  telegramCommandList,
  type BotMenuSettings,
} from "./bot-menu-settings";

async function admin() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

export type BotMenuRead = { settings: BotMenuSettings | null; column: boolean };

/** Réglages enregistrés ; column=false tant que la migration 0056 n'est pas appliquée. */
export async function loadBotMenuSettings(): Promise<BotMenuRead> {
  const sb = await admin();
  const { data, error } = await sb
    .from("telegram_config")
    .select("bot_menu_settings")
    .order("id", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (error) {
    if (/bot_menu_settings/.test(error.message ?? "")) return { settings: null, column: false };
    throw new Error(error.message);
  }
  return { settings: readBotMenuSettings((data as Record<string, unknown> | null)?.["bot_menu_settings"]), column: true };
}

let cached: { at: number; value: BotMenuSettings | null } | null = null;

/** Pour le webhook (commandes renommées) : gardé 30 s, jamais bloquant. */
export async function cachedBotMenuSettings(): Promise<BotMenuSettings | null> {
  if (cached && Date.now() - cached.at < 30_000) return cached.value;
  try {
    const value = (await loadBotMenuSettings()).settings;
    cached = { at: Date.now(), value };
    return value;
  } catch {
    return cached?.value ?? null;
  }
}

export function forgetBotMenuSettings() {
  cached = null;
}

type Tg = (method: string, body?: Record<string, unknown>) => Promise<{ ok: boolean; data: Record<string, unknown> | null }>;

const desc = (r: { data: Record<string, unknown> | null }) =>
  typeof r.data?.["description"] === "string" ? (r.data["description"] as string) : "";

/** Liste « / » du bot (réglages null = liste d'origine) ; listes par langue retirées. */
export async function applyBotCommands(tg: Tg, settings: BotMenuSettings | null) {
  const { defaultBotMenuSettings } = await import("./bot-menu-settings");
  const list = telegramCommandList(settings ?? defaultBotMenuSettings());
  const res = list.length ? await tg("setMyCommands", { commands: list }) : await tg("deleteMyCommands", {});
  for (const language_code of ["fr", "en"]) await tg("deleteMyCommands", { language_code }).catch(() => null);
  return res.ok
    ? { ok: true, commands: list.map((c) => `/${c.command}`), removed: list.length === 0 }
    : { ok: false, error: desc(res) || (list.length ? "setMyCommands_failed" : "deleteMyCommands_failed") };
}

/**
 * Bouton de menu : adresse toujours celle du site (corrige une ancienne adresse), texte des
 * réglages, ou bouton retiré si désactivé. Telegram peut mettre quelques minutes à renvoyer
 * la nouvelle valeur par getChatMenuButton : pas de relecture de contrôle.
 */
export async function applyMenuButton(tg: Tg, settings: BotMenuSettings | null, siteUrl: string) {
  const cur = await tg("getChatMenuButton", {});
  const current = cur.ok ? cur.data?.["result"] : null;
  const desired = desiredMenuButton(settings, siteUrl, current);
  const summary = {
    enabled: desired.type === "web_app",
    text: desired.type === "web_app" ? desired.text : null,
    url: desired.type === "web_app" ? desired.web_app.url : null,
  };
  if (cur.ok && sameMenuButton(current, desired)) return { ok: true, unchanged: true, ...summary };
  let set = await tg("setChatMenuButton", { menu_button: desired });
  if (!set.ok) {
    const ra = Number((set.data?.["parameters"] as Record<string, unknown> | undefined)?.["retry_after"])
      || Number(/retry after (\d+)/i.exec(desc(set))?.[1]);
    if (ra) {
      await new Promise((r) => setTimeout(r, Math.min(ra, 30) * 1000));
      set = await tg("setChatMenuButton", { menu_button: desired });
    }
  }
  return set.ok ? { ok: true, ...summary } : { ok: false, ...summary, error: desc(set) || "setChatMenuButton_failed" };
}
