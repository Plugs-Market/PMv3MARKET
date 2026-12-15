// Webhook dédié au 3ème bot Telegram : BOT SUPPORT (mode secrétariat).
// Indépendant du bot principal et du bot de secours.
// Rôle : journaliser TOUS les messages entrants (logs) dans
// telegram_support_conversations / telegram_support_messages afin de pouvoir
// ensuite lire, répondre, marquer comme lu et supprimer depuis le panel admin.

import { createClient } from "@supabase/supabase-js";
import { encryptAES } from "@/lib/crypto/aes.server";


async function deriveWebhookSecret(suffix = ""): Promise<string> {
  const base = process.env["SUPABASE_SERVICE_ROLE_KEY"] || "";
  const data = new TextEncoder().encode(`telegram-webhook:v1:${base}`);
  const buf = await crypto.subtle.digest("SHA-256", data);
  const hex = Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
  return suffix ? `${hex.slice(0, 48)}_${suffix}` : hex.slice(0, 56);
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}


async function decrypt(b64: string): Promise<string> {
  const { decryptTelegramToken } = await import("@/lib/server/telegram-token-crypto.server");
  return decryptTelegramToken(b64);
}


type MediaInfo = { media_type: string | null; media_file_id: string | null; fallback: string };

function extractMedia(msg: any): MediaInfo {
  if (msg?.photo?.length) {
    const best = msg.photo[msg.photo.length - 1];
    return { media_type: "photo", media_file_id: best?.file_id || null, fallback: "📷 Photo" };
  }
  if (msg?.video) return { media_type: "video", media_file_id: msg.video.file_id, fallback: "🎬 Vidéo" };
  if (msg?.voice) return { media_type: "voice", media_file_id: msg.voice.file_id, fallback: "🎤 Message vocal" };
  if (msg?.audio) return { media_type: "audio", media_file_id: msg.audio.file_id, fallback: "🎵 Audio" };
  if (msg?.document) return { media_type: "document", media_file_id: msg.document.file_id, fallback: "📎 Document" };
  if (msg?.sticker) return { media_type: "sticker", media_file_id: msg.sticker.file_id, fallback: "🩶 Sticker" };
  if (msg?.animation) return { media_type: "animation", media_file_id: msg.animation.file_id, fallback: "🎞️ GIF" };
  if (msg?.location) return { media_type: "location", media_file_id: null, fallback: "📍 Localisation" };
  if (msg?.contact) return { media_type: "contact", media_file_id: null, fallback: "👤 Contact" };
  return { media_type: null, media_file_id: null, fallback: "" };
}

function preview(text: string, media: MediaInfo): string {
  const base = (text || media.fallback || "").replace(/\s+/g, " ").trim();
  return base.slice(0, 160);
}

// Chiffrement AES-256-GCM de toute donnée journalisée (contenu, identité, payload brut).
// `null` reste `null` pour ne pas casser les colonnes optionnelles.
async function enc(value: string | null | undefined): Promise<string | null> {
  const v = (value ?? "").toString();
  if (!v) return null;
  return await encryptAES(v);
}

// Le payload Telegram brut est chiffré puis stocké dans un enveloppe jsonb.
async function encRaw(payload: unknown): Promise<Record<string, unknown>> {
  return { enc: await encryptAES(JSON.stringify(payload)), v: 1 };
}


export async function handleTelegramSupportWebhook(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok");
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });

  const supabase = createClient<any>(
    process.env["SUPABASE_URL"]!,
    process.env["SUPABASE_SERVICE_ROLE_KEY"]!,
  );

  // Authentifie l'appel : Telegram renvoie le secret défini au setWebhook.
  // Le bot support global utilise le suffixe "support" ; chaque profil
  // secrétariat relié à son propre bot utilise un suffixe dérivé de son id.
  const provided = req.headers.get("X-Telegram-Bot-Api-Secret-Token") || "";
  let forcedProfileId: string | null = null;
  // Secret propre au bot support (kit 4.56.x) + ancien secret conservé.
  const supportBotSecret = await (async () => {
    const key = process.env["AES_ENCRYPTION_KEY"] || "";
    const buf = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(`telegram-webhook:support:${key}`),
    );
    let bin = "";
    for (const b of new Uint8Array(buf)) bin += String.fromCharCode(b);
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  })();
  let authorized =
    timingSafeEqual(provided, supportBotSecret) ||
    timingSafeEqual(provided, await deriveWebhookSecret("support"));

  if (!authorized) {
    const { data: profs } = await supabase
      .from("telegram_secretary_profiles")
      .select("id")
      .not("bot_token_encrypted", "is", null);
    for (const p of profs || []) {
      const s = await deriveWebhookSecret(`p_${String(p.id).replace(/-/g, "").slice(0, 8)}`);
      if (timingSafeEqual(provided, s)) {
        authorized = true;
        forcedProfileId = p.id as string;
        break;
      }
    }
  }
  if (!authorized) {
    return new Response("Unauthorized", { status: 401 });
  }


  let update: any;
  try {
    update = await req.json();
  } catch {
    return new Response(JSON.stringify({ ok: true, ignored: "bad_json" }), {
      headers: { "Content-Type": "application/json" },
    });
  }

  try {
    const { data: cfg } = await supabase
      .from("telegram_config")
      .select("support_bot_token_encrypted, support_bot_enabled")
      .eq("id", 1)
      .maybeSingle();

    // Un bot de profil reste opérationnel même si le bot support global est désactivé.
    if (!forcedProfileId && (!cfg?.support_bot_enabled || !cfg?.support_bot_token_encrypted)) {
      return new Response(JSON.stringify({ ok: true, ignored: "support_bot_disabled" }), {
        headers: { "Content-Type": "application/json" },
      });
    }


    // --- Synchronisation des suppressions faites depuis Telegram ---
    // Telegram envoie deleted_business_messages { business_connection_id, chat, message_ids }
    const del = update.deleted_business_messages;
    if (del?.message_ids?.length) {
      const chatId = Number(del.chat?.id);
      let convId: string | null = null;
      if (chatId) {
        const { data: c } = await supabase
          .from("telegram_support_conversations")
          .select("id")
          .eq("contact_telegram_id", chatId)
          .maybeSingle();
        convId = c?.id ?? null;
      }
      if (!convId && del.business_connection_id) {
        const { data: c } = await supabase
          .from("telegram_support_conversations")
          .select("id")
          .eq("business_connection_id", del.business_connection_id)
          .maybeSingle();
        convId = c?.id ?? null;
      }
      if (convId) {
        await supabase
          .from("telegram_support_messages")
          .update({ is_deleted: true, body: null })
          .eq("conversation_id", convId)
          .in("telegram_message_id", del.message_ids.map((n: any) => Number(n)));
      }
      return new Response(JSON.stringify({ ok: true, deleted: del.message_ids.length }), {
        headers: { "Content-Type": "application/json" },
      });
    }


    // Mode secrétariat (comptes professionnels Telegram) : les échanges arrivent
    // via business_message / edited_business_message et NON via message.
    const businessMsg = update.business_message || update.edited_business_message;
    const msg = update.message || update.edited_message || businessMsg;
    if (!msg?.chat?.id || !msg?.from?.id) {
      return new Response(JSON.stringify({ ok: true, ignored: "no_message" }), {
        headers: { "Content-Type": "application/json" },
      });
    }
    if (msg.from.is_bot) {
      return new Response(JSON.stringify({ ok: true, ignored: "from_bot" }), {
        headers: { "Content-Type": "application/json" },
      });
    }

    const businessConnectionId: string | null = businessMsg?.business_connection_id ?? null;
    // Dans un échange professionnel, chat = le contact ; si l'expéditeur n'est pas
    // le contact, c'est le titulaire du compte qui écrit (message sortant).
    const isOutgoing = !!businessMsg && Number(msg.from.id) !== Number(msg.chat.id);
    const contactId = Number(msg.chat.id);
    const text: string = msg.text || msg.caption || "";
    const media = extractMedia(msg);
    const isEdit = !!(update.edited_message || update.edited_business_message);

    // 4.148.0 — « a démarré ce bot support » (boutons « bot » de la vérification d'abonnement).
    if (!businessMsg && msg.chat.type === "private") {
      const { markBotStarted } = await import("@/lib/telegram-gate/bot-directory.server");
      await markBotStarted(supabase, contactId, forcedProfileId ? `support:${String(forcedProfileId).toLowerCase()}` : "support");
    }


    // --- Résolution du profil "secrétariat" destinataire ---
    // 0) bot propre au profil (secret webhook dédié)
    // 1) via /start <code> (deep link propre à chaque profil)
    // 2) sinon profil par défaut actif
    let profileId: string | null = forcedProfileId;
    const startMatch = /^\/start(?:@\w+)?\s+(\S+)$/.exec(text.trim());
    if (!profileId && startMatch) {
      const code = startMatch[1].replace(/^s_/, "");
      const { data: p } = await supabase
        .from("telegram_secretary_profiles")
        .select("id")
        .eq("code", code)
        .eq("is_active", true)
        .maybeSingle();
      if (p?.id) profileId = p.id;
    }


    // --- Conversation (upsert) ---
    const { data: existing } = await supabase
      .from("telegram_support_conversations")
      .select("id, profile_id, is_blocked, unread_count")
      .eq("contact_telegram_id", contactId)
      .maybeSingle();

    if (!profileId) {
      if (existing?.profile_id) {
        profileId = existing.profile_id;
      } else {
        const { data: def } = await supabase
          .from("telegram_secretary_profiles")
          .select("id")
          .eq("is_active", true)
          .eq("is_default", true)
          .maybeSingle();
        profileId = def?.id ?? null;
      }
    }

    const nowIso = new Date().toISOString();
    // Pour un message sortant (le titulaire écrit), l'identité du contact est celle du chat.
    const who = isOutgoing ? msg.chat : msg.from;
    const contactName = [who.first_name, who.last_name].filter(Boolean).join(" ") || who.title || null;

    // Tout est chiffré avant écriture en base (AES-256-GCM, clé AES_ENCRYPTION_KEY)
    const encUsername = await enc(who.username || null);
    const encName = await enc(contactName);
    const encPreview = await enc(preview(text, media));
    const encBody = await enc(text || null);
    const encFileId = await enc(media.media_file_id);

    // --- Message cité (répondre à) ---
    const rt = msg.reply_to_message || null;
    const rtMedia = rt ? extractMedia(rt) : null;
    const rtText = rt ? (rt.text || rt.caption || rtMedia?.fallback || "") : "";
    const rtAuthor = rt
      ? ([rt.from?.first_name, rt.from?.last_name].filter(Boolean).join(" ")
        || (rt.from?.username ? `@${rt.from.username}` : null))
      : null;
    const encReplyText = await enc(rtText ? rtText.slice(0, 300) : null);
    const encReplyAuthor = await enc(rtAuthor);

    let conversationId = existing?.id as string | undefined;
    if (conversationId) {
      await supabase
        .from("telegram_support_conversations")
        .update({
          profile_id: profileId,
          contact_username: encUsername,
          contact_name: encName,
          chat_type: msg.chat.type || "private",
          last_message_at: nowIso,
          last_message_preview: encPreview,
          unread_count: (existing?.unread_count ?? 0) + (isEdit || isOutgoing ? 0 : 1),
          updated_at: nowIso,
          ...(businessConnectionId ? { business_connection_id: businessConnectionId } : {}),
          ...(isOutgoing ? { owner_telegram_id: Number(msg.from.id) } : {}),
        })
        .eq("id", conversationId);
    } else {
      const { data: created, error: convErr } = await supabase
        .from("telegram_support_conversations")
        .insert({
          profile_id: profileId,
          contact_telegram_id: contactId,
          contact_username: encUsername,
          contact_name: encName,
          chat_type: msg.chat.type || "private",
          last_message_at: nowIso,
          last_message_preview: encPreview,
          unread_count: isOutgoing ? 0 : 1,
          business_connection_id: businessConnectionId,
          owner_telegram_id: isOutgoing ? Number(msg.from.id) : null,
        })
        .select("id")
        .single();
      if (convErr) throw convErr;
      conversationId = created.id;
    }


    // Contact bloqué : on journalise quand même, mais aucune réponse automatique
    const blocked = !!existing?.is_blocked;

    // --- Log du message (contenu chiffré) ---
    if (isEdit) {
      const { data: prevMsg } = await supabase
        .from("telegram_support_messages")
        .select("id")
        .eq("conversation_id", conversationId)
        .eq("telegram_message_id", msg.message_id)
        .maybeSingle();
      if (prevMsg?.id) {
        await supabase
          .from("telegram_support_messages")
          .update({ body: encBody, edited_at: nowIso, raw_update: await encRaw(update) })
          .eq("id", prevMsg.id);
      }
    } else {
      await supabase.from("telegram_support_messages").insert({
        conversation_id: conversationId,
        telegram_message_id: msg.message_id ?? null,
        direction: isOutgoing ? "out" : "in",
        body: encBody,
        media_type: media.media_type,
        media_file_id: encFileId,
        reply_to_message_id: rt?.message_id ?? null,
        reply_to_text: encReplyText,
        reply_to_author: encReplyAuthor,
        raw_update: await encRaw(update),
        is_read: isOutgoing,
      });
      await import("@/lib/telegram-support-live/ping.server").then((m) => m.pingSupportConversation(conversationId));
    }


    // --- Réponse automatique du profil (optionnelle) ---
    if (!blocked && !isEdit && !isOutgoing && profileId) {

      const { data: prof } = await supabase
        .from("telegram_secretary_profiles")
        .select("auto_reply, display_name, bot_token_encrypted")
        .eq("id", profileId)
        .maybeSingle();
      const auto = (prof?.auto_reply || "").trim();
      if (auto) {
        try {
          // Répond depuis le compte relié au profil, sinon depuis le bot support global
          const token = (prof as any)?.bot_token_encrypted
            ? await decrypt((prof as any).bot_token_encrypted)
            : await decrypt(cfg!.support_bot_token_encrypted);

          const sendRes = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              chat_id: contactId,
              text: auto,
              parse_mode: "HTML",
              ...(businessConnectionId ? { business_connection_id: businessConnectionId } : {}),
            }),

          });
          const sent = await sendRes.json().catch(() => ({}));
          if (sent?.ok) {
            await supabase.from("telegram_support_messages").insert({
              conversation_id: conversationId,
              telegram_message_id: sent.result?.message_id ?? null,
              direction: "out",
              body: await enc(auto),
              is_read: true,
            });
            await import("@/lib/telegram-support-live/ping.server").then((m) => m.pingSupportConversation(conversationId));
          }
        } catch (e) {
          console.error("support auto_reply failed:", e);
        }
      }
    }

    // 4.120.0 — Message d'accueil partagé au /start (si activé dans le panel).
    if (!blocked && !isEdit && !isOutgoing && !businessConnectionId && /^\/start(?:@\w+)?(?:\s|$)/.test(text.trim()) && cfg?.support_bot_token_encrypted) {
      try {
        const token = await decrypt(cfg.support_bot_token_encrypted);
        const { sendSharedWelcomeForBot } = await import("./telegram-webhook.server");
        await sendSharedWelcomeForBot(token, contactId, msg.from, "support");
      } catch (e) {
        console.error("support welcome failed:", e);
      }
    }

    return new Response(JSON.stringify({ ok: true }), {
      headers: { "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("telegram-support-webhook error:", e);
    // On répond 200 pour éviter que Telegram ne rejoue en boucle
    return new Response(JSON.stringify({ ok: true, error: String(e) }), {
      headers: { "Content-Type": "application/json" },
    });
  }
}
