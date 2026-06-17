// Vérifie la synchronisation entre les produits de la boutique
// et les posts dans le salon/forum Discord configuré.
// - Reposte les produits manquants
// - Supprime les posts orphelins (produit supprimé)
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { hashSessionToken, legacySessionTokenHash } from "../_shared/session-crypto.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const DISCORD_API = "https://discord.com/api/v10";

async function getBotKey(): Promise<CryptoKey> {
  const raw = Deno.env.get("AES_ENCRYPTION_KEY")!;
  const keyBytes = new TextEncoder().encode(raw.slice(0, 32).padEnd(32, "0"));
  return crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["encrypt", "decrypt"]);
}
async function decryptBotToken(payload: string): Promise<string> {
  const key = await getBotKey();
  const bin = Uint8Array.from(atob(payload), (c) => c.charCodeAt(0));
  const iv = bin.slice(0, 12);
  const ct = bin.slice(12);
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ct);
  return new TextDecoder().decode(pt);
}

async function verifySession(supabase: any, sessionToken: string | undefined) {
  if (!sessionToken) return null;
  const hash = await hashSessionToken(sessionToken);
  const legacy = await legacySessionTokenHash(sessionToken);
  const { data } = await supabase
    .from("session_tokens")
    .select("user_id, expires_at")
    .in("token_hash", [hash, legacy])
    .maybeSingle();
  if (!data) return null;
  if (data.expires_at && new Date(data.expires_at) < new Date()) return null;
  const { data: u } = await supabase
    .from("app_users").select("id, grade").eq("id", data.user_id).maybeSingle();
  if (!u || u.grade !== "Admin") return null;
  return u;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const body = await req.json().catch(() => ({}));
    const user = await verifySession(supabase, body?.session_token);
    if (!user) {
      return new Response(JSON.stringify({ ok: false, error: "unauthorized" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: cfg } = await supabase
      .from("discord_product_autopost_config")
      .select("enabled, guild_id, channel_id, channel_type, support_button_id")
      .eq("id", 1).maybeSingle();
    if (!cfg?.enabled || !cfg.channel_id) {
      return new Response(JSON.stringify({ ok: false, error: "autopost_disabled" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: dcfg } = await supabase
      .from("discord_config").select("bot_token_encrypted").eq("id", 1).maybeSingle();
    if (!dcfg?.bot_token_encrypted) {
      return new Response(JSON.stringify({ ok: false, error: "no_bot" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const token = await decryptBotToken(dcfg.bot_token_encrypted);

    // 1) Listes courantes
    const [{ data: products }, { data: posts }] = await Promise.all([
      supabase.from("products").select("id"),
      supabase.from("discord_product_autopost_posts").select("product_id, message_id, channel_id"),
    ]);

    const productIds = new Set((products || []).map((p: any) => p.id));
    const isForum = cfg.channel_type === 15;

    // Helper : vérifie si un message/thread Discord existe encore
    async function discordExists(p: any): Promise<boolean> {
      // Si le post a été fait dans un autre salon que le salon actuellement configuré,
      // on considère qu'il faut le re-poster dans le nouveau salon.
      if (p.channel_id && p.channel_id !== cfg.channel_id) return false;
      if (!p.message_id) return false;
      try {
        const url = isForum
          ? `${DISCORD_API}/channels/${p.message_id}` // thread_id == message_id
          : `${DISCORD_API}/channels/${cfg.channel_id}/messages/${p.message_id}`;
        const r = await fetch(url, { headers: { Authorization: `Bot ${token}` } });
        if (r.status === 404) return false;
        return r.ok;
      } catch {
        return false;
      }
    }

    // 2) Nettoyage : orphelins (produit supprimé) + posts disparus de Discord
    let deleted = 0;
    let updated = 0;
    const stillPosted = new Set<string>();
    for (const p of (posts || [])) {
      const productExists = productIds.has(p.product_id);
      const onDiscord = productExists ? await discordExists(p) : false;

      if (!productExists) {
        // Orphelin → essayer de supprimer le post Discord s'il existe
        if (p.message_id) {
          try {
            const url = isForum
              ? `${DISCORD_API}/channels/${p.message_id}`
              : `${DISCORD_API}/channels/${p.channel_id || cfg.channel_id}/messages/${p.message_id}`;
            await fetch(url, { method: "DELETE", headers: { Authorization: `Bot ${token}` } });
          } catch { /* ignore */ }
        }
        await supabase.from("discord_product_autopost_posts").delete().eq("product_id", p.product_id);
        deleted++;
      } else if (!onDiscord) {
        // Post manquant côté Discord → on retire l'entrée pour permettre un re-post
        await supabase.from("discord_product_autopost_posts").delete().eq("product_id", p.product_id);
      } else {
        // Post toujours présent → on met à jour son contenu (sans reposter)
        try {
          const r = await supabase.functions.invoke("discord-product-autopost", {
            body: { product_id: p.product_id, mode: "update" },
          });
          if ((r as any)?.data?.ok) updated++;
        } catch { /* ignore */ }
        stillPosted.add(p.product_id);
        await new Promise((res) => setTimeout(res, 250));
      }
    }

    // 3) Tous les produits absents (ou disparus de Discord) → (re)poster
    const missing = (products || []).filter((p: any) => !stillPosted.has(p.id));
    let posted = 0; let failed = 0;
    for (const p of missing) {
      try {
        const r = await supabase.functions.invoke("discord-product-autopost", {
          body: { product_id: p.id },
        });
        const ok = (r as any)?.data?.ok;
        if (ok && (r as any)?.data?.posted) posted++;
        else if (ok) {/* skipped */}
        else failed++;
      } catch {
        failed++;
      }
      await new Promise((res) => setTimeout(res, 400));
    }

    return new Response(JSON.stringify({
      ok: true,
      total_products: productIds.size,
      total_posts: (posts || []).length,
      reposted: posted,
      updated,
      deleted,
      failed,
    }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (e) {
    return new Response(JSON.stringify({ ok: false, error: (e as Error).message }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
