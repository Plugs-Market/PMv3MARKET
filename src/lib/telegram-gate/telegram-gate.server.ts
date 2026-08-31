/**
 * Vérification d'abonnement Telegram pour la page web (Mini App).
 *
 * Reprend la logique du clavier de vérification du bot, mais côté page web :
 * la boutique est bloquée par un écran « Accès réservé aux membres » tant que
 * l'utilisateur n'a pas rejoint les canaux / groupes / bots configurés.
 *
 * Sécurité : `initData` est vérifié à chaque requête contre TOUS les bots
 * configurés ; aucune donnée sensible n'est renvoyée au client.
 */
import { createClient } from "@supabase/supabase-js";
import { getBotTokens, verifyInitData } from "@/lib/server/telegram-verify.server";

export interface GateMissingTarget {
  kind: "chat" | "bot";
  chat_id?: number;
  bot_kind?: "main" | "backup";
  title: string;
  url?: string;
  button_label?: string;
}

export interface GateTexts {
  invite_text: string;
  join_button: string;
  verify_button: string;
  failed_message: string;
  success_message: string;
  image_url: string | null;
}

const TG_TIMEOUT_MS = 8000;

function db() {
  return createClient<any>(process.env["SUPABASE_URL"]!, process.env["SUPABASE_SERVICE_ROLE_KEY"]!, {
    auth: { persistSession: false },
  });
}

async function tgFetch(token: string, method: string, payload: Record<string, unknown>): Promise<any> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TG_TIMEOUT_MS);
  try {
    const r = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: ctrl.signal,
    });
    return await r.json();
  } catch (e) {
    console.warn("[telegram-gate] tgFetch failed", method, String(e));
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function isMemberStatus(result: any): boolean {
  const status = result?.status;
  if (["creator", "administrator", "member"].includes(status || "")) return true;
  if (status === "restricted") return result?.is_member !== false;
  return false;
}

function isActiveBan(until: string | null): boolean {
  if (!until) return true;
  return new Date(until).getTime() > Date.now();
}

/** Cibles « canal / groupe » : boutons de vérification puis liste historique. */
function channelTargets(welcome: any): Array<{ chat_id: number; title: string; button_label?: string }> {
  const out: Array<{ chat_id: number; title: string; button_label?: string }> = [];
  const seen = new Set<number>();
  const push = (rawId: any, title: any, label: any) => {
    const id = Number(rawId);
    if (!Number.isFinite(id) || id === 0 || seen.has(id)) return;
    seen.add(id);
    out.push({
      chat_id: id,
      title: (typeof title === "string" && title.trim()) || String(id),
      ...(typeof label === "string" && label.trim() ? { button_label: label.trim() } : {}),
    });
  };

  const buttons = Array.isArray(welcome?.subscription_buttons) ? welcome.subscription_buttons : [];
  for (const b of buttons) {
    if (b?.type !== "invite" || !Array.isArray(b?.invite_chat_ids)) continue;
    for (const id of b.invite_chat_ids) push(id, b?.text || b?.label, b?.text || b?.label);
  }
  if (out.length > 0) return out;

  const targets = Array.isArray(welcome?.subscription_targets) ? welcome.subscription_targets : [];
  for (const t of targets) push(t?.chat_id, t?.title, t?.button_label);
  if (out.length === 0 && welcome?.subscription_chat_id) {
    push(welcome.subscription_chat_id, welcome?.subscription_chat_title, null);
  }
  return out;
}

/** Cibles « bot à démarrer ». */
export function botTargets(
  welcome: any,
): Array<{ kind: "main" | "backup"; button_label?: string; username?: string; url?: string }> {
  const norm = (v: any): "main" | "backup" => {
    const raw = String(v ?? "").toLowerCase();
    return /backup|secours|secondary|second/.test(raw) ? "backup" : "main";
  };
  const clean = (v: any) => (typeof v === "string" && v.trim() ? v.trim().replace(/^@/, "") : undefined);

  // 4.67.0 : les cibles enregistrées portent déjà username/url — on les conserve.
  const stored = (Array.isArray(welcome?.subscription_bot_targets) ? welcome.subscription_bot_targets : []).map(
    (b: any) => ({
      kind: norm(b?.kind ?? b?.bot_kind ?? b?.bot_key ?? b?.which ?? b?.target_bot),
      button_label: typeof b?.button_label === "string" ? b.button_label : undefined,
      username: clean(b?.username),
      url: typeof b?.url === "string" && b.url.trim() ? b.url.trim() : undefined,
    }),
  );

  const fromButtons = (Array.isArray(welcome?.subscription_buttons) ? welcome.subscription_buttons : [])
    .filter((b: any) => b?.type === "bot")
    .map((b: any) => {
      const kind = norm(b?.bot_kind ?? b?.bot_key ?? b?.which ?? b?.target_bot);
      const match = stored.find((s: any) => s.kind === kind);
      return {
        kind,
        button_label: typeof b?.text === "string" ? b.text : (typeof b?.label === "string" ? b.label : undefined),
        username: clean(b?.username) ?? match?.username,
        url: (typeof b?.url === "string" && b.url.trim() ? b.url.trim() : undefined) ?? match?.url,
      };
    });

  return fromButtons.length > 0 ? fromButtons : stored;
}


function texts(welcome: any): GateTexts {
  return {
    invite_text:
      welcome?.subscription_invite_text ||
      "Pour continuer, merci de rejoindre notre canal officiel puis de cliquer sur « Vérifier l'abonnement ».",
    join_button: welcome?.subscription_join_button || "📢 Rejoindre",
    verify_button: welcome?.subscription_verify_button || "✅ Vérifier l'abonnement",
    failed_message: welcome?.subscription_failed_message || "❌ Vous n'avez pas encore rejoint tous les salons requis.",
    success_message: welcome?.subscription_success_message || "✅ Accès débloqué, bienvenue !",
    image_url: welcome?.subscription_image_url || null,
  };
}

/** Anti-abus simple basé sur la table `rate_limits`. */
async function tooManyRequests(supabase: any, userId: number): Promise<string | null> {
  const checks: Array<{ key: string; windowMs: number; max: number; message: string }> = [
    {
      key: `tg_gate_invite_min:${userId}`,
      windowMs: 60_000,
      max: 5,
      message: "Trop de demandes. Patiente une minute avant de réessayer.",
    },
    {
      key: `tg_gate_invite_hour:${userId}`,
      windowMs: 3_600_000,
      max: 30,
      message: "Limite horaire atteinte. Réessaie plus tard.",
    },
  ];
  for (const c of checks) {
    try {
      const { data } = await supabase.from("rate_limits").select("attempts, window_start").eq("key", c.key).maybeSingle();
      const started = data?.window_start ? new Date(data.window_start).getTime() : 0;
      const fresh = !data || Date.now() - started > c.windowMs;
      if (fresh) {
        await supabase
          .from("rate_limits")
          .upsert({ key: c.key, attempts: 1, window_start: new Date().toISOString() }, { onConflict: "key" });
        continue;
      }
      if ((data.attempts ?? 0) >= c.max) return c.message;
      await supabase.from("rate_limits").update({ attempts: (data.attempts ?? 0) + 1 }).eq("key", c.key);
    } catch {
      /* le rate limiting ne doit jamais bloquer l'accès */
    }
  }
  return null;
}

export async function handleTelegramGate(payload: Record<string, any>): Promise<Record<string, any>> {
  const action = payload?.action === "invite" ? "invite" : "check";
  const initData = String(payload?.initData || "");
  if (!initData) return { error: "missing_init_data", allowed: true };

  const tokens = await getBotTokens();
  if (tokens.length === 0) return { error: "no_bot_configured", allowed: true };

  const user = await verifyInitData(initData);
  if (!user?.id) return { error: "invalid_init_data", allowed: true };
  const userId = Number(user.id);

  const supabase = db();

  // ----- Bannissements -----
  try {
    const { data: linked } = await supabase
      .from("app_users")
      .select("is_banned, ban_until")
      .eq("telegram_id", userId)
      .maybeSingle();
    if (linked?.is_banned && isActiveBan((linked as any)?.ban_until ?? null)) {
      return { banned: true, allowed: false, error: "banned", missing: [] };
    }
    const { data: chatBan } = await supabase
      .from("chat_bans")
      .select("id, expires_at")
      .eq("is_active", true)
      .eq("telegram_chat_id", userId)
      .maybeSingle();
    if (chatBan && isActiveBan((chatBan as any).expires_at ?? null)) {
      return { banned: true, allowed: false, error: "banned", missing: [] };
    }
  } catch {
    /* non bloquant */
  }

  const { data: welcome } = await supabase.from("telegram_welcome").select("*").eq("id", 1).maybeSingle();
  const t = texts(welcome);
  const chats = channelTargets(welcome);
  const bots = botTargets(welcome);
  const miniappEnabled = (welcome as any)?.subscription_miniapp_enabled === true;
  const gatingEnabled =
    miniappEnabled && !!welcome?.subscription_enabled && (chats.length > 0 || bots.length > 0);

  // ----------------- invite -----------------
  if (action === "invite") {
    const chatId = Number(payload?.chatId);
    if (!chatId || !chats.some((c) => c.chat_id === chatId)) return { error: "unknown_target" };

    const limited = await tooManyRequests(supabase, userId);
    if (limited) return { error: limited };

    const target = chats.find((c) => c.chat_id === chatId);
    const name = String(target?.title || "invite").slice(0, 32);
    const expireAt = Math.floor(Date.now() / 1000) + 3600;

    let inviteLink: string | null = null;
    let lastError: string | null = null;
    for (const token of tokens) {
      const attempts: Record<string, unknown>[] = [
        { expire_date: expireAt, member_limit: 1, creates_join_request: false },
        { expire_date: expireAt, creates_join_request: true },
        { expire_date: expireAt },
      ];
      for (const opts of attempts) {
        const d = await tgFetch(token, "createChatInviteLink", { chat_id: chatId, name, ...opts });
        if (d?.ok && d?.result?.invite_link) {
          inviteLink = d.result.invite_link as string;
          break;
        }
        lastError = String(d?.description || lastError || "unknown");
      }
      if (inviteLink) break;
      // Repli : lien permanent existant du salon.
      const exported = await tgFetch(token, "exportChatInviteLink", { chat_id: chatId });
      if (exported?.ok && typeof exported.result === "string") {
        inviteLink = exported.result;
        break;
      }
    }

    if (!inviteLink) return { error: lastError || "invite_failed" };
    return { invite_link: inviteLink };
  }

  // ----------------- check -----------------
  if (!gatingEnabled) {
    return { allowed: true, gating_enabled: false, missing: [], texts: t, telegram_id: userId };
  }

  const missing: GateMissingTarget[] = [];
  let okCount = 0;

  for (const c of chats) {
    let reportedMember = false;
    let reportedNotMember = false;
    for (const token of tokens) {
      const d = await tgFetch(token, "getChatMember", { chat_id: c.chat_id, user_id: userId });
      if (!d?.ok) continue;
      if (isMemberStatus(d.result)) reportedMember = true;
      else reportedNotMember = true;
    }
    if (reportedMember && !reportedNotMember) {
      okCount++;
      try {
        await supabase.from("telegram_subscription_validations").insert({ chat_id: userId, target_chat_id: c.chat_id });
      } catch {
        /* audit best-effort */
      }
    } else {
      missing.push({
        kind: "chat",
        chat_id: c.chat_id,
        title: c.title,
        ...(c.button_label ? { button_label: c.button_label } : {}),
      });
    }
  }

  if (bots.length > 0) {
    const { data: cfg } = await supabase.from("telegram_config").select("bot_username").eq("id", 1).maybeSingle();
    const { data: inter } = await supabase
      .from("telegram_interactions")
      .select("used_main_bot, used_backup_bot")
      .eq("chat_id", userId)
      .maybeSingle();
    // 4.67.0 : jetons indexés par identité — aucun croisement main/backup.
    const { getBotTokensByKind } = await import("@/lib/server/telegram-verify.server");
    const byKind = await getBotTokensByKind();
    for (const b of bots) {
      const used = b.kind === "backup" ? (inter as any)?.used_backup_bot : (inter as any)?.used_main_bot;
      if (used) {
        okCount++;
        continue;
      }
      // 1) URL/pseudo déjà enregistrés pour CETTE cible.
      let url: string | null = b.url ?? null;
      let username: string | null =
        b.username ?? (b.kind === "main" ? ((cfg as any)?.bot_username ?? null) : null);
      // 2) sinon getMe avec le jeton de CE bot uniquement.
      if (!url && !username) {
        const token = byKind[b.kind];
        if (token) {
          const me = await tgFetch(token, "getMe", {});
          if (me?.ok && me?.result?.username) username = String(me.result.username);
        }
      }
      if (!url && username) url = `https://t.me/${String(username).replace(/^@/, "")}?start=sub`;
      missing.push({
        kind: "bot",
        bot_kind: b.kind,
        title: b.button_label || (b.kind === "backup" ? "Bot de secours" : "Bot principal"),
        ...(b.button_label ? { button_label: b.button_label } : {}),
        ...(url ? { url } : {}),
      });
    }
  }


  const requireAll = welcome?.subscription_require_all !== false;
  const allowed = requireAll ? missing.length === 0 : okCount > 0;

  return { allowed, gating_enabled: true, missing: allowed ? [] : missing, texts: t, telegram_id: userId };
}
