/**
 * Modération de groupe Telegram, réglée groupe par groupe.
 * Portable : tout est contenu dans ce fichier (utilisé aussi par le kit d'intégration).
 *
 * Réglages stockés dans public.telegram_groups.moderation_settings (jsonb) :
 * {
 *   word_filter:     { enabled: boolean, words: string[] },
 *   link_filter:     { enabled: boolean, allowed: string[] },
 *   service_cleanup: { enabled: boolean },
 *   group_welcome:   { enabled: boolean, text: string, delete_previous: boolean,
 *                      buttons: { id, text, url, type: "url"|"web_app", row }[] }
 * }
 */

export interface GroupWelcomeButton {
  id: string;
  text: string;
  url: string;
  type: "url" | "web_app";
  row: number;
}

export interface GroupModerationSettings {
  word_filter: { enabled: boolean; words: string[] };
  link_filter: { enabled: boolean; allowed: string[] };
  service_cleanup: { enabled: boolean };
  group_welcome: {
    enabled: boolean;
    text: string;
    delete_previous: boolean;
    buttons: GroupWelcomeButton[];
  };
}

export const DEFAULT_GROUP_MODERATION: GroupModerationSettings = {
  word_filter: { enabled: false, words: [] },
  link_filter: { enabled: false, allowed: [] },
  service_cleanup: { enabled: false },
  group_welcome: {
    enabled: false,
    text: "Bienvenue {first_name} ! 👋",
    delete_previous: false,
    buttons: [],
  },
};

const MAX_WORDS = 100;
const MAX_LINKS = 50;
const MAX_BUTTONS = 10;
const MAX_TEXT = 1024;

function str(v: unknown, max: number): string {
  return String(v ?? "").slice(0, max);
}

/** Normalise et valide un objet de réglages (partiel ou complet). */
export function normalizeGroupModeration(raw: any): GroupModerationSettings {
  const src = raw && typeof raw === "object" ? raw : {};
  const wf = src.word_filter || {};
  const lf = src.link_filter || {};
  const sc = src.service_cleanup || {};
  const gw = src.group_welcome || {};

  const words = Array.isArray(wf.words)
    ? Array.from<string>(
        new Set<string>(
          wf.words
            .map((w: any) => str(w, 80).trim().toLowerCase())
            .filter((w: string) => w.length > 0),
        ),
      ).slice(0, MAX_WORDS)
    : [];

  const allowed = Array.isArray(lf.allowed)
    ? Array.from<string>(
        new Set<string>(
          lf.allowed
            .map((w: any) => str(w, 120).trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/+$/, ""))
            .filter((w: string) => w.length > 0),
        ),
      ).slice(0, MAX_LINKS)
    : [];

  const buttons: GroupWelcomeButton[] = Array.isArray(gw.buttons)
    ? gw.buttons
        .map((b: any, i: number) => ({
          id: str(b?.id, 40) || `gwb_${Math.random().toString(36).slice(2, 10)}`,
          text: str(b?.text, 64) || "Bouton",
          url: str(b?.url, 500).trim(),
          type: b?.type === "web_app" ? ("web_app" as const) : ("url" as const),
          row: Number.isFinite(Number(b?.row)) ? Number(b.row) : i,
        }))
        .filter((b: GroupWelcomeButton) => /^https?:\/\//i.test(b.url) || b.url.startsWith("/"))
        .slice(0, MAX_BUTTONS)
    : [];

  return {
    word_filter: { enabled: wf.enabled === true, words },
    link_filter: { enabled: lf.enabled === true, allowed },
    service_cleanup: { enabled: sc.enabled === true },
    group_welcome: {
      enabled: gw.enabled === true,
      text: str(gw.text ?? DEFAULT_GROUP_MODERATION.group_welcome.text, MAX_TEXT),
      delete_previous: gw.delete_previous === true,
      buttons,
    },
  };
}

function deaccent(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Un mot interdit est-il présent dans le texte ? */
export function containsBannedWord(text: string, words: string[]): boolean {
  if (!text || words.length === 0) return false;
  const hay = deaccent(text.toLowerCase());
  return words.some((w) => {
    const needle = deaccent(w.toLowerCase());
    if (!needle) return false;
    if (/[^a-z0-9]/.test(needle)) return hay.includes(needle);
    return new RegExp(`(^|[^a-z0-9])${escapeRe(needle)}([^a-z0-9]|$)`, "i").test(hay);
  });
}

/** Extrait les liens d'un message (texte, caption et entités text_link). */
export function extractLinks(message: any): string[] {
  const out: string[] = [];
  const body = `${message?.text || ""} ${message?.caption || ""}`;
  const rx = /(?:https?:\/\/|www\.|t\.me\/|@)[^\s]+/gi;
  let m: RegExpExecArray | null;
  while ((m = rx.exec(body)) !== null) out.push(m[0]);
  const entities = [...(message?.entities || []), ...(message?.caption_entities || [])];
  for (const e of entities) {
    if (e?.type === "text_link" && typeof e.url === "string") out.push(e.url);
  }
  return out;
}

function linkHost(raw: string): string {
  let v = raw.trim().toLowerCase();
  if (v.startsWith("@")) return `t.me/${v.slice(1)}`;
  v = v.replace(/^https?:\/\//, "");
  return v.replace(/\/+$/, "");
}

/** Le lien correspond-il à la liste blanche ? */
export function isLinkAllowed(link: string, allowed: string[]): boolean {
  const v = linkHost(link);
  return allowed.some((a) => {
    const pat = linkHost(a);
    return pat.length > 0 && (v === pat || v.startsWith(pat) || v.startsWith(`www.${pat}`));
  });
}

async function tg(token: string, method: string, body: any): Promise<any> {
  try {
    const r = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return await r.json().catch(() => null);
  } catch (e) {
    console.error(`[group-moderation] ${method} failed:`, e);
    return null;
  }
}

const SERVICE_KEYS = [
  "new_chat_members",
  "left_chat_member",
  "new_chat_title",
  "new_chat_photo",
  "delete_chat_photo",
  "group_chat_created",
  "supergroup_chat_created",
  "channel_chat_created",
  "pinned_message",
  "message_auto_delete_timer_changed",
  "video_chat_started",
  "video_chat_ended",
  "video_chat_scheduled",
  "video_chat_participants_invited",
];

function isServiceMessage(message: any): boolean {
  return SERVICE_KEYS.some((k) => message?.[k] !== undefined);
}

// Audit F14 : nom du membre et titre du groupe échappés (message envoyé en HTML).
function htmlSafe(v: unknown): string {
  return String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function renderWelcome(tpl: string, user: any, chat: any): string {
  const first = htmlSafe(String(user?.first_name || "").slice(0, 64));
  const last = htmlSafe(String(user?.last_name || "").slice(0, 64));
  const uname = user?.username ? `@${htmlSafe(user.username)}` : first || "membre";
  const full = `${first}${last ? ` ${last}` : ""}`.trim() || "membre";
  const title = htmlSafe(String(chat?.title || "ce groupe"));
  return tpl
    .replace(/\{first_name\}/g, () => first || "membre")
    .replace(/\{last_name\}/g, () => last)
    .replace(/\{full_name\}/g, () => full)
    .replace(/\{username\}/g, () => uname)
    .replace(/\{title\}/g, () => title)
    // Le modèle fait au plus MAX_TEXT caractères ; une fois les noms insérés, coupe à la limite de
    // Telegram sans laisser une entité HTML (&amp;…) coupée en deux.
    .slice(0, 4000)
    .replace(/&[a-z#0-9]*$/i, "");
}

function buildKeyboard(buttons: GroupWelcomeButton[], baseUrl: string) {
  const rows = new Map<number, any[]>();
  for (const b of buttons) {
    let url = b.url.trim();
    if (url.startsWith("/")) url = `${baseUrl.replace(/\/+$/, "")}${url}`;
    if (!/^https?:\/\//i.test(url)) continue;
    // Telegram refuse web_app hors conversation privée : toujours un lien dans un groupe.
    const btn = { text: b.text, url };
    const row = rows.get(b.row) || [];
    row.push(btn);
    rows.set(b.row, row);
  }
  const keyboard = [...rows.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v);
  return keyboard.length > 0 ? { inline_keyboard: keyboard } : undefined;
}

const WELCOME_DEDUPE_MS = 60_000;

/**
 * Envoie la bienvenue à un membre (anti-doublon en base 60 s par chat/membre)
 * et enregistre le diagnostic welcome_last_status.
 */
export async function sendGroupWelcome(
  supabase: any,
  chat: any,
  member: any,
  ctx: ModerationContext,
  preloaded?: { settings: GroupModerationSettings; row: any },
): Promise<void> {
  const chatId = chat?.id;
  const memberId = Number(member?.id || 0);
  if (!chatId || !memberId || member?.is_bot) return;

  let settings = preloaded?.settings;
  let row = preloaded?.row;
  if (!settings) {
    const { data } = await supabase
      .from("telegram_groups")
      .select("moderation_settings, last_welcome_message_id")
      .eq("chat_id", chatId)
      .maybeSingle();
    row = data;
    settings = normalizeGroupModeration(data?.moderation_settings);
  }
  const source = preloaded ? "new_chat_members" : "chat_member";
  const mark = async (st: Record<string, unknown>) => {
    try {
      await supabase.from("telegram_groups")
        .update({ welcome_last_status: { at: new Date().toISOString(), source, member_id: memberId, ...st } })
        .eq("chat_id", chatId);
    } catch { /* ignore */ }
  };
  if (!row && !preloaded) {
    await mark({ ok: false, error: null, reason: "group_not_registered" });
    return;
  }
  if (!settings.group_welcome.enabled) {
    await mark({ ok: false, error: null, reason: "welcome_disabled" });
    return;
  }

  // Anti-doublon persistant
  const now = Date.now();
  const { data: prev } = await supabase
    .from("telegram_group_welcome_log")
    .select("sent_at")
    .eq("chat_id", chatId)
    .eq("telegram_id", memberId)
    .maybeSingle();
  if (prev?.sent_at && now - new Date(prev.sent_at).getTime() < WELCOME_DEDUPE_MS) {
    await mark({ ok: true, error: null, reason: "duplicate_skipped" });
    return;
  }
  await supabase
    .from("telegram_group_welcome_log")
    .upsert({ chat_id: chatId, telegram_id: memberId, sent_at: new Date(now).toISOString() }, { onConflict: "chat_id,telegram_id" });

  const token = ctx.botToken;
  let ok = false;
  let error: string | null = null;
  try {
    if (settings.group_welcome.delete_previous && row?.last_welcome_message_id) {
      await tg(token, "deleteMessage", { chat_id: chatId, message_id: Number(row.last_welcome_message_id) });
    }
    const sent = await tg(token, "sendMessage", {
      chat_id: chatId,
      text: renderWelcome(settings.group_welcome.text, member, chat),
      parse_mode: "HTML",
      disable_web_page_preview: true,
      reply_markup: buildKeyboard(settings.group_welcome.buttons, ctx.baseUrl),
    });
    ok = sent?.ok === true;
    if (!ok) error = String(sent?.description || "send_failed");
    const mid = Number(sent?.result?.message_id || 0);
    if (mid) {
      await supabase.from("telegram_groups").update({ last_welcome_message_id: mid }).eq("chat_id", chatId);
    }
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }
  try {
    await supabase
      .from("telegram_groups")
      .update({ welcome_last_status: { at: new Date().toISOString(), ok, error, reason: ok ? "sent" : "telegram_error", source, member_id: memberId } })
      .eq("chat_id", chatId);
  } catch { /* ignore */ }
}

/** Arrivée détectée via un update chat_member (liens d'invitation, entrées masquées). */
export function isChatMemberJoin(cm: any): boolean {
  const oldSt = cm?.old_chat_member?.status;
  const n = cm?.new_chat_member;
  const wasOut = !oldSt || oldSt === "left" || oldSt === "kicked";
  const isIn = n?.status === "member" || (n?.status === "restricted" && n?.is_member === true);
  return wasOut && isIn;
}

export interface ModerationContext {
  botToken: string;
  baseUrl: string;
  /** Identifiants exemptés (admins du groupe, utilisateurs autorisés). */
  exemptUserIds?: number[];
}

/**
 * Applique la modération sur un message de groupe.
 * Renvoie true si le message a été supprimé (le traitement doit s'arrêter).
 */
export async function applyGroupModeration(
  supabase: any,
  message: any,
  ctx: ModerationContext,
): Promise<boolean> {
  const chatType = message?.chat?.type;
  if (chatType !== "group" && chatType !== "supergroup") return false;
  const chatId = message.chat.id;

  let row: any = null;
  try {
    const { data } = await supabase
      .from("telegram_groups")
      .select("moderation_settings, last_welcome_message_id, allowed_command_users")
      .eq("chat_id", chatId)
      .maybeSingle();
    row = data;
  } catch (e) {
    console.error("[group-moderation] load settings failed:", e);
    return false;
  }
  const settings = normalizeGroupModeration(row?.moderation_settings);
  const token = ctx.botToken;

  // 1) Message de bienvenue à l'arrivée d'un membre (lancé AVANT le nettoyage)
  if (Array.isArray(message.new_chat_members)) {
    for (const member of message.new_chat_members) {
      if (member?.is_bot) continue;
      try {
        await sendGroupWelcome(supabase, message.chat, member, ctx, { settings, row });
      } catch (e) {
        console.error("[group-moderation] welcome failed:", e);
      }
    }
  }

  // 2) Nettoyage des messages de service (n'empêche jamais la bienvenue)
  if (settings.service_cleanup.enabled && isServiceMessage(message)) {
    try {
      await tg(token, "deleteMessage", { chat_id: chatId, message_id: Number(message.message_id) });
    } catch (e) {
      console.error("[group-moderation] cleanup failed:", e);
    }
    return true;
  }

  // 3) Filtres de contenu (exemption des admins et utilisateurs autorisés)
  const senderId = Number(message?.from?.id || 0);
  const exempt = new Set<number>([
    ...(ctx.exemptUserIds || []),
    ...(((row?.allowed_command_users as any[]) || []).map((v: any) => Number(v)).filter((n: number) => Number.isFinite(n))),
  ]);
  if (senderId && exempt.has(senderId)) return false;
  if (senderId) {
    try {
      const m = await tg(token, "getChatMember", { chat_id: chatId, user_id: senderId });
      const st = m?.result?.status;
      if (st === "creator" || st === "administrator") return false;
    } catch { /* ignore */ }
  }

  const body = `${message?.text || ""} ${message?.caption || ""}`.trim();

  if (settings.word_filter.enabled && body && containsBannedWord(body, settings.word_filter.words)) {
    await tg(token, "deleteMessage", { chat_id: chatId, message_id: Number(message.message_id) });
    return true;
  }

  if (settings.link_filter.enabled) {
    const links = extractLinks(message);
    const bad = links.find((l) => !isLinkAllowed(l, settings.link_filter.allowed));
    if (bad) {
      await tg(token, "deleteMessage", { chat_id: chatId, message_id: Number(message.message_id) });
      return true;
    }
  }

  return false;
}
