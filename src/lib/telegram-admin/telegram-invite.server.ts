// Génération de liens d'invitation Telegram depuis la Mini App.
// Porté depuis l'ancienne fonction Cloud `telegram-create-invite`.

import { createClient } from "@supabase/supabase-js";
import { decryptTelegramValue, verifyInitData } from "@/lib/server/telegram-verify.server";

type InviteResult = {
  chatId: number | string;
  title?: string;
  ok: boolean;
  url?: string;
  error?: string;
};

export async function createTelegramInvites(payload: Record<string, any>): Promise<{
  invites?: InviteResult[];
  error?: string;
  details?: InviteResult[];
  hint?: string;
}> {
  const initData = String(payload?.initData || "");
  const btnIdx = Number.isFinite(Number(payload?.buttonIndex)) ? Number(payload.buttonIndex) : -1;
  const source = payload?.source === "subscription" ? "subscription" : "welcome";

  if (btnIdx < 0) return { error: "buttonIndex invalide" };

  const supabase = createClient<any>(
    process.env["SUPABASE_URL"]!,
    process.env["SUPABASE_SERVICE_ROLE_KEY"]!,
    { auth: { persistSession: false } },
  );

  const { data: cfg } = await supabase
    .from("telegram_config")
    .select("bot_token_encrypted")
    .eq("id", 1)
    .maybeSingle();
  if (!cfg?.bot_token_encrypted) {
    return { error: "Aucun token de bot Telegram enregistré. Configure le bot dans le panel admin." };
  }

  const botToken = await decryptTelegramValue(cfg.bot_token_encrypted as string);
  if (!botToken) {
    return { error: "Le token du bot Telegram n'a pas pu être déchiffré (clé AES manquante ou token corrompu)." };
  }

  // Vérifie l'initData contre les 3 bots (principal, secours, support).
  const user = await verifyInitData(initData);
  if (!user?.id) {
    return {
      error:
        "Autorisation Telegram invalide ou expirée. Ferme la Mini App puis rouvre le bouton depuis le bot.",
    };
  }

  const { data: welcome } = await supabase
    .from("telegram_welcome")
    .select("buttons, subscription_buttons")
    .eq("id", 1)
    .maybeSingle();

  const sourceList =
    source === "subscription"
      ? (Array.isArray((welcome as any)?.subscription_buttons) ? (welcome as any).subscription_buttons : [])
      : (Array.isArray((welcome as any)?.buttons) ? (welcome as any).buttons : []);

  const target = sourceList[btnIdx];
  if (!target || target.type !== "invite" || !Array.isArray(target.invite_chat_ids) || target.invite_chat_ids.length === 0) {
    return {
      error:
        "Bouton d'invitation introuvable ou mal configuré (aucun canal associé). Vérifie le message d'accueil dans le panel admin.",
    };
  }

  const tgBase = `https://api.telegram.org/bot${botToken}`;
  const creatorName =
    [user.first_name, (user as any).last_name].filter(Boolean).join(" ").slice(0, 24) ||
    ((user as any).username ? `@${(user as any).username}` : `user_${user.id}`);

  const results: InviteResult[] = await Promise.all(
    (target.invite_chat_ids as any[]).map(async (rawId: any): Promise<InviteResult> => {
      const chatId = Number(rawId);
      if (!Number.isFinite(chatId)) return { chatId: rawId, ok: false, error: "id invalide" };

      const createLink = async (opts: Record<string, unknown>) => {
        const resp = await fetch(`${tgBase}/createChatInviteLink`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chat_id: chatId, name: `Inv ${creatorName}`.slice(0, 32), ...opts }),
        });
        return resp.json();
      };

      let title = `#${chatId}`;
      try {
        const chatRes = await fetch(`${tgBase}/getChat`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chat_id: chatId }),
        }).then((r) => r.json());
        if (chatRes?.ok && chatRes?.result?.title) title = chatRes.result.title;
      } catch {}

      const expire = Math.floor(Date.now() / 1000) + 5 * 60; // 5 minutes
      let d = await createLink({ expire_date: expire, member_limit: 1, creates_join_request: false });
      if (!d?.ok) d = await createLink({ expire_date: expire, creates_join_request: true });
      if (!d?.ok) d = await createLink({ expire_date: expire });

      if (!d?.ok || !d?.result?.invite_link) {
        const desc = String(d?.description || "");
        const rights = /not enough rights|CHAT_ADMIN_REQUIRED|administrator|chat not found/i.test(desc) || !desc;
        return {
          chatId,
          title,
          ok: false,
          error: rights
            ? "Le bot doit être administrateur du canal avec le droit d'inviter des utilisateurs" +
              (desc ? ` (${desc})` : "")
            : desc,
        };
      }
      return { chatId, title, ok: true, url: d.result.invite_link as string };
    }),
  );

  if (results.filter((r) => r.ok).length === 0) {
    return {
      error:
        results[0]?.error ||
        "Le bot doit être administrateur du canal avec le droit d'inviter des utilisateurs",
      details: results,
      hint: "Le bot doit être administrateur du canal avec le droit d'inviter des utilisateurs.",
    };
  }

  return { invites: results };
}
