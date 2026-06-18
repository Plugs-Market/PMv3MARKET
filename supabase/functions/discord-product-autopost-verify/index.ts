// Vérifie la synchronisation entre les produits de la boutique
// et les posts dans le salon/forum Discord configuré.
// Traitement PAGINÉ par lots pour éviter les timeouts Edge Function.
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

type Task =
  | { type: "update"; product_id: string; message_id: string; channel_id: string | null }
  | { type: "delete_orphan"; product_id: string; message_id: string | null; channel_id: string | null }
  | { type: "repost_missing"; product_id: string; message_id: string | null; channel_id: string | null }
  | { type: "create_new"; product_id: string };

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
      return new Response(JSON.stringify({ ok: false, success: false, error: "unauthorized" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const offset = Math.max(0, Number(body?.offset ?? 0) | 0);
    const requestedLimit = Number(body?.limit ?? 10);
    const limit = Math.min(Math.max(isFinite(requestedLimit) ? requestedLimit : 10, 1), 20);

    const { data: cfg } = await supabase
      .from("discord_product_autopost_config")
      .select("enabled, guild_id, channel_id, channel_type, support_button_id")
      .eq("id", 1).maybeSingle();
    if (!cfg?.enabled || !cfg.channel_id) {
      return new Response(JSON.stringify({ ok: false, success: false, error: "autopost_disabled" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: dcfg } = await supabase
      .from("discord_config").select("bot_token_encrypted").eq("id", 1).maybeSingle();
    if (!dcfg?.bot_token_encrypted) {
      return new Response(JSON.stringify({ ok: false, success: false, error: "no_bot" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const token = await decryptBotToken(dcfg.bot_token_encrypted);
    const isForum = cfg.channel_type === 15;

    // === 1) Construire la file complète de tâches ===
    const [{ data: products }, { data: posts }] = await Promise.all([
      supabase.from("products").select("id"),
      supabase.from("discord_product_autopost_posts").select("product_id, message_id, channel_id"),
    ]);

    const productIds = new Set<string>((products || []).map((p: any) => p.id));
    const postedIds = new Set<string>((posts || []).map((p: any) => p.product_id));

    async function discordExists(p: any): Promise<boolean> {
      if (p.channel_id && p.channel_id !== cfg.channel_id) return false;
      if (!p.message_id) return false;
      try {
        const url = isForum
          ? `${DISCORD_API}/channels/${p.message_id}`
          : `${DISCORD_API}/channels/${cfg.channel_id}/messages/${p.message_id}`;
        const r = await fetch(url, { headers: { Authorization: `Bot ${token}` } });
        if (r.status === 404) return false;
        return r.ok;
      } catch {
        return false;
      }
    }

    // Pour chaque post existant : déterminer s'il faut update, delete (orphan) ou repost (disparu Discord)
    // On construit la liste de tâches dans un ordre stable (trié par product_id) pour que la pagination soit cohérente entre appels.
    const sortedPosts = [...(posts || [])].sort((a: any, b: any) =>
      String(a.product_id).localeCompare(String(b.product_id))
    );

    const tasks: Task[] = [];

    // Les vérifications discordExists sont nécessaires pour classer chaque post.
    // On les fait pour TOUS les posts (rapide : juste un fetch HEAD-like par post).
    // Si trop lent à terme on pourra paginer ce check aussi.
    for (const p of sortedPosts) {
      const productExists = productIds.has(p.product_id);
      if (!productExists) {
        tasks.push({ type: "delete_orphan", product_id: p.product_id, message_id: p.message_id, channel_id: p.channel_id });
        continue;
      }
      const onDiscord = await discordExists(p);
      if (onDiscord) {
        tasks.push({ type: "update", product_id: p.product_id, message_id: p.message_id, channel_id: p.channel_id });
      } else {
        tasks.push({ type: "repost_missing", product_id: p.product_id, message_id: p.message_id, channel_id: p.channel_id });
      }
    }

    // Produits sans post Discord du tout → create_new (triés pour stabilité)
    const newOnes = (products || [])
      .filter((p: any) => !postedIds.has(p.id))
      .map((p: any) => p.id)
      .sort((a: string, b: string) => a.localeCompare(b));
    for (const id of newOnes) {
      tasks.push({ type: "create_new", product_id: id });
    }

    // === 2) Découper en lot ===
    const batch = tasks.slice(offset, offset + limit);
    const nextOffset = offset + batch.length;
    const done = nextOffset >= tasks.length;

    let reposted = 0;
    let updated = 0;
    let deleted = 0;
    let failed = 0;

    for (const task of batch) {
      try {
        if (task.type === "delete_orphan") {
          if (task.message_id) {
            try {
              const url = isForum
                ? `${DISCORD_API}/channels/${task.message_id}`
                : `${DISCORD_API}/channels/${task.channel_id || cfg.channel_id}/messages/${task.message_id}`;
              await fetch(url, { method: "DELETE", headers: { Authorization: `Bot ${token}` } });
            } catch { /* ignore */ }
          }
          await supabase.from("discord_product_autopost_posts").delete().eq("product_id", task.product_id);
          deleted++;
        } else if (task.type === "update") {
          const r = await supabase.functions.invoke("discord-product-autopost", {
            body: { product_id: task.product_id, mode: "update" },
          });
          if ((r as any)?.data?.ok) updated++;
          else failed++;
        } else if (task.type === "repost_missing") {
          // L'entrée DB est obsolète (post disparu côté Discord) → supprimer puis reposter
          await supabase.from("discord_product_autopost_posts").delete().eq("product_id", task.product_id);
          const r = await supabase.functions.invoke("discord-product-autopost", {
            body: { product_id: task.product_id },
          });
          const ok = (r as any)?.data?.ok;
          if (ok && (r as any)?.data?.posted) reposted++;
          else if (!ok) failed++;
        } else if (task.type === "create_new") {
          const r = await supabase.functions.invoke("discord-product-autopost", {
            body: { product_id: task.product_id },
          });
          const ok = (r as any)?.data?.ok;
          if (ok && (r as any)?.data?.posted) reposted++;
          else if (!ok) failed++;
        }
      } catch {
        failed++;
      }
      // Petit délai pour éviter rate-limit Discord
      await new Promise((res) => setTimeout(res, 250));
    }

    return new Response(JSON.stringify({
      ok: true,
      success: true,
      total_tasks: tasks.length,
      processed: batch.length,
      offset,
      next_offset: nextOffset,
      done,
      reposted,
      updated,
      deleted,
      failed,
    }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (e) {
    return new Response(JSON.stringify({ ok: false, success: false, error: (e as Error).message }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
