/**
 * Commandes de modération dans les groupes/canaux Telegram (bot principal).
 * Portage du comportement du remix F2F Actu : commandes `!xxx` réservées aux
 * administrateurs du chat (+ liste d'utilisateurs autorisés par chat), avec
 * activation/désactivation par commande et par chat.
 */
import { decryptTelegramField } from "@/lib/server/telegram-verify.server";

export const ADMIN_CHAT_COMMAND_IDS = [
  "ban", "unban", "mute", "unmute", "purge", "adminadd", "admindel",
  "pin", "unpin", "unpinall", "setmessage", "getmessage", "user", "giftpoints",
] as const;

export type AdminChatCommandId = (typeof ADMIN_CHAT_COMMAND_IDS)[number];

export const ADMIN_CHAT_COMMANDS: Array<{ id: AdminChatCommandId; label: string; description: string }> = [
  { id: "ban", label: "!ban", description: "Bannir un membre (en réponse, par @pseudo ou par identifiant) et supprimer ses messages." },
  { id: "unban", label: "!unban", description: "Débannir un membre." },
  { id: "mute", label: "!mute", description: "Rendre muet un membre (durée optionnelle : 10m, 2h, 1d)." },
  { id: "unmute", label: "!unmute", description: "Rendre la parole à un membre." },
  { id: "purge", label: "!purge", description: "Supprimer des messages (en réponse : jusqu'au message cité ; avec un membre : tous ses messages)." },
  { id: "adminadd", label: "!adminadd", description: "Promouvoir un membre administrateur." },
  { id: "admindel", label: "!admindel", description: "Retirer les droits d'administrateur." },
  { id: "pin", label: "!pin", description: "Épingler le message cité." },
  { id: "unpin", label: "!unpin", description: "Désépingler le message cité." },
  { id: "unpinall", label: "!unpinall", description: "Désépingler tous les messages du chat." },
  { id: "setmessage", label: "!setmessage", description: "Enregistrer une annonce nommée (texte, boutons, photo)." },
  { id: "getmessage", label: "!getmessage", description: "Publier une annonce enregistrée." },
  { id: "user", label: "!user", description: "Afficher la fiche complète d'un membre." },
  { id: "giftpoints", label: "!giftpoints", description: "Offrir des points au premier membre qui récupère le cadeau (ex : !giftpoints 1000)." },
];

async function telegramFetch(input: string, init: RequestInit = {}, timeoutMs = 8_000) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timeout);
  }
}

async function decryptAES(value: string | null | undefined): Promise<string | null> {
  if (!value) return null;
  return await decryptTelegramField(value);
}

async function decryptTelegramText(value: string | null | undefined): Promise<string | null> {
  if (!value) return null;
  return await decryptTelegramField(value);
}

async function isChatAdmin(tgBase: string, chatId: number, userId: number): Promise<boolean> {
  try {
    const res = await telegramFetch(`${tgBase}/getChatMember`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, user_id: userId }),
    });
    const data = await res.json().catch(() => null);
    const status = data?.ok ? data?.result?.status : null;
    return status === "creator" || status === "administrator";
  } catch (e) {
    console.error("isChatAdmin error", String(e));
    return false;
  }
}

/**
 * Traite une éventuelle commande `!xxx` dans un groupe/canal.
 * Retourne `true` quand la commande a été prise en charge (l'appelant s'arrête là).
 */
export async function handleAdminChatCommand(
  supabase: any,
  message: any,
  tokens: { active: string; main?: string | null; backup?: string | null },
): Promise<boolean> {
  const activeToken = tokens.active;
  const mainToken = tokens.main || null;
  const backupToken = tokens.backup || null;
  const moderationToken: string | null = null;
  void moderationToken;
  const tgBase = `https://api.telegram.org/bot${activeToken}`;
  const chatId = Number(message?.chat?.id);
  if (!chatId) return false;

  try {
        const rawCmdText = (message.text || message.caption || "").trim();
        const cmdMatch = rawCmdText.match(/^!([a-zA-Z]+)(?:\s+([\s\S]+))?$/);
        if (cmdMatch) {
          const cmd = cmdMatch[1].toLowerCase();
          const arg = (cmdMatch[2] || "").trim();
          const senderId = message.from?.id ?? 0;

          // Per-group enable/disable for admin chat commands
          const ADMIN_CMDS = new Set(["ban", "unban", "mute", "unmute", "purge", "adminadd", "admindel", "pin", "unpin", "unpinall", "setmessage", "getmessage", "user"]);
          const extraAllowedSet = new Set<number>();
          if (ADMIN_CMDS.has(cmd)) {
            try {
              const { data: grow } = await supabase
                .from("telegram_groups")
                .select("enabled_chat_commands, allowed_command_users")
                .eq("chat_id", chatId)
                .maybeSingle();
              const flags = (grow?.enabled_chat_commands as Record<string, boolean>) || {};
              // Default to true when not explicitly disabled (backward compat)
              if (flags[cmd] === false) {
                return true;
              }
              const allow = (grow?.allowed_command_users as any[]) || [];
              for (const v of allow) {
                const n = Number(v);
                if (Number.isFinite(n)) extraAllowedSet.add(n);
              }
            } catch (e) { console.error("cmd flag check failed", e); }
          }
          const canRunAdminCmd = async (uid: number): Promise<boolean> => {
            if (!uid) return false;
            if (extraAllowedSet.has(uid)) return true;
            return await isChatAdmin(tgBase, chatId, uid);
          };

          if (cmd === "user") {
            console.log("!user handler invoked", JSON.stringify({ chatId, senderId, arg, hasReply: !!message.reply_to_message }));
            const allBotTokens = Array.from(new Set([activeToken, mainToken, backupToken, (moderationToken as string | null)].filter(Boolean))) as string[];
            const threadId = (message as any).message_thread_id || null;
            const reply = async (txt: string) => {
              try {
                const r = await telegramFetch(`${tgBase}/sendMessage`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ chat_id: chatId, text: txt, parse_mode: "HTML", disable_web_page_preview: true, ...(threadId ? { message_thread_id: threadId } : {}) }),
                });
                const j = await r.json().catch(() => null);
                if (!j?.ok) console.log("!user reply failed", JSON.stringify(j));
              } catch (e) { console.log("!user reply throw", String(e)); }
            };

            const senderIsAdmin = await canRunAdminCmd(senderId);
            if (!senderIsAdmin) {
              await reply("🚫 Réservé aux administrateurs.");
              return true;
            }

            // Resolve target
            let targetId: number | null = null;
            let tUser: any = null;
            if (message.reply_to_message?.from) {
              tUser = message.reply_to_message.from;
              targetId = Number(tUser.id);
            } else if (arg) {
              const numeric = arg.replace(/^@/, "").trim();
              if (/^-?\d+$/.test(numeric)) {
                targetId = Number(numeric);
              } else {
                const wanted = numeric.replace(/^@/, "").toLowerCase();
                try {
                  const { data: rows } = await supabase
                    .from("telegram_interactions")
                    .select("chat_id, username, first_name, last_name, language_code, first_seen_at")
                    .not("username", "is", null)
                    .limit(5000);
                  for (const r of (rows || []) as any[]) {
                    try {
                      const u = await decryptTelegramText(r.username);
                      if (u && u.toLowerCase().replace(/^@/, "") === wanted) {
                        targetId = Number(r.chat_id);
                        let fn: string | null = null, ln: string | null = null;
                        try { fn = await decryptTelegramText(r.first_name); } catch {}
                        try { ln = await decryptTelegramText(r.last_name); } catch {}
                        const lc = await decryptTelegramText(r.language_code);
                        tUser = { id: targetId, username: u, first_name: fn, last_name: ln, language_code: lc || null };
                        break;
                      }
                    } catch {}
                  }
                } catch (e) { console.error("!user username lookup failed", e); }
              }
            }

            if (!targetId) {
              await reply("⚠️ Utilisation : <code>!user</code> en réponse à un message, ou <code>!user &lt;user_id&gt;</code>, ou <code>!user @username</code>");
              return true;
            }

            // Enrich via getChatMember (always, to get status + admin perms + custom_title)
            let memberInfo: any = null;
            for (const tk of allBotTokens) {
              try {
                const r = await telegramFetch(`https://api.telegram.org/bot${tk}/getChatMember`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ chat_id: chatId, user_id: targetId }),
                });
                const j = await r.json();
                if (j?.ok && j?.result) {
                  memberInfo = j.result;
                  if (j.result.user) tUser = { ...(tUser || {}), ...j.result.user };
                  break;
                }
              } catch {}
            }

            // Fetch profile photos count
            let photoCount = 0;
            for (const tk of allBotTokens) {
              try {
                const r = await telegramFetch(`https://api.telegram.org/bot${tk}/getUserProfilePhotos`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ user_id: targetId, limit: 1 }),
                });
                const j = await r.json();
                if (j?.ok && typeof j?.result?.total_count === "number") { photoCount = j.result.total_count; break; }
              } catch {}
            }

            // Pull interactions row for first_seen_at (Telegram bot first contact)
            let firstSeenBot: string | null = null;
            let lang: string | null = tUser?.language_code || null;
            try {
              const { data: ir } = await supabase
                .from("telegram_interactions")
                .select("first_seen_at, language_code, first_name, last_name, username")
                .eq("chat_id", targetId)
                .maybeSingle();
              if (ir) {
                firstSeenBot = ir.first_seen_at || null;
                if (!lang) lang = await decryptTelegramText(ir.language_code);
                if (!tUser?.first_name && ir.first_name) { try { tUser = { ...(tUser || {}), first_name: await decryptTelegramText(ir.first_name) }; } catch {} }
                if (!tUser?.last_name && ir.last_name) { try { tUser = { ...(tUser || {}), last_name: await decryptTelegramText(ir.last_name) }; } catch {} }
                if (!tUser?.username && ir.username) { try { tUser = { ...(tUser || {}), username: await decryptTelegramText(ir.username) }; } catch {} }
              }
            } catch {}

            // Joined this group/channel: min(sent_at) in telegram_group_messages
            let joinedAt: string | null = null;
            try {
              const { data: jr } = await supabase
                .from("telegram_group_messages")
                .select("sent_at")
                .eq("chat_id", chatId)
                .eq("user_id", targetId)
                .order("sent_at", { ascending: true })
                .limit(1)
                .maybeSingle();
              if (jr?.sent_at) joinedAt = jr.sent_at;
            } catch {}

            // Estimate Telegram registration year from user_id (well-known approximation)
            const estimateRegistration = (uid: number): string => {
              const table: Array<[number, string]> = [
                [100000000, "fin 2013"],
                [200000000, "août 2016"],
                [300000000, "fin 2017"],
                [400000000, "été 2018"],
                [500000000, "mi 2019"],
                [700000000, "fin 2019"],
                [900000000, "mi 2020"],
                [1100000000, "fin 2020"],
                [1300000000, "mi 2021"],
                [1700000000, "fin 2021"],
                [2000000000, "mi 2022"],
                [5000000000, "2023"],
                [6500000000, "2024"],
                [7500000000, "2025"],
              ];
              for (const [thr, label] of table) {
                if (uid < thr) return `≈ ${label}`;
              }
              return "≈ 2026+";
            };

            const fmtDate = (iso: string | null): string => {
              if (!iso) return "—";
              try {
                const d = new Date(iso);
                return d.toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
              } catch { return iso; }
            };

            const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
            const fullName = [tUser?.first_name, tUser?.last_name].filter(Boolean).join(" ") || "—";
            const unameLine = tUser?.username ? `@${esc(tUser.username)}` : "—";
            const idLine = `<code>${targetId}</code>`;
            const regEstimate = estimateRegistration(Number(targetId));

            const statusLabels: Record<string, string> = {
              creator: "Créateur 👑",
              administrator: "Administrateur",
              member: "Membre",
              restricted: "Restreint",
              left: "Parti",
              kicked: "Banni",
            };
            const statusLine = memberInfo?.status ? (statusLabels[memberInfo.status] || memberInfo.status) : "—";
            const isBot = tUser?.is_bot ? "Oui 🤖" : "Non";
            const isPremium = tUser?.is_premium ? "Oui ⭐" : "Non";
            const attachMenu = tUser?.added_to_attachment_menu ? "Oui" : "Non";
            const customTitle = memberInfo?.custom_title ? esc(memberInfo.custom_title) : "—";
            const isAnon = memberInfo?.is_anonymous ? "Oui" : "Non";
            const untilDate = memberInfo?.until_date && memberInfo.until_date > 0
              ? fmtDate(new Date(memberInfo.until_date * 1000).toISOString())
              : "—";

            // Admin permissions summary
            const permKeys: Array<[string, string]> = [
              ["can_manage_chat", "Gérer le chat"],
              ["can_delete_messages", "Supprimer messages"],
              ["can_manage_video_chats", "Gérer visio"],
              ["can_restrict_members", "Restreindre membres"],
              ["can_promote_members", "Promouvoir membres"],
              ["can_change_info", "Modifier infos"],
              ["can_invite_users", "Inviter"],
              ["can_post_messages", "Publier"],
              ["can_edit_messages", "Éditer messages"],
              ["can_pin_messages", "Épingler"],
              ["can_manage_topics", "Gérer topics"],
            ];
            const grantedPerms = memberInfo
              ? permKeys.filter(([k]) => memberInfo[k] === true).map(([, l]) => l)
              : [];

            // Delete the original !user command for cleanliness
            try {
              await telegramFetch(`${tgBase}/deleteMessage`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ chat_id: chatId, message_id: message.message_id }),
              });
            } catch {}

            const lines = [
              `👤 <b>USER INFOS</b>`,
              ``,
              `Nom : ${esc(fullName)}`,
              `Username : ${unameLine}`,
              `User ID : ${idLine}`,
              `Bot : ${isBot}`,
              `Premium : ${isPremium}`,
              `Menu d'attachement : ${attachMenu}`,
              `Langue : ${lang ? esc(lang) : "—"}`,
              `Photos de profil : ${photoCount}`,
              `Inscription : ${regEstimate}`,
              ``,
              `📌 <b>Dans ce groupe</b>`,
              `Statut : ${statusLine}`,
              `Titre personnalisé : ${customTitle}`,
              `Anonyme : ${isAnon}`,
              `Jusqu'au : ${untilDate}`,
              ...(grantedPerms.length ? [`Permissions : ${grantedPerms.map(esc).join(", ")}`] : []),
              ``,
              `A rejoint :`,
              `${joinedAt ? fmtDate(joinedAt) : "Non enregistré (avant l'arrivée du bot ou aucun message)"}`,
              ``,
              `Vu par le bot : ${fmtDate(firstSeenBot)}`,
            ];
            await reply(lines.join("\n"));
            return true;
          }

          if (cmd === "unban") {
            const allBotTokens = Array.from(new Set([activeToken, mainToken, backupToken, (moderationToken as string | null)].filter(Boolean))) as string[];

            const reply = async (txt: string) => {
              try {
                const r = await telegramFetch(`${tgBase}/sendMessage`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ chat_id: chatId, text: txt, parse_mode: "HTML", reply_to_message_id: message.message_id }),
                }).then((x) => x.json()).catch(() => null);
                const sentId = r?.result?.message_id;
                if (sentId) {
                  setTimeout(() => {
                    fetch(`${tgBase}/deleteMessage`, {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ chat_id: chatId, message_id: sentId }),
                    }).catch(() => {});
                  }, 10000);
                }
              } catch {}
            };

            const senderIsAdmin = await canRunAdminCmd(senderId);
            if (!senderIsAdmin) {
              await reply("🚫 Réservé aux administrateurs.");
              return true;
            }

            let targetId: number | null = null;
            let targetUsername: string | null = null;
            let targetFirstName: string | null = null;

            if (message.reply_to_message?.from) {
              targetId = Number(message.reply_to_message.from.id);
              targetUsername = message.reply_to_message.from.username || null;
              targetFirstName = message.reply_to_message.from.first_name || null;
            } else if (arg) {
              const numeric = arg.replace(/^@/, "").trim();
              if (/^-?\d+$/.test(numeric)) {
                targetId = Number(numeric);
              } else {
                const wanted = numeric.replace(/^@/, "").toLowerCase();
                try {
                  const { data: rows } = await supabase
                    .from("telegram_interactions")
                    .select("chat_id, username, first_name")
                    .not("username", "is", null)
                    .limit(5000);
                  for (const r of (rows || []) as any[]) {
                    try {
                      const u = r.username ? await decryptAES(r.username) : null;
                      if (u && u.toLowerCase().replace(/^@/, "") === wanted) {
                        targetId = Number(r.chat_id);
                        targetUsername = u;
                        try { targetFirstName = r.first_name ? await decryptAES(r.first_name) : null; } catch {}
                        break;
                      }
                    } catch { /* skip */ }
                  }
                } catch (e) { console.error("unban username lookup failed", e); }
              }
            }

            if (!targetId) {
              await reply("⚠️ Utilisation : <code>!unban</code> en réponse à un message, ou <code>!unban &lt;user_id&gt;</code>, ou <code>!unban @username</code>");
              return true;
            }

            // Unban from this group: try every available bot until one succeeds.
            let unbanOk = false;
            let unbanErr: string | null = null;
            for (const tk of allBotTokens) {
              try {
                const r = await telegramFetch(`https://api.telegram.org/bot${tk}/unbanChatMember`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ chat_id: chatId, user_id: targetId, only_if_banned: true }),
                });
                const j = await r.json().catch(() => null);
                if (j?.ok) { unbanOk = true; break; }
                unbanErr = j?.description || `HTTP ${r.status}`;
              } catch (e) { unbanErr = String(e); }
            }

            if (!unbanOk) {
              await reply(`❌ Échec du déban : ${unbanErr || "aucun bot autorisé"}`);
              return true;
            }

            // Lift ban in the admin panel if user is tracked.
            try {
              const { data: existing } = await supabase
                .from("telegram_interactions")
                .select("chat_id")
                .eq("chat_id", targetId)
                .maybeSingle();
              if (existing) {
                await supabase.from("telegram_interactions")
                  .update({ is_banned: false, ban_reason: null, ban_until: null, banned_at: null })
                  .eq("chat_id", targetId);
              }
            } catch (e) { console.error("unban: clear interactions failed", e); }

            // Delete the original !unban command message
            try {
              await telegramFetch(`${tgBase}/deleteMessage`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ chat_id: chatId, message_id: message.message_id }),
              });
            } catch {}

            const label = targetUsername ? `@${targetUsername.replace(/^@/, "")}` : (targetFirstName || `<code>${targetId}</code>`);
            await reply(`✅ ${label} a été débanni du groupe.`);
            return true;
          }

          if (cmd === "adminadd" || cmd === "admindel") {
            const allBotTokens = Array.from(new Set([activeToken, mainToken, backupToken, (moderationToken as string | null)].filter(Boolean))) as string[];

            const reply = async (txt: string) => {
              try {
                const r = await telegramFetch(`${tgBase}/sendMessage`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ chat_id: chatId, text: txt, parse_mode: "HTML", reply_to_message_id: message.message_id }),
                }).then((x) => x.json()).catch(() => null);
                const sentId = r?.result?.message_id;
                if (sentId) {
                  setTimeout(() => {
                    fetch(`${tgBase}/deleteMessage`, {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ chat_id: chatId, message_id: sentId }),
                    }).catch(() => {});
                  }, 10000);
                }
              } catch {}
            };

            const senderIsAdmin = await canRunAdminCmd(senderId);
            if (!senderIsAdmin) {
              await reply("🚫 Réservé aux administrateurs.");
              return true;
            }

            let targetId: number | null = null;
            let targetUser: any = null;

            if (message.reply_to_message?.from) {
              targetUser = message.reply_to_message.from;
              targetId = Number(targetUser.id);
            } else if (arg) {
              const numeric = arg.replace(/^@/, "").trim();
              if (/^-?\d+$/.test(numeric)) {
                targetId = Number(numeric);
              } else {
                const wanted = numeric.replace(/^@/, "").toLowerCase();
                try {
                  const { data: rows } = await supabase
                    .from("telegram_interactions")
                    .select("chat_id, username, first_name, last_name")
                    .not("username", "is", null)
                    .limit(5000);
                  for (const r of (rows || []) as any[]) {
                    try {
                      const u = r.username ? await decryptAES(r.username) : null;
                      if (u && u.toLowerCase().replace(/^@/, "") === wanted) {
                        targetId = Number(r.chat_id);
                        let fn: string | null = null, ln: string | null = null;
                        try { fn = r.first_name ? await decryptAES(r.first_name) : null; } catch {}
                        try { ln = r.last_name ? await decryptAES(r.last_name) : null; } catch {}
                        targetUser = { id: targetId, username: u, first_name: fn, last_name: ln };
                        break;
                      }
                    } catch { /* skip */ }
                  }
                } catch (e) { console.error(`${cmd} username lookup failed`, e); }
              }
            }

            if (!targetId) {
              await reply(`⚠️ Utilisation : <code>!${cmd}</code> en réponse à un message, ou <code>!${cmd} &lt;user_id&gt;</code>, ou <code>!${cmd} @username</code>`);
              return true;
            }

            // Load current allowed list + meta
            const { data: grow2 } = await supabase
              .from("telegram_groups")
              .select("allowed_command_users, allowed_command_users_meta")
              .eq("chat_id", chatId)
              .maybeSingle();
            const currentIds: number[] = Array.isArray(grow2?.allowed_command_users)
              ? (grow2!.allowed_command_users as any[]).map((v) => Number(v)).filter((n) => Number.isFinite(n))
              : [];
            const currentMeta: any[] = Array.isArray(grow2?.allowed_command_users_meta)
              ? (grow2!.allowed_command_users_meta as any[])
              : [];

            if (cmd === "admindel") {
              if (!currentIds.includes(targetId)) {
                await reply(`ℹ️ Cet utilisateur n'est pas dans la liste des admins commandes.`);
                return true;
              }
              const nextIds = currentIds.filter((n) => n !== targetId);
              const nextMeta = currentMeta.filter((m: any) => Number(m?.user_id) !== targetId);
              await supabase
                .from("telegram_groups")
                .update({ allowed_command_users: nextIds, allowed_command_users_meta: nextMeta })
                .eq("chat_id", chatId);
              try {
                await telegramFetch(`${tgBase}/deleteMessage`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ chat_id: chatId, message_id: message.message_id }),
                });
              } catch {}
              const lbl = targetUser?.username ? `@${targetUser.username}` : (targetUser?.first_name || `<code>${targetId}</code>`);
              await reply(`✅ ${lbl} a été retiré des admins commandes.`);
              return true;
            }

            // adminadd
            if (currentIds.includes(targetId)) {
              await reply(`ℹ️ Cet utilisateur est déjà dans la liste.`);
              return true;
            }
            if (currentIds.length >= 200) {
              await reply(`⚠️ Limite atteinte (200 utilisateurs max).`);
              return true;
            }

            // Try to enrich with a getChatMember if we don't have the user object yet
            if (!targetUser?.username && !targetUser?.first_name) {
              for (const tk of allBotTokens) {
                try {
                  const r = await telegramFetch(`https://api.telegram.org/bot${tk}/getChatMember`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ chat_id: chatId, user_id: targetId }),
                  });
                  const j = await r.json();
                  if (j?.ok && j?.result?.user) { targetUser = j.result.user; break; }
                } catch {}
              }
            }

            const newMetaEntry: any = {
              user_id: targetId,
              username: targetUser?.username || null,
              first_name: targetUser?.first_name || null,
              last_name: targetUser?.last_name || null,
              photo_url: null,
              resolved: !!(targetUser?.username || targetUser?.first_name),
              resolved_at: new Date().toISOString(),
            };

            const nextIds = [...currentIds, targetId];
            const nextMeta = [...currentMeta.filter((m: any) => Number(m?.user_id) !== targetId), newMetaEntry];

            await supabase
              .from("telegram_groups")
              .update({ allowed_command_users: nextIds, allowed_command_users_meta: nextMeta })
              .eq("chat_id", chatId);

            try {
              await telegramFetch(`${tgBase}/deleteMessage`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ chat_id: chatId, message_id: message.message_id }),
              });
            } catch {}

            const lbl = targetUser?.username ? `@${targetUser.username}` : (targetUser?.first_name || `<code>${targetId}</code>`);
            await reply(`✅ ${lbl} peut maintenant utiliser les commandes admin dans ce ${message.chat.type === "channel" ? "canal" : "groupe"}.`);
            return true;
          }

          if (cmd === "purge") {
            const allBotTokens = Array.from(new Set([activeToken, mainToken, backupToken, (moderationToken as string | null)].filter(Boolean))) as string[];

            const reply = async (txt: string) => {
              try {
                const r = await telegramFetch(`${tgBase}/sendMessage`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ chat_id: chatId, text: txt, parse_mode: "HTML", reply_to_message_id: message.message_id }),
                }).then((x) => x.json()).catch(() => null);
                const sentId = r?.result?.message_id;
                if (sentId) {
                  setTimeout(() => {
                    fetch(`${tgBase}/deleteMessage`, {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ chat_id: chatId, message_id: sentId }),
                    }).catch(() => {});
                  }, 10000);
                }
              } catch {}
            };

            const senderIsAdmin = await canRunAdminCmd(senderId);
            if (!senderIsAdmin) {
              await reply("🚫 Réservé aux administrateurs.");
              return true;
            }

            // Determine purge mode:
            //   mode = "user"      → delete every tracked message from a specific user
            //   mode = "lastN"     → delete the last N tracked messages in the chat
            //   mode = "all"       → delete every tracked message in the chat
            type PurgeMode = "user" | "lastN" | "all";
            let mode: PurgeMode = "all";
            let targetUserId: number | null = null;
            let targetLabel: string | null = null;
            let lastN = 0;

            if (message.reply_to_message?.from && !arg) {
              mode = "user";
              targetUserId = Number(message.reply_to_message.from.id);
              targetLabel = message.reply_to_message.from.username
                ? `@${message.reply_to_message.from.username}`
                : (message.reply_to_message.from.first_name || `<code>${targetUserId}</code>`);
            } else if (arg) {
              const trimmed = arg.trim();
              if (/^\d+$/.test(trimmed) && !trimmed.startsWith("@")) {
                // Heuristic: small number → "last N", big number → user_id (Telegram user ids are large)
                const n = Number(trimmed);
                if (n > 0 && n <= 1000) {
                  mode = "lastN";
                  lastN = n;
                } else {
                  mode = "user";
                  targetUserId = n;
                  targetLabel = `<code>${n}</code>`;
                }
              } else {
                // username
                mode = "user";
                const wanted = trimmed.replace(/^@/, "").toLowerCase();
                try {
                  const { data: rows } = await supabase
                    .from("telegram_interactions")
                    .select("chat_id, username, first_name")
                    .not("username", "is", null)
                    .limit(5000);
                  for (const r of (rows || []) as any[]) {
                    try {
                      const u = r.username ? await decryptAES(r.username) : null;
                      if (u && u.toLowerCase().replace(/^@/, "") === wanted) {
                        targetUserId = Number(r.chat_id);
                        targetLabel = `@${u.replace(/^@/, "")}`;
                        break;
                      }
                    } catch { /* skip */ }
                  }
                } catch (e) { console.error("purge username lookup failed", e); }
                if (!targetUserId) {
                  await reply(`⚠️ Utilisateur introuvable : <code>${trimmed}</code>`);
                  return true;
                }
              }
            }

            // Build the list of message ids to delete from our tracking table.
            let query = supabase
              .from("telegram_group_messages")
              .select("message_id")
              .eq("chat_id", chatId);
            if (mode === "user" && targetUserId) query = query.eq("user_id", targetUserId);
            query = query.order("sent_at", { ascending: false });
            if (mode === "lastN") query = query.limit(lastN);
            else query = query.limit(5000);

            const { data: msgs } = await query;
            const ids = (msgs || []).map((m: any) => Number(m.message_id)).filter(Boolean);

            // Also delete the original !purge command message
            const extraToDelete = [Number(message.message_id)];

            let deletedCount = 0;
            for (const mid of [...ids, ...extraToDelete]) {
              for (const tk of allBotTokens) {
                try {
                  const r = await telegramFetch(`https://api.telegram.org/bot${tk}/deleteMessage`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ chat_id: chatId, message_id: mid }),
                  });
                  const j = await r.json().catch(() => null);
                  if (j?.ok) { deletedCount++; break; }
                } catch { /* try next bot */ }
              }
            }

            // Clean tracker rows we just processed
            try {
              if (ids.length > 0) {
                if (mode === "user" && targetUserId) {
                  if (mode === "user") {
                    await supabase.from("telegram_group_messages")
                      .delete()
                      .eq("chat_id", chatId)
                      .eq("user_id", targetUserId);
                  }
                } else if (mode === "all") {
                  await supabase.from("telegram_group_messages")
                    .delete()
                    .eq("chat_id", chatId);
                } else {
                  // lastN: delete only the specific message ids
                  await supabase.from("telegram_group_messages")
                    .delete()
                    .eq("chat_id", chatId)
                    .in("message_id", ids);
                }
              }
            } catch (e) { console.error("purge: tracker cleanup failed", e); }

            const summary =
              mode === "user"
                ? `🧹 ${deletedCount} message${deletedCount > 1 ? "s" : ""} de ${targetLabel} supprimé${deletedCount > 1 ? "s" : ""}.`
                : mode === "lastN"
                ? `🧹 ${deletedCount} dernier${deletedCount > 1 ? "s" : ""} message${deletedCount > 1 ? "s" : ""} supprimé${deletedCount > 1 ? "s" : ""}.`
                : `🧹 ${deletedCount} message${deletedCount > 1 ? "s" : ""} supprimé${deletedCount > 1 ? "s" : ""}.`;
            await reply(summary);
            return true;
          }

          if (cmd === "ban") {
            const allBotTokens = Array.from(new Set([activeToken, mainToken, backupToken, (moderationToken as string | null)].filter(Boolean))) as string[];

            // Helper: send + auto-delete a short status reply
            const reply = async (txt: string) => {
              try {
                const r = await telegramFetch(`${tgBase}/sendMessage`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ chat_id: chatId, text: txt, parse_mode: "HTML", reply_to_message_id: message.message_id }),
                }).then((x) => x.json()).catch(() => null);
                const sentId = r?.result?.message_id;
                if (sentId) {
                  setTimeout(() => {
                    fetch(`${tgBase}/deleteMessage`, {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ chat_id: chatId, message_id: sentId }),
                    }).catch(() => {});
                  }, 10000);
                }
              } catch {}
            };

            // Only chat admins can ban
            const senderIsAdmin = await canRunAdminCmd(senderId);
            if (!senderIsAdmin) {
              await reply("🚫 Réservé aux administrateurs.");
              return true;
            }

            // Resolve target user
            let targetId: number | null = null;
            let targetUsername: string | null = null;
            let targetFirstName: string | null = null;

            if (message.reply_to_message?.from) {
              targetId = Number(message.reply_to_message.from.id);
              targetUsername = message.reply_to_message.from.username || null;
              targetFirstName = message.reply_to_message.from.first_name || null;
            } else if (arg) {
              const numeric = arg.replace(/^@/, "").trim();
              if (/^-?\d+$/.test(numeric)) {
                targetId = Number(numeric);
              } else {
                // Resolve @username by scanning telegram_interactions (usernames are AES-encrypted)
                const wanted = numeric.replace(/^@/, "").toLowerCase();
                try {
                  const { data: rows } = await supabase
                    .from("telegram_interactions")
                    .select("chat_id, username, first_name")
                    .not("username", "is", null)
                    .limit(5000);
                  for (const r of (rows || []) as any[]) {
                    try {
                      const u = r.username ? await decryptAES(r.username) : null;
                      if (u && u.toLowerCase().replace(/^@/, "") === wanted) {
                        targetId = Number(r.chat_id);
                        targetUsername = u;
                        try { targetFirstName = r.first_name ? await decryptAES(r.first_name) : null; } catch {}
                        break;
                      }
                    } catch { /* skip */ }
                  }
                } catch (e) { console.error("ban username lookup failed", e); }
              }
            }

            if (!targetId) {
              await reply("⚠️ Utilisation : <code>!ban</code> en réponse à un message, ou <code>!ban &lt;user_id&gt;</code>, ou <code>!ban @username</code>");
              return true;
            }

            // Don't allow banning chat admins
            const targetIsAdmin = await isChatAdmin(tgBase, chatId, targetId);
            if (targetIsAdmin) {
              await reply("🚫 Impossible de bannir un administrateur.");
              return true;
            }

            // Ban from this group: try every available bot until one succeeds
            let banOk = false;
            let banErr: string | null = null;
            for (const tk of allBotTokens) {
              try {
                const r = await telegramFetch(`https://api.telegram.org/bot${tk}/banChatMember`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ chat_id: chatId, user_id: targetId, revoke_messages: true }),
                });
                const j = await r.json().catch(() => null);
                if (j?.ok) { banOk = true; break; }
                banErr = j?.description || `HTTP ${r.status}`;
              } catch (e) { banErr = String(e); }
            }

            if (!banOk) {
              await reply(`❌ Échec du ban : ${banErr || "aucun bot autorisé"}`);
              return true;
            }

            // Delete every tracked message from this user in this chat.
            // (revoke_messages: true already does this in supergroups, but we
            // also delete explicitly for regular groups and as a belt-and-braces.)
            let deletedCount = 0;
            try {
              const { data: msgs } = await supabase
                .from("telegram_group_messages")
                .select("message_id")
                .eq("chat_id", chatId)
                .eq("user_id", targetId)
                .limit(2000);
              const ids = (msgs || []).map((m: any) => Number(m.message_id)).filter(Boolean);
              for (const mid of ids) {
                for (const tk of allBotTokens) {
                  try {
                    const r = await telegramFetch(`https://api.telegram.org/bot${tk}/deleteMessage`, {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ chat_id: chatId, message_id: mid }),
                    });
                    const j = await r.json().catch(() => null);
                    if (j?.ok) { deletedCount++; break; }
                  } catch { /* try next bot */ }
                }
              }
              if (ids.length > 0) {
                await supabase.from("telegram_group_messages")
                  .delete()
                  .eq("chat_id", chatId)
                  .eq("user_id", targetId);
              }
            } catch (e) { console.error("ban: bulk delete msgs failed", e); }

            // If user is in our telegram users, mark them banned in the admin panel.
            try {
              const { data: existing } = await supabase
                .from("telegram_interactions")
                .select("chat_id")
                .eq("chat_id", targetId)
                .maybeSingle();
              if (existing) {
                await supabase.from("telegram_interactions")
                  .update({
                    is_banned: true,
                    ban_reason: `Banni via !ban dans ${message.chat.title || chatId}`,
                    ban_until: null,
                    banned_at: new Date().toISOString(),
                  })
                  .eq("chat_id", targetId);
              }
              try {
                const { reportTelegramBan } = await import("@/lib/pmv2-ban-report.server");
                await reportTelegramBan(targetId, {
                  banned: true,
                  reason: `Banni via !ban dans ${message.chat.title || chatId}`,
                });
              } catch {}
            } catch (e) { console.error("ban: mark interactions failed", e); }


            // Delete the original !ban command message for cleanliness
            try {
              await telegramFetch(`${tgBase}/deleteMessage`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ chat_id: chatId, message_id: message.message_id }),
              });
            } catch {}

            const label = targetUsername ? `@${targetUsername.replace(/^@/, "")}` : (targetFirstName || `<code>${targetId}</code>`);
            const delNote = deletedCount > 0 ? ` (${deletedCount} message${deletedCount > 1 ? "s" : ""} supprimé${deletedCount > 1 ? "s" : ""})` : "";
            await reply(`✅ ${label} a été banni du groupe.${delNote}`);
            return true;
          }

          if (cmd === "mute" || cmd === "unmute") {
            const allBotTokens = Array.from(new Set([activeToken, mainToken, backupToken, (moderationToken as string | null)].filter(Boolean))) as string[];

            const reply = async (txt: string) => {
              try {
                const r = await telegramFetch(`${tgBase}/sendMessage`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ chat_id: chatId, text: txt, parse_mode: "HTML", reply_to_message_id: message.message_id }),
                }).then((x) => x.json()).catch(() => null);
                const sentId = r?.result?.message_id;
                if (sentId) {
                  setTimeout(() => {
                    fetch(`${tgBase}/deleteMessage`, {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ chat_id: chatId, message_id: sentId }),
                    }).catch(() => {});
                  }, 10000);
                }
              } catch {}
            };

            const senderIsAdmin = await canRunAdminCmd(senderId);
            if (!senderIsAdmin) {
              await reply("🚫 Réservé aux administrateurs.");
              return true;
            }

            let targetId: number | null = null;
            let targetUsername: string | null = null;
            let targetFirstName: string | null = null;

            if (message.reply_to_message?.from) {
              targetId = Number(message.reply_to_message.from.id);
              targetUsername = message.reply_to_message.from.username || null;
              targetFirstName = message.reply_to_message.from.first_name || null;
            } else if (arg) {
              const numeric = arg.replace(/^@/, "").trim();
              if (/^-?\d+$/.test(numeric)) {
                targetId = Number(numeric);
              } else {
                const wanted = numeric.replace(/^@/, "").toLowerCase();
                try {
                  const { data: rows } = await supabase
                    .from("telegram_interactions")
                    .select("chat_id, username, first_name")
                    .not("username", "is", null)
                    .limit(5000);
                  for (const r of (rows || []) as any[]) {
                    try {
                      const u = r.username ? await decryptAES(r.username) : null;
                      if (u && u.toLowerCase().replace(/^@/, "") === wanted) {
                        targetId = Number(r.chat_id);
                        targetUsername = u;
                        try { targetFirstName = r.first_name ? await decryptAES(r.first_name) : null; } catch {}
                        break;
                      }
                    } catch { /* skip */ }
                  }
                } catch (e) { console.error(`${cmd} username lookup failed`, e); }
              }
            }

            if (!targetId) {
              await reply(`⚠️ Utilisation : <code>!${cmd}</code> en réponse à un message, ou <code>!${cmd} &lt;user_id&gt;</code>, ou <code>!${cmd} @username</code>`);
              return true;
            }

            const targetIsAdmin = await isChatAdmin(tgBase, chatId, targetId);
            if (targetIsAdmin) {
              await reply(`🚫 Impossible de ${cmd === "mute" ? "mute" : "unmute"} un administrateur.`);
              return true;
            }

            const permissions = cmd === "mute"
              ? {
                  can_send_messages: false,
                  can_send_audios: false,
                  can_send_documents: false,
                  can_send_photos: false,
                  can_send_videos: false,
                  can_send_video_notes: false,
                  can_send_voice_notes: false,
                  can_send_polls: false,
                  can_send_other_messages: false,
                  can_add_web_page_previews: false,
                  can_change_info: false,
                  can_invite_users: false,
                  can_pin_messages: false,
                  can_manage_topics: false,
                }
              : {
                  can_send_messages: true,
                  can_send_audios: true,
                  can_send_documents: true,
                  can_send_photos: true,
                  can_send_videos: true,
                  can_send_video_notes: true,
                  can_send_voice_notes: true,
                  can_send_polls: true,
                  can_send_other_messages: true,
                  can_add_web_page_previews: true,
                  can_change_info: false,
                  can_invite_users: true,
                  can_pin_messages: false,
                  can_manage_topics: false,
                };

            let ok = false;
            let err: string | null = null;
            for (const tk of allBotTokens) {
              try {
                const r = await telegramFetch(`https://api.telegram.org/bot${tk}/restrictChatMember`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ chat_id: chatId, user_id: targetId, permissions }),
                });
                const j = await r.json().catch(() => null);
                if (j?.ok) { ok = true; break; }
                err = j?.description || `HTTP ${r.status}`;
              } catch (e) { err = String(e); }
            }

            if (!ok) {
              await reply(`❌ Échec : ${err || "aucun bot autorisé"}`);
              return true;
            }

            try {
              await telegramFetch(`${tgBase}/deleteMessage`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ chat_id: chatId, message_id: message.message_id }),
              });
            } catch {}

            const label = targetUsername ? `@${targetUsername.replace(/^@/, "")}` : (targetFirstName || `<code>${targetId}</code>`);
            await reply(cmd === "mute" ? `🔇 ${label} a été mute.` : `🔊 ${label} peut à nouveau parler.`);
            return true;
          }

          if (cmd === "pin") {
            const allBotTokens = Array.from(new Set([activeToken, mainToken, backupToken, (moderationToken as string | null)].filter(Boolean))) as string[];

            const reply = async (txt: string) => {
              try {
                const r = await telegramFetch(`${tgBase}/sendMessage`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ chat_id: chatId, text: txt, parse_mode: "HTML", reply_to_message_id: message.message_id }),
                }).then((x) => x.json()).catch(() => null);
                const sentId = r?.result?.message_id;
                if (sentId) {
                  setTimeout(() => {
                    fetch(`${tgBase}/deleteMessage`, {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ chat_id: chatId, message_id: sentId }),
                    }).catch(() => {});
                  }, 10000);
                }
              } catch {}
            };

            const senderIsAdmin = await canRunAdminCmd(senderId);
            if (!senderIsAdmin) {
              await reply("🚫 Réservé aux administrateurs.");
              return true;
            }

            const replyToId = message.reply_to_message?.message_id;
            if (!replyToId) {
              await reply("⚠️ Utilise <code>!pin</code> en réponse au message que tu veux épingler.");
              return true;
            }

            let pinOk = false;
            let pinErr: string | null = null;
            for (const tk of allBotTokens) {
              try {
                const r = await telegramFetch(`https://api.telegram.org/bot${tk}/pinChatMessage`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ chat_id: chatId, message_id: replyToId, disable_notification: false }),
                });
                const j = await r.json().catch(() => null);
                if (j?.ok) { pinOk = true; break; }
                pinErr = j?.description || `HTTP ${r.status}`;
              } catch (e) { pinErr = String(e); }
            }

            if (!pinOk) {
              await reply(`❌ Échec de l'épinglage : ${pinErr || "aucun bot autorisé"}`);
              return true;
            }

            try {
              await telegramFetch(`${tgBase}/deleteMessage`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ chat_id: chatId, message_id: message.message_id }),
              });
            } catch {}

            await reply("📌 Message épinglé avec notification à tous les membres.");
            return true;
          }

          if (cmd === "unpin") {
            const allBotTokens = Array.from(new Set([activeToken, mainToken, backupToken, (moderationToken as string | null)].filter(Boolean))) as string[];

            const reply = async (txt: string) => {
              try {
                const r = await telegramFetch(`${tgBase}/sendMessage`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ chat_id: chatId, text: txt, parse_mode: "HTML", reply_to_message_id: message.message_id }),
                }).then((x) => x.json()).catch(() => null);
                const sentId = r?.result?.message_id;
                if (sentId) {
                  setTimeout(() => {
                    fetch(`${tgBase}/deleteMessage`, {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ chat_id: chatId, message_id: sentId }),
                    }).catch(() => {});
                  }, 10000);
                }
              } catch {}
            };

            const senderIsAdmin = await canRunAdminCmd(senderId);
            if (!senderIsAdmin) {
              await reply("🚫 Réservé aux administrateurs.");
              return true;
            }

            const replyToId = message.reply_to_message?.message_id;
            if (!replyToId) {
              await reply("⚠️ Utilise <code>!unpin</code> en réponse au message épinglé que tu veux désépingler.");
              return true;
            }

            let unpinOk = false;
            let unpinErr: string | null = null;
            for (const tk of allBotTokens) {
              try {
                const r = await telegramFetch(`https://api.telegram.org/bot${tk}/unpinChatMessage`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ chat_id: chatId, message_id: replyToId }),
                });
                const j = await r.json().catch(() => null);
                if (j?.ok) { unpinOk = true; break; }
                unpinErr = j?.description || `HTTP ${r.status}`;
              } catch (e) { unpinErr = String(e); }
            }

            if (!unpinOk) {
              await reply(`❌ Échec du désépinglage : ${unpinErr || "aucun bot autorisé"}`);
              return true;
            }

            try {
              await telegramFetch(`${tgBase}/deleteMessage`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ chat_id: chatId, message_id: message.message_id }),
              });
            } catch {}

            await reply("📌 Message désépinglé.");
            return true;
          }

          if (cmd === "unpinall") {
            const allBotTokens = Array.from(new Set([activeToken, mainToken, backupToken, (moderationToken as string | null)].filter(Boolean))) as string[];

            const reply = async (txt: string) => {
              try {
                const r = await telegramFetch(`${tgBase}/sendMessage`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ chat_id: chatId, text: txt, parse_mode: "HTML", reply_to_message_id: message.message_id }),
                }).then((x) => x.json()).catch(() => null);
                const sentId = r?.result?.message_id;
                if (sentId) {
                  setTimeout(() => {
                    fetch(`${tgBase}/deleteMessage`, {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ chat_id: chatId, message_id: sentId }),
                    }).catch(() => {});
                  }, 10000);
                }
              } catch {}
            };

            const senderIsAdmin = await canRunAdminCmd(senderId);
            if (!senderIsAdmin) {
              await reply("🚫 Réservé aux administrateurs.");
              return true;
            }

            let unpinAllOk = false;
            let unpinAllErr: string | null = null;
            for (const tk of allBotTokens) {
              try {
                const r = await telegramFetch(`https://api.telegram.org/bot${tk}/unpinAllChatMessages`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ chat_id: chatId }),
                });
                const j = await r.json().catch(() => null);
                if (j?.ok) { unpinAllOk = true; break; }
                unpinAllErr = j?.description || `HTTP ${r.status}`;
              } catch (e) { unpinAllErr = String(e); }
            }

            if (!unpinAllOk) {
              await reply(`❌ Échec de la suppression des épingles : ${unpinAllErr || "aucun bot autorisé"}`);
              return true;
            }

            try {
              await telegramFetch(`${tgBase}/deleteMessage`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ chat_id: chatId, message_id: message.message_id }),
              });
            } catch {}

            await reply("📌 Tous les messages épinglés ont été supprimés.");
            return true;
          }

          if (cmd === "setmessage" || cmd === "getmessage") {
            const reply = async (txt: string) => {
              try {
                const r = await telegramFetch(`${tgBase}/sendMessage`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ chat_id: chatId, text: txt, parse_mode: "HTML", reply_to_message_id: message.message_id }),
                }).then((x) => x.json()).catch(() => null);
                const sentId = r?.result?.message_id;
                if (sentId) {
                  setTimeout(() => {
                    fetch(`${tgBase}/deleteMessage`, {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ chat_id: chatId, message_id: sentId }),
                    }).catch(() => {});
                  }, 10000);
                }
              } catch {}
            };

            const senderIsAdmin = await canRunAdminCmd(senderId);
            if (!senderIsAdmin) {
              await reply("🚫 Réservé aux administrateurs.");
              return true;
            }

            // Parse name (first token) + optional body
            const argTrim = (arg || "").trim();
            const nameMatch = argTrim.match(/^(\S+)([\s\S]*)$/);
            const savedName = nameMatch ? nameMatch[1].toLowerCase() : "";
            let inlineBody = nameMatch ? nameMatch[2].replace(/^\s+/, "") : "";

            if (!savedName) {
              await reply(
                cmd === "setmessage"
                  ? "⚠️ Utilise <code>!setmessage &lt;nom&gt; &lt;texte&gt;</code> ou en réponse à un message : <code>!setmessage &lt;nom&gt;</code>.\n\n" +
                    "<b>Formatage</b> (style Rose) :\n" +
                    "• <code>*gras*</code>, <code>_italique_</code>, <code>`code`</code>\n" +
                    "• Lien : <code>[texte](https://exemple.com)</code>\n" +
                    "• Bouton : <code>[Texte](buttonurl://https://exemple.com)</code>\n" +
                    "• Bouton même ligne : ajoute <code>:same</code>"
                  : "⚠️ Utilise <code>!getmessage &lt;nom&gt;</code>"
              );
              return true;
            }

            // Source for setmessage: inline body, or replied message text/caption (+ optional photo)
            let rawSource = inlineBody;
            let photoFileId: string | null = null;

            if (cmd === "setmessage") {
              const replied = message.reply_to_message;
              if (!rawSource && replied) {
                rawSource = (replied.text || replied.caption || "").trim();
                if (Array.isArray(replied.photo) && replied.photo.length > 0) {
                  photoFileId = replied.photo[replied.photo.length - 1].file_id;
                }
              }
              if (!rawSource) {
                await reply(`⚠️ Aucun contenu à sauvegarder pour <code>${savedName}</code>. Ajoute du texte ou réponds à un message.`);
                return true;
              }
              // Save (upsert)
              try {
                await supabase.from("telegram_saved_messages").upsert({
                  chat_id: chatId,
                  name: savedName,
                  body: rawSource,
                  photo_file_id: photoFileId,
                  updated_at: new Date().toISOString(),
                }, { onConflict: "chat_id,name" });
              } catch (e) {
                console.error("save message failed", e);
              }
            } else {
              // getmessage: load from DB
              const { data: row } = await supabase
                .from("telegram_saved_messages")
                .select("body, photo_file_id")
                .eq("chat_id", chatId)
                .eq("name", savedName)
                .maybeSingle();
              if (!row) {
                await reply(`⚠️ Aucun message sauvegardé sous <code>${savedName}</code>.`);
                return true;
              }
              rawSource = row.body || "";
              photoFileId = row.photo_file_id || null;
              if (!rawSource && !photoFileId) {
                await reply(`⚠️ Message <code>${savedName}</code> vide.`);
                return true;
              }
            }

            // Parse buttons before sending. Rose syntax: [text](buttonurl://URL) with optional ":same" suffix.
            type Btn = { text: string; url: string; same: boolean };
            const parsedButtons: Btn[] = [];
            const btnRegex = /\[([^\]]+)\]\(buttonurl:\/\/([^)\s]+?)(:same)?\)/gi;
            let cleanText = rawSource.replace(btnRegex, (_m: string, t: string, u: string, same: string | undefined) => {
              parsedButtons.push({ text: t.trim(), url: u.trim(), same: !!same });
              return "";
            }).replace(/\n{3,}/g, "\n\n").trim();

            // Build inline keyboard rows respecting :same flag (first btn always starts new row)
            const keyboardRows: { text: string; url: string }[][] = [];
            for (const b of parsedButtons) {
              const safeUrl = /^https?:\/\//i.test(b.url) ? b.url : `https://${b.url}`;
              if (b.same && keyboardRows.length > 0) {
                keyboardRows[keyboardRows.length - 1].push({ text: b.text, url: safeUrl });
              } else {
                keyboardRows.push([{ text: b.text, url: safeUrl }]);
              }
            }
            const replyMarkup = keyboardRows.length > 0 ? { inline_keyboard: keyboardRows } : undefined;

            // Delete the original !setmessage command
            try {
              await telegramFetch(`${tgBase}/deleteMessage`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ chat_id: chatId, message_id: message.message_id }),
              });
            } catch {}

            // Send announcement (photo + caption if available, else text). Use legacy Markdown for Rose-like syntax.
            const allBotTokens = Array.from(new Set([activeToken, mainToken, backupToken, (moderationToken as string | null)].filter(Boolean))) as string[];
            let sent = false;
            let sendErr: string | null = null;
            for (const tk of allBotTokens) {
              try {
                const base = `https://api.telegram.org/bot${tk}`;
                const endpoint = photoFileId ? "sendPhoto" : "sendMessage";
                const body: Record<string, unknown> = photoFileId
                  ? { chat_id: chatId, photo: photoFileId, caption: cleanText || undefined, parse_mode: "Markdown" }
                  : { chat_id: chatId, text: cleanText || "​", parse_mode: "Markdown", disable_web_page_preview: false };
                if (replyMarkup) body.reply_markup = replyMarkup;
                const r = await telegramFetch(`${base}/${endpoint}`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify(body),
                });
                const j = await r.json().catch(() => null);
                if (j?.ok) { sent = true; break; }
                sendErr = j?.description || `HTTP ${r.status}`;
                // Retry without parse_mode if markdown parsing failed
                if (sendErr && /parse|entity|markdown/i.test(sendErr)) {
                  delete (body as any).parse_mode;
                  const r2 = await telegramFetch(`${base}/${endpoint}`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(body),
                  });
                  const j2 = await r2.json().catch(() => null);
                  if (j2?.ok) { sent = true; break; }
                  sendErr = j2?.description || sendErr;
                }
              } catch (e) { sendErr = String(e); }
            }

            if (!sent) {
              await reply(`❌ Échec de l'envoi : ${sendErr || "aucun bot autorisé"}`);
            }
            return true;
          }
        }
  } catch (e) {
    console.error("chat command handler error", e);
  }
  return false;
}
