// Edge function réservée aux admins (et aux automatisations serveur) :
// publie un produit dans le salon/forum Discord configuré, sans doublon.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { isAutomationAuthorized, unauthorizedResponse } from "../_shared/automation-auth.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const DISCORD_API = "https://discord.com/api/v10";
const EMBED_COLOR = 0x06b6d4;
import { SITE_BASE_URL } from "../_shared/site-url.ts";

// ---------- AES helpers (compat avec admin-shop) ----------
function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
  return out;
}
function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
let _aesKey: CryptoKey | null = null;
async function getAESKey(): Promise<CryptoKey> {
  if (_aesKey) return _aesKey;
  const keyHex = Deno.env.get("AES_ENCRYPTION_KEY")!;
  let keyBytes: Uint8Array;
  if (/^[0-9a-fA-F]{64}$/.test(keyHex)) keyBytes = hexToBytes(keyHex);
  else {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(keyHex));
    keyBytes = new Uint8Array(buf);
  }
  _aesKey = await crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["encrypt", "decrypt"]);
  return _aesKey;
}
async function decryptAES(encrypted: string | null | undefined): Promise<string> {
  if (!encrypted) return "";
  const [ivB64, ctB64] = String(encrypted).split(":");
  if (!ivB64 || !ctB64) return String(encrypted);
  try {
    const key = await getAESKey();
    const pt = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: base64ToBytes(ivB64) },
      key,
      base64ToBytes(ctB64),
    );
    return new TextDecoder().decode(pt);
  } catch {
    return String(encrypted);
  }
}

// ---------- Discord bot token (chiffrement court) ----------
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

function formatPrice(n: number | null | undefined): string {
  const v = typeof n === "number" ? n : Number(n || 0);
  return `${v.toFixed(2).replace(/\.00$/, "")} €`;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const body = await req.json().catch(() => ({}));
    if (!(await isAutomationAuthorized(supabase, req, body))) {
      return unauthorizedResponse(corsHeaders);
    }
    const productId: string | undefined = body?.product_id;
    const mode: string = body?.mode === "update" ? "update" : "create";
    if (!productId) {
      return new Response(JSON.stringify({ ok: true, skipped: "no_product_id" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: cfg } = await supabase
      .from("discord_product_autopost_config")
      .select("enabled, guild_id, channel_id, channel_type, support_button_id")
      .eq("id", 1).maybeSingle();
    if (!cfg?.enabled || !cfg.channel_id) {
      return new Response(JSON.stringify({ ok: true, skipped: "disabled" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: existing } = await supabase
      .from("discord_product_autopost_posts")
      .select("product_id, message_id, channel_id").eq("product_id", productId).maybeSingle();

    if (mode === "create") {
      if (existing) {
        return new Response(JSON.stringify({ ok: true, skipped: "already_posted" }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const { error: reserveErr } = await supabase
        .from("discord_product_autopost_posts")
        .insert({ product_id: productId, channel_id: cfg.channel_id });
      if (reserveErr) {
        return new Response(JSON.stringify({ ok: true, skipped: "race" }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    } else {
      if (!existing?.message_id) {
        return new Response(JSON.stringify({ ok: false, error: "no_existing_post" }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    }

    // Récupère le produit + données liées
    const { data: product } = await supabase
      .from("products")
      .select("id, name, description, price, image_url, image_urls, product_type")
      .eq("id", productId).maybeSingle();
    if (!product) {
      if (mode === "create") {
        await supabase.from("discord_product_autopost_posts").delete().eq("product_id", productId);
      }
      return new Response(JSON.stringify({ ok: false, error: "product_not_found" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const [{ data: pcRows }, { data: psRows }, { data: variantGroups }, { data: variants }] = await Promise.all([
      supabase.from("product_categories").select("category_id").eq("product_id", productId),
      supabase.from("product_subcategories").select("subcategory_id").eq("product_id", productId),
      supabase.from("product_variant_groups").select("id, name, sort_order").eq("product_id", productId).order("sort_order"),
      supabase.from("product_variants").select("id, label, price, promo_price, group_id, sort_order").eq("product_id", productId).order("sort_order"),
    ]);

    const catIds = (pcRows || []).map((r: any) => r.category_id);
    const subIds = (psRows || []).map((r: any) => r.subcategory_id);
    const [{ data: catsRaw }, { data: subsRaw }] = await Promise.all([
      catIds.length ? supabase.from("categories").select("id, name").in("id", catIds) : Promise.resolve({ data: [] as any[] }),
      subIds.length ? supabase.from("subcategories").select("id, name").in("id", subIds) : Promise.resolve({ data: [] as any[] }),
    ]);

    const [name, description] = await Promise.all([
      decryptAES(product.name),
      decryptAES(product.description),
    ]);
    const catNames = await Promise.all((catsRaw || []).map((c: any) => decryptAES(c.name)));
    const subNames = await Promise.all((subsRaw || []).map((s: any) => decryptAES(s.name)));
    const groupNames = await Promise.all((variantGroups || []).map(async (g: any) => ({
      id: g.id, name: await decryptAES(g.name), sort_order: g.sort_order,
    })));
    const variantLabels = await Promise.all((variants || []).map(async (v: any) => ({
      ...v, label: await decryptAES(v.label),
    })));

    // ---- Embed ----
    const menuLine = [
      catNames.filter(Boolean).join(", "),
      subNames.filter(Boolean).join(", "),
    ].filter(Boolean).join(" › ") || "—";

    const typeLine = String(product.product_type || "")
      .split(",").map((t) => t.trim()).filter(Boolean).join(" • ") || "—";

    const fields: { name: string; value: string; inline?: boolean }[] = [
      { name: "📂 Menu / Sous-catégories", value: menuLine.slice(0, 1024), inline: false },
      { name: "🏷️ Type de produit", value: typeLine.slice(0, 1024), inline: false },
      { name: "\u200b", value: "\u2800", inline: false },
    ];

    // Groupes de variantes
    for (const g of groupNames) {
      const items = variantLabels.filter((v) => v.group_id === g.id);
      if (!items.length) continue;
      const lines = items.map((v) => {
        const promo = v.promo_price && Number(v.promo_price) > 0;
        const priceStr = promo
          ? `~~${formatPrice(v.price)}~~ **${formatPrice(v.promo_price)}**`
          : `**${formatPrice(v.price)}**`;
        return `• ${v.label} — ${priceStr}`;
      }).join("\n");
      fields.push({
        name: `🎚️ ${g.name || "Déclinaisons"}`.slice(0, 256),
        value: lines.slice(0, 1024),
        inline: false,
      });
    }

    // Variantes sans groupe
    const ungrouped = variantLabels.filter((v) => !v.group_id);
    if (ungrouped.length) {
      const lines = ungrouped.map((v) => {
        const promo = v.promo_price && Number(v.promo_price) > 0;
        const priceStr = promo
          ? `~~${formatPrice(v.price)}~~ **${formatPrice(v.promo_price)}**`
          : `**${formatPrice(v.price)}**`;
        return `• ${v.label} — ${priceStr}`;
      }).join("\n");
      fields.push({ name: "🎚️ Déclinaisons", value: lines.slice(0, 1024), inline: false });
    }

    // Si aucune variante, on affiche le prix de base
    if (!variantLabels.length) {
      fields.push({ name: "💶 Prix", value: `**${formatPrice(product.price)}**`, inline: false });
    }

    const heroImg = product.image_url || (Array.isArray(product.image_urls) ? product.image_urls[0] : null);

    const embed: any = {
      title: (name || "Nouveau produit").slice(0, 256),
      description: (description || "").slice(0, 4000) || undefined,
      color: EMBED_COLOR,
      fields,
      footer: { text: "PLUGS MARKET — Nouveau produit" },
      timestamp: new Date().toISOString(),
    };
    if (heroImg) embed.image = { url: heroImg };

    // ---- Boutons ----
    const components: any[] = [];
    const row: any = { type: 1, components: [] };
    row.components.push({
      type: 2, style: 5, label: "🛒 Voir le produit",
      url: `${SITE_BASE_URL}/product/${product.id}`,
    });
    if (cfg.support_button_id) {
      row.components.push({
        type: 2, style: 1, label: "🎫 Support",
        custom_id: `ticket_open_${cfg.support_button_id}`,
      });
    }
    components.push(row);

    // ---- Bot token ----
    const { data: dcfg } = await supabase
      .from("discord_config")
      .select("bot_token_encrypted").eq("id", 1).maybeSingle();
    if (!dcfg?.bot_token_encrypted) {
      if (mode === "create") await supabase.from("discord_product_autopost_posts").delete().eq("product_id", productId);
      return new Response(JSON.stringify({ ok: false, error: "no_bot" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    let token: string;
    try { token = await decryptBotToken(dcfg.bot_token_encrypted); } catch {
      if (mode === "create") await supabase.from("discord_product_autopost_posts").delete().eq("product_id", productId);
      return new Response(JSON.stringify({ ok: false, error: "decrypt_failed" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    let res: Response;
    if (mode === "update") {
      // PATCH du message existant (mise à jour suite à modif produit)
      const msgId = existing!.message_id;
      const url = cfg.channel_type === 15
        ? `${DISCORD_API}/channels/${msgId}/messages/${msgId}` // starter message du thread
        : `${DISCORD_API}/channels/${existing!.channel_id || cfg.channel_id}/messages/${msgId}`;
      res = await fetch(url, {
        method: "PATCH",
        headers: { Authorization: `Bot ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ embeds: [embed], components }),
      });
    } else if (cfg.channel_type === 15) {
      res = await fetch(`${DISCORD_API}/channels/${cfg.channel_id}/threads`, {
        method: "POST",
        headers: { Authorization: `Bot ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          name: `🆕 ${name}`.slice(0, 100),
          auto_archive_duration: 10080,
          message: { embeds: [embed], components },
        }),
      });
    } else {
      res = await fetch(`${DISCORD_API}/channels/${cfg.channel_id}/messages`, {
        method: "POST",
        headers: { Authorization: `Bot ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ embeds: [embed], components }),
      });
    }

    const text = await res.text();
    let parsed: any = null; try { parsed = text ? JSON.parse(text) : null; } catch { parsed = text; }

    if (!res.ok) {
      if (mode === "create") {
        await supabase.from("discord_product_autopost_posts").delete().eq("product_id", productId);
      }
      return new Response(JSON.stringify({ ok: false, status: res.status, error: parsed }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (mode === "update") {
      return new Response(JSON.stringify({ ok: true, updated: productId, message_id: existing!.message_id }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const messageId = parsed?.id || parsed?.message?.id || null;
    await supabase.from("discord_product_autopost_posts")
      .update({ message_id: messageId }).eq("product_id", productId);

    return new Response(JSON.stringify({ ok: true, posted: productId, message_id: messageId }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    return new Response(JSON.stringify({ ok: false, error: (e as Error).message }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
