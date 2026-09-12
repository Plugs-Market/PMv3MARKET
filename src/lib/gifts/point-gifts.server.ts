/**
 * Cadeaux de points Telegram (`/gift_points`) — logique serveur.
 * Un cadeau = un code unique publié dans un groupe Telegram, récupérable
 * UNE SEULE FOIS par un membre inscrit ET dont le compte Telegram est lié.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { hashSessionToken, legacySessionTokenHash } from "@/lib/server/session.server";

type Db = any;

export type PointGiftState = {
  success: boolean;
  found: boolean;
  points: number;
  status: "open" | "claimed" | "expired" | "unknown";
  claimed_by_me?: boolean;
  claimed_by_username?: string | null;
};

async function resolveUser(token: string | null) {
  if (!token) return null;
  const db = supabaseAdmin as Db;
  const [h1, h2] = [await hashSessionToken(token), await legacySessionTokenHash(token)];
  const { data: session } = await db
    .from("session_tokens")
    .select("user_id, expires_at")
    .in("token_hash", [h1, h2])
    .maybeSingle();
  if (!session || new Date(session.expires_at) < new Date()) return null;
  const { data: user } = await db
    .from("app_users")
    .select("id, username, telegram_id, points_balance")
    .eq("id", session.user_id)
    .maybeSingle();
  return (user as any) || null;
}

function normalizeCode(code: unknown): string {
  return String(code ?? "").trim().slice(0, 40).replace(/[^a-z0-9]/gi, "");
}

/** État public d'un cadeau (aucune donnée sensible). */
export async function getPointGift(codeRaw: unknown, sessionToken: string | null): Promise<PointGiftState> {
  const db = supabaseAdmin as Db;
  const code = normalizeCode(codeRaw);
  if (!code) return { success: true, found: false, points: 0, status: "unknown" };

  const { data: gift } = await db
    .from("telegram_point_gifts")
    .select("points, status, expires_at, claimed_by_user_id, claimed_by_username")
    .eq("code", code)
    .maybeSingle();
  if (!gift) return { success: true, found: false, points: 0, status: "unknown" };

  const user = await resolveUser(sessionToken);
  const expired = gift.status === "open" && new Date(gift.expires_at) < new Date();

  return {
    success: true,
    found: true,
    points: Number(gift.points || 0),
    status: expired ? "expired" : (gift.status as PointGiftState["status"]),
    claimed_by_me: Boolean(user && gift.claimed_by_user_id === user.id),
    claimed_by_username: gift.claimed_by_username ?? null,
  };
}

export type ClaimResult = {
  success: boolean;
  result:
    | "claimed"
    | "already_claimed"
    | "expired"
    | "not_found"
    | "not_logged_in"
    | "telegram_not_linked";
  points?: number;
  balance?: number;
  claimed_by_me?: boolean;
};

/** Récupération atomique du cadeau (premier arrivé, premier servi). */
export async function claimPointGift(codeRaw: unknown, sessionToken: string | null): Promise<ClaimResult> {
  const db = supabaseAdmin as Db;
  const code = normalizeCode(codeRaw);
  if (!code) return { success: false, result: "not_found" };

  const user = await resolveUser(sessionToken);
  if (!user) return { success: false, result: "not_logged_in" };
  if (!user.telegram_id) return { success: false, result: "telegram_not_linked" };

  const { data, error } = await db.rpc("claim_telegram_point_gift", { _code: code, _user_id: user.id });
  if (error) {
    console.error("claim_telegram_point_gift error:", error);
    return { success: false, result: "not_found" };
  }
  const res = (data || {}) as any;

  if (res.ok) {
    // Met à jour le message du groupe (best effort, jamais bloquant).
    try {
      const { data: gift } = await db
        .from("telegram_point_gifts")
        .select("chat_id, message_id, points")
        .eq("code", code)
        .maybeSingle();
      if (gift?.chat_id && gift?.message_id) {
        const { getBotTokensByKind } = await import("@/lib/server/telegram-verify.server");
        const tokens = await getBotTokensByKind();
        const token = tokens.main || tokens.backup;
        if (token) {
          const { announceGiftPointsClaimed } = await import("@/lib/webhooks/telegram-webhook.server");
          await announceGiftPointsClaimed(
            token,
            Number(gift.chat_id),
            Number(gift.message_id),
            Number(gift.points || 0),
            user.username ?? null,
          );
        }
      }
    } catch (e) {
      console.error("announceGiftPointsClaimed error:", e);
    }
    return { success: true, result: "claimed", points: Number(res.points || 0), balance: Number(res.balance || 0) };
  }

  const rawResult = String(res.result || "not_found");
  const result = (rawResult === "not_found_user" ? "not_logged_in" : rawResult) as ClaimResult["result"];
  return {
    success: false,
    result,
    points: Number(res.points || 0),
    claimed_by_me: Boolean(res.claimed_by_me),
  };
}
