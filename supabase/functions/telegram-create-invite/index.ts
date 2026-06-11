import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

// AES-GCM (same scheme as telegram-webhook): 32-byte utf8 key, IV prepended.
let cachedKey: CryptoKey | null = null;
async function getKey(): Promise<CryptoKey> {
  if (cachedKey) return cachedKey;
  const raw = Deno.env.get("AES_ENCRYPTION_KEY")!;
  const keyBytes = new TextEncoder().encode(raw.slice(0, 32).padEnd(32, "0"));
  cachedKey = await crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["decrypt"]);
  return cachedKey;
}
async function decrypt(b64: string): Promise<string> {
  const key = await getKey();
  const combined = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const iv = combined.slice(0, 12);
  const data = combined.slice(12);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, data);
  return new TextDecoder().decode(plain);
}

// ----- Telegram WebApp initData validation -----
async function hmacSha256Hex(keyBytes: Uint8Array, data: string): Promise<string> {
  const cryptoKey = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", cryptoKey, new TextEncoder().encode(data));
  return Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function validateInitData(initData: string, botToken: string): Promise<{ ok: boolean; user?: any; reason?: string }> {
  if (!initData) return { ok: false, reason: "missing initData" };
  const params = new URLSearchParams(initData);
  const hash = params.get("hash");
  if (!hash) return { ok: false, reason: "missing hash" };
  params.delete("hash");
  const pairs: string[] = [];
  Array.from(params.entries()).sort(([a], [b]) => a.localeCompare(b)).forEach(([k, v]) => pairs.push(`${k}=${v}`));
  const dataCheckString = pairs.join("\n");
  const secretKey = await crypto.subtle.importKey("raw", new TextEncoder().encode("WebAppData"), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const tokenSig = await crypto.subtle.sign("HMAC", secretKey, new TextEncoder().encode(botToken));
  const computed = await hmacSha256Hex(new Uint8Array(tokenSig), dataCheckString);
  if (computed !== hash) return { ok: false, reason: "bad hash" };
  const authDate = Number(params.get("auth_date") || 0);
  if (!authDate || Date.now() / 1000 - authDate > 86400) return { ok: false, reason: "stale" };
  let user: any = null;
  try { user = JSON.parse(params.get("user") || "null"); } catch {}
  return { ok: true, user };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405, headers: corsHeaders });

  try {
    const body = await req.json().catch(() => ({}));
    const initData = (body?.initData as string) || "";
    const btnIdx = Number.isFinite(Number(body?.buttonIndex)) ? Number(body.buttonIndex) : -1;
    const source = (body?.source === "subscription") ? "subscription" : "welcome";

    if (btnIdx < 0) {
      return new Response(JSON.stringify({ error: "buttonIndex invalide" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

    const { data: cfg } = await supabase
      .from("telegram_config")
      .select("bot_token_encrypted")
      .eq("id", 1)
      .maybeSingle();
    if (!cfg?.bot_token_encrypted) {
      return new Response(JSON.stringify({ error: "Bot Telegram non configuré" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const botToken = await decrypt(cfg.bot_token_encrypted);

    const v = await validateInitData(initData, botToken);
    if (!v.ok) {
      return new Response(JSON.stringify({ error: "Requête invalide", reason: v.reason }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const tgUserId: number | null = v.user?.id ? Number(v.user.id) : null;
    if (!tgUserId) {
      return new Response(JSON.stringify({ error: "Utilisateur Telegram introuvable" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: welcome } = await supabase
      .from("telegram_welcome")
      .select("buttons, subscription_buttons")
      .eq("id", 1)
      .maybeSingle();
    const sourceList = source === "subscription"
      ? (Array.isArray((welcome as any)?.subscription_buttons) ? (welcome as any).subscription_buttons as any[] : [])
      : (Array.isArray(welcome?.buttons) ? (welcome!.buttons as any[]) : []);
    const target = sourceList[btnIdx];
    if (!target || target.type !== "invite" || !Array.isArray(target.invite_chat_ids) || target.invite_chat_ids.length === 0) {
      return new Response(JSON.stringify({ error: "Bouton d'invitation introuvable" }), {
        status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const tgBase = `https://api.telegram.org/bot${botToken}`;
    const creatorName = [v.user?.first_name, v.user?.last_name].filter(Boolean).join(" ").slice(0, 24) || (v.user?.username ? `@${v.user.username}` : `user_${tgUserId}`);

    const results = await Promise.all(
      (target.invite_chat_ids as any[]).map(async (rawId: any) => {
        const chatId = Number(rawId);
        if (!Number.isFinite(chatId)) return { chatId: rawId, ok: false, error: "id invalide" };

        async function createLink(opts: Record<string, unknown>) {
          const resp = await fetch(`${tgBase}/createChatInviteLink`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ chat_id: chatId, name: `Inv ${creatorName}`.slice(0, 32), ...opts }),
          });
          return resp.json();
        }

        let title = `#${chatId}`;
        try {
          const chatRes = await fetch(`${tgBase}/getChat`, {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ chat_id: chatId }),
          }).then((r) => r.json());
          if (chatRes?.ok && chatRes?.result?.title) title = chatRes.result.title;
        } catch {}

        const expire = Math.floor(Date.now() / 1000) + 5 * 60; // 5 minutes
        let d = await createLink({ expire_date: expire, member_limit: 1, creates_join_request: false });
        if (!d?.ok) d = await createLink({ expire_date: expire, creates_join_request: true });
        if (!d?.ok) d = await createLink({ expire_date: expire });

        if (!d?.ok || !d?.result?.invite_link) {
          return { chatId, title, ok: false, error: d?.description || "createChatInviteLink failed" };
        }
        return { chatId, title, ok: true, url: d.result.invite_link as string };
      }),
    );

    const ok = results.filter((r: any) => r.ok);
    if (ok.length === 0) {
      return new Response(JSON.stringify({
        error: "Impossible de générer l'invitation",
        details: results,
        hint: "Le bot doit être administrateur du canal/groupe avec le droit d'inviter.",
      }), { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    return new Response(JSON.stringify({ invites: results }), {
      status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("telegram-create-invite error", e);
    return new Response(JSON.stringify({ error: "Erreur serveur" }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
