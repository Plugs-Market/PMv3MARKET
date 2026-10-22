/**
 * Participants support des conversations Telegram (bot support).
 * Un utilisateur assigné par un admin peut lire et répondre, depuis son
 * Profil, uniquement aux conversations où il est assigné. Le code métier
 * (envoi, médias, fenêtre 24 h, déchiffrement) est celui de l'admin,
 * appelé avec le jeton d'acteur interne après contrôle d'appartenance.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { requireTicketUser } from "@/lib/tickets/support-tickets.server";
import { decryptAES } from "@/lib/crypto/aes.server";

const db = () => supabaseAdmin as any;

async function dec(v: string | null | undefined): Promise<string | null> {
  if (!v) return null;
  try { return await decryptAES(v); } catch { return null; }
}

export async function isConversationParticipant(conversationId: string, userId: string): Promise<boolean> {
  if (!conversationId || !userId) return false;
  const { data } = await db()
    .from("telegram_support_participants")
    .select("id")
    .eq("conversation_id", conversationId)
    .eq("user_id", userId)
    .maybeSingle();
  return !!data;
}

async function adminCall(action: string, params: Record<string, unknown>) {
  const { bridgeActorToken } = await import("@/lib/server/bridge-actor.server");
  const { handleAdminTelegram } = await import("@/lib/telegram-admin/telegram-admin.server");
  const res: any = await handleAdminTelegram({ ...params, action, session_token: bridgeActorToken() });
  if (res && res.error) return { success: false, error: String(res.error) };
  return { success: true, ...(res || {}) };
}

async function guard(token: unknown, conversationId: string) {
  const { user } = await requireTicketUser(token);
  if (!(await isConversationParticipant(conversationId, user.id))) {
    return { user, allowed: false as const };
  }
  return { user, allowed: true as const };
}

const DENIED = { success: false, error: "Accès refusé à cette conversation" };

export async function myConversations(token: unknown) {
  const { user } = await requireTicketUser(token);
  const { data: rows } = await db()
    .from("telegram_support_participants")
    .select("conversation_id")
    .eq("user_id", user.id);
  const ids = (rows || []).map((r: any) => r.conversation_id);
  if (!ids.length) return { success: true, conversations: [], unread_total: 0 };
  const { data: convs } = await db()
    .from("telegram_support_conversations")
    .select("id, contact_name, last_message_at, last_message_preview, unread_count, is_archived, is_blocked")
    .in("id", ids)
    .eq("is_archived", false)
    .order("last_message_at", { ascending: false });
  const conversations = [];
  let unread = 0;
  for (const c of convs || []) {
    unread += c.unread_count || 0;
    conversations.push({
      id: c.id,
      title: convTitle(c.id, await dec(c.contact_name)),
      last_message_at: c.last_message_at,
      last_message_preview: maskHandles(await dec(c.last_message_preview)),
      unread_count: c.unread_count || 0,
      is_blocked: c.is_blocked,
    });
  }
  return { success: true, conversations, unread_total: unread };
}

export async function conversationMessages(token: unknown, conversationId: string) {
  const g = await guard(token, conversationId);
  if (!g.allowed) return DENIED;
  const res: any = await adminCall("support_chat_messages", { conversation_id: conversationId });
  if (!res.success) return res;
  if (res.conversation?.is_archived) return DENIED;
  const c = res.conversation || {};
  return {
    success: true,
    conversation: { id: c.id, title: convTitle(c.id, c.contact_name), is_blocked: c.is_blocked },
    reply_window: res.reply_window,
    messages: await Promise.all((res.messages || []).map(async (m: any) => ({
      id: m.id,
      direction: m.direction,
      body: m.body,
      media_type: m.media_type,
      media_url: await signMedia(m.media_url),
      has_media_file: m.has_media_file,
      created_at: m.created_at,
      telegram_message_id: m.telegram_message_id,
      reply_to_text: m.reply_to_text,
      reply_to_author: m.direction === "in" || /^@|^\d+$/.test(String(m.reply_to_author || "")) ? (m.reply_to_author ? "Contact" : null) : m.reply_to_author,
      sent_by_username: m.sent_by_username,
    }))),
  };
}

export async function conversationSend(token: unknown, input: { conversation_id: string; text: string; reply_to_message_id?: number | null; reply_to_text?: string; reply_to_author?: string }) {
  const g = await guard(token, input.conversation_id);
  if (!g.allowed) return DENIED;
  return adminCall("support_chat_send", { ...input, __acting_user_id: g.user.id });
}

export async function conversationSendMedia(token: unknown, input: { conversation_id: string; file_base64: string; mime?: string; file_name?: string; caption?: string; kind?: string }) {
  const g = await guard(token, input.conversation_id);
  if (!g.allowed) return DENIED;
  const kind = input.kind === "video" ? "video" : "photo";
  return adminCall("support_chat_send_media", { ...input, kind, __acting_user_id: g.user.id });
}

export async function conversationMedia(token: unknown, conversationId: string, messageId: string) {
  const g = await guard(token, conversationId);
  if (!g.allowed) return DENIED;
  const { data: msg } = await db().from("telegram_support_messages").select("conversation_id").eq("id", messageId).maybeSingle();
  if (!msg || msg.conversation_id !== conversationId) return DENIED;
  const r: any = await adminCall("support_chat_media", { message_id: messageId });
  if (r?.url) r.url = await signMedia(r.url);
  return r;
}

/* ---------------------- Admin (pont / panel) ---------------------- */

export async function listConversationParticipants(conversationId: string) {
  const { data: rows } = await db()
    .from("telegram_support_participants")
    .select("id, user_id, added_by, created_at")
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: true });
  const ids = (rows || []).map((r: any) => r.user_id);
  const map = new Map<string, any>();
  if (ids.length) {
    const { data: us } = await db().from("app_users").select("id, username, grade, avatar_url").in("id", ids);
    for (const u of us || []) map.set(u.id, u);
  }
  return {
    success: true,
    participants: (rows || []).map((r: any) => ({
      id: r.id,
      user_id: r.user_id,
      username: map.get(r.user_id)?.username || "Inconnu",
      grade: map.get(r.user_id)?.grade || null,
      avatar_url: map.get(r.user_id)?.avatar_url || null,
      created_at: r.created_at,
    })),
  };
}

export async function addConversationParticipant(conversationId: string, userId: string, addedBy: string | null) {
  if (!conversationId || !userId) return { success: false, error: "Paramètres manquants" };
  const { data: conv } = await db().from("telegram_support_conversations").select("id").eq("id", conversationId).maybeSingle();
  if (!conv) return { success: false, error: "Conversation introuvable" };
  const { data: u } = await db().from("app_users").select("id").eq("id", userId).maybeSingle();
  if (!u) return { success: false, error: "Utilisateur introuvable" };
  const { error } = await db().from("telegram_support_participants").upsert(
    { conversation_id: conversationId, user_id: userId, added_by: addedBy },
    { onConflict: "conversation_id,user_id" },
  );
  if (error) return { success: false, error: error.message };
  return listConversationParticipants(conversationId);
}

export async function removeConversationParticipant(conversationId: string, userId: string) {
  if (!conversationId || !userId) return { success: false, error: "Paramètres manquants" };
  const { error } = await db().from("telegram_support_participants").delete()
    .eq("conversation_id", conversationId).eq("user_id", userId);
  if (error) return { success: false, error: error.message };
  return listConversationParticipants(conversationId);
}

export async function searchParticipantUsers(query: string) {
  const safe = String(query || "").trim().slice(0, 40).replace(/[%_,()]/g, "");
  if (safe.length < 2) return { success: true, users: [] };
  const { data } = await db().from("app_users").select("id, username, grade, avatar_url")
    .ilike("username", `%${safe}%`).order("username").limit(20);
  return { success: true, users: data || [] };
}

/** Titre de conversation visible par un membre support : jamais de @username ni d'ID Telegram. */
export function convTitle(id: string, name: unknown): string {
  const n = maskHandles(typeof name === "string" ? name : "")?.trim();
  if (n && !/^\d+$/.test(n) && n !== "Contact") return n;
  return `Conversation n°${String(id).slice(0, 4).toUpperCase()}`;
}
export function maskHandles<T>(v: T): T {
  if (typeof v !== "string") return v;
  return v.replace(/@[A-Za-z0-9_]{3,}/g, "Contact") as unknown as T;
}

/** Remplace une URL publique de stockage par un lien temporaire (10 min). */
async function signMedia(url: unknown): Promise<string | null> {
  if (typeof url !== "string" || !url) return null;
  const m = url.match(/\/storage\/v1\/object\/public\/([^/]+)\/([^?]+)/);
  if (!m) return url;
  try {
    const { data } = await db().storage.from(m[1]).createSignedUrl(decodeURIComponent(m[2]), 600);
    return data?.signedUrl || url;
  } catch { return url; }
}
