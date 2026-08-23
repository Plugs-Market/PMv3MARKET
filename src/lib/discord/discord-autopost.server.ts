/**
 * Portage des edge functions `discord-changelog-autopost`, `discord-product-autopost`,
 * `discord-product-autopost-verify` et `discord-activity-config` vers TanStack Start.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { hashSessionToken, legacySessionTokenHash } from "@/lib/server/session.server";
import { siteBaseUrl } from "@/lib/server/site-origin.server";

const DISCORD_API = "https://discord.com/api/v10";
const CHANGELOG_COLOR = 0x8b5cf6;
const PRODUCT_COLOR = 0x06b6d4;


const db = () => supabaseAdmin as any;

/* ---------- Auth ---------- */
function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function isAdminSession(sessionToken: unknown): Promise<boolean> {
  const token = typeof sessionToken === "string" ? sessionToken : "";
  if (!token) return false;
  const { isBridgeActor } = await import("@/lib/server/bridge-actor.server");
  if (isBridgeActor(token)) return true;
  const supabase = db();
  const { data } = await supabase
    .from("session_tokens")
    .select("user_id, expires_at")
    .in("token_hash", [await hashSessionToken(token), await legacySessionTokenHash(token)])
    .maybeSingle();
  if (!data) return false;
  if (data.expires_at && new Date(data.expires_at) < new Date()) return false;
  const { data: u } = await supabase.from("app_users").select("grade").eq("id", data.user_id).maybeSingle();
  return u?.grade === "Admin";
}

/** Secret d'automatisation (pg_cron) ou session Admin. */
async function isAutomationAuthorized(body: Record<string, any>): Promise<boolean> {
  const provided = String(body?.automation_secret || "");
  if (provided) {
    const { data } = await db().from("automation_secrets").select("token").limit(50);
    for (const row of data || []) {
      if (row?.token && timingSafeEqual(String(row.token), provided)) return true;
    }
  }
  return isAdminSession(body?.session_token);
}

/* ---------- Crypto ---------- */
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
  const keyHex = process.env["AES_ENCRYPTION_KEY"]!;
  let keyBytes: Uint8Array;
  if (/^[0-9a-fA-F]{64}$/.test(keyHex)) keyBytes = hexToBytes(keyHex);
  else keyBytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(keyHex)));
  _aesKey = await crypto.subtle.importKey("raw", keyBytes as unknown as ArrayBuffer, "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);
  return _aesKey;
}

async function decryptAES(encrypted: string | null | undefined): Promise<string> {
  if (!encrypted) return "";
  const [ivB64, ctB64] = String(encrypted).split(":");
  if (!ivB64 || !ctB64) return String(encrypted);
  try {
    const key = await getAESKey();
    const pt = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: base64ToBytes(ivB64) as unknown as ArrayBuffer },
      key,
      base64ToBytes(ctB64) as unknown as ArrayBuffer,
    );
    return new TextDecoder().decode(pt);
  } catch {
    return String(encrypted);
  }
}

/** Chiffrement court utilisé pour le token du bot Discord. */
async function decryptBotToken(payload: string): Promise<string> {
  const raw = process.env["AES_ENCRYPTION_KEY"]!;
  const keyBytes = new TextEncoder().encode(raw.slice(0, 32).padEnd(32, "0"));
  const key = await crypto.subtle.importKey("raw", keyBytes as unknown as ArrayBuffer, "AES-GCM", false, ["decrypt"]);
  const bin = Uint8Array.from(atob(payload), (c) => c.charCodeAt(0));
  const pt = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: bin.slice(0, 12) as unknown as ArrayBuffer },
    key,
    bin.slice(12) as unknown as ArrayBuffer,
  );
  return new TextDecoder().decode(pt);
}

async function getBotToken(): Promise<string | null> {
  const { data } = await db().from("discord_config").select("bot_token_encrypted").eq("id", 1).maybeSingle();
  if (!data?.bot_token_encrypted) return null;
  try {
    return await decryptBotToken(data.bot_token_encrypted);
  } catch {
    return null;
  }
}

/* ---------- Activity config (public) ---------- */
export async function handleDiscordActivityConfig(): Promise<any> {
  try {
    const { data } = await db()
      .from("discord_config")
      .select("application_id, is_connected")
      .eq("id", 1)
      .maybeSingle();
    return { client_id: data?.application_id || null, connected: !!data?.is_connected };
  } catch (e: any) {
    return { client_id: null, error: e?.message || "Erreur serveur" };
  }
}

/* ---------- Changelog autopost ---------- */
function buildChangelogEmbed(entry: { version: string; date: string; title: string; changes: string[] }) {
  const lines = (entry.changes || [])
    .map((c) => String(c || "").trim())
    .filter((c) => c && !/^[━─=*\-_\s]{3,}$/.test(c));

  const isSectionHeader = (line: string) => {
    const t = line.trim();
    return /^[━─]{3,}/.test(t) && !/^[━─\s]+$/.test(t);
  };

  const sections: { title: string; items: string[] }[] = [];
  let current: { title: string; items: string[] } | null = null;
  for (const raw of lines) {
    if (isSectionHeader(raw)) {
      const cleanTitle = raw.trim().replace(/[━─]/g, "").trim();
      if (current) sections.push(current);
      current = { title: cleanTitle, items: [] };
      continue;
    }
    const cleanItem = raw.replace(/^[•\-*]\s*/, "").trim();
    if (!cleanItem) continue;
    if (!current) current = { title: "", items: [] };
    current.items.push(cleanItem);
  }
  if (current) sections.push(current);

  let description = "";
  for (const section of sections) {
    if (description.length > 3800) break;
    if (section.title) description += `**${section.title}**\n`;
    for (const item of section.items) {
      const bullet = `• ${item}\n`;
      if ((description + bullet).length > 3900) break;
      description += bullet;
    }
    description += "\n";
  }
  if (!description.trim()) description = "Mise à jour publiée.";

  return {
    title: `🆕 ${entry.title}`.slice(0, 256),
    description: description.trim(),
    color: CHANGELOG_COLOR,
    footer: { text: `Version ${entry.version} • ${entry.date}` },
    timestamp: new Date().toISOString(),
  };
}

export async function handleDiscordChangelogAutopost(body: Record<string, any>): Promise<any> {
  try {
    if (!(await isAutomationAuthorized(body))) return { ok: false, error: "unauthorized" };
    const supabase = db();
    const latest = body?.latest;
    if (!latest?.version || !latest?.title) return { ok: true, skipped: "no_entry" };

    const { data: cfg } = await supabase
      .from("discord_changelog_config")
      .select("enabled, guild_id, channel_id, channel_type")
      .eq("id", 1)
      .maybeSingle();
    if (!cfg?.enabled || !cfg.channel_id) return { ok: true, skipped: "disabled" };

    const version = String(latest.version);
    const { data: existing } = await supabase
      .from("discord_changelog_posts")
      .select("version")
      .eq("version", version)
      .maybeSingle();
    if (existing) return { ok: true, skipped: "already_posted" };

    const { error: reserveErr } = await supabase
      .from("discord_changelog_posts")
      .insert({ version, channel_id: cfg.channel_id });
    if (reserveErr) return { ok: true, skipped: "race" };

    const token = await getBotToken();
    if (!token) {
      await supabase.from("discord_changelog_posts").delete().eq("version", version);
      return { ok: false, error: "no_bot" };
    }

    const embed = buildChangelogEmbed(latest);
    const res =
      cfg.channel_type === 15
        ? await fetch(`${DISCORD_API}/channels/${cfg.channel_id}/threads`, {
            method: "POST",
            headers: { Authorization: `Bot ${token}`, "Content-Type": "application/json" },
            body: JSON.stringify({
              name: `v${latest.version} — ${latest.title}`.slice(0, 100),
              auto_archive_duration: 10080,
              message: { embeds: [embed] },
            }),
          })
        : await fetch(`${DISCORD_API}/channels/${cfg.channel_id}/messages`, {
            method: "POST",
            headers: { Authorization: `Bot ${token}`, "Content-Type": "application/json" },
            body: JSON.stringify({ embeds: [embed] }),
          });

    const text = await res.text();
    let parsed: any = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = text;
    }

    if (!res.ok) {
      await supabase.from("discord_changelog_posts").delete().eq("version", version);
      return { ok: false, status: res.status, error: parsed };
    }

    const messageId = parsed?.id || parsed?.message?.id || null;
    await supabase.from("discord_changelog_posts").update({ message_id: messageId }).eq("version", version);
    return { ok: true, posted: version, message_id: messageId };
  } catch (e: any) {
    return { ok: false, error: e?.message || "Erreur serveur" };
  }
}

/* ---------- Product autopost ---------- */
function formatPrice(n: number | null | undefined): string {
  const v = typeof n === "number" ? n : Number(n || 0);
  return `${v.toFixed(2).replace(/\.00$/, "")} €`;
}

export async function handleDiscordProductAutopost(body: Record<string, any>): Promise<any> {
  try {
    if (!(await isAutomationAuthorized(body))) return { ok: false, error: "unauthorized" };
    const supabase = db();
    const productId: string | undefined = body?.product_id;
    const mode: string = body?.mode === "update" ? "update" : "create";
    if (!productId) return { ok: true, skipped: "no_product_id" };

    const { data: cfg } = await supabase
      .from("discord_product_autopost_config")
      .select("enabled, guild_id, channel_id, channel_type, support_button_id")
      .eq("id", 1)
      .maybeSingle();
    if (!cfg?.enabled || !cfg.channel_id) return { ok: true, skipped: "disabled" };

    const { data: existing } = await supabase
      .from("discord_product_autopost_posts")
      .select("product_id, message_id, channel_id")
      .eq("product_id", productId)
      .maybeSingle();

    if (mode === "create") {
      if (existing) return { ok: true, skipped: "already_posted" };
      const { error: reserveErr } = await supabase
        .from("discord_product_autopost_posts")
        .insert({ product_id: productId, channel_id: cfg.channel_id });
      if (reserveErr) return { ok: true, skipped: "race" };
    } else if (!existing?.message_id) {
      return { ok: false, error: "no_existing_post" };
    }

    const { data: product } = await supabase
      .from("products")
      .select("id, name, description, price, image_url, image_urls, product_type")
      .eq("id", productId)
      .maybeSingle();
    if (!product) {
      if (mode === "create") {
        await supabase.from("discord_product_autopost_posts").delete().eq("product_id", productId);
      }
      return { ok: false, error: "product_not_found" };
    }

    const [{ data: pcRows }, { data: psRows }, { data: variantGroups }, { data: variants }] = await Promise.all([
      supabase.from("product_categories").select("category_id").eq("product_id", productId),
      supabase.from("product_subcategories").select("subcategory_id").eq("product_id", productId),
      supabase
        .from("product_variant_groups")
        .select("id, name, sort_order")
        .eq("product_id", productId)
        .order("sort_order"),
      supabase
        .from("product_variants")
        .select("id, label, price, promo_price, group_id, sort_order")
        .eq("product_id", productId)
        .order("sort_order"),
    ]);

    const catIds = (pcRows || []).map((r: any) => r.category_id);
    const subIds = (psRows || []).map((r: any) => r.subcategory_id);
    const [{ data: catsRaw }, { data: subsRaw }] = await Promise.all([
      catIds.length
        ? supabase.from("categories").select("id, name").in("id", catIds)
        : Promise.resolve({ data: [] as any[] }),
      subIds.length
        ? supabase.from("subcategories").select("id, name").in("id", subIds)
        : Promise.resolve({ data: [] as any[] }),
    ]);

    const [name, description] = await Promise.all([decryptAES(product.name), decryptAES(product.description)]);
    const catNames = await Promise.all((catsRaw || []).map((c: any) => decryptAES(c.name)));
    const subNames = await Promise.all((subsRaw || []).map((s: any) => decryptAES(s.name)));
    const groupNames = await Promise.all(
      (variantGroups || []).map(async (g: any) => ({ id: g.id, name: await decryptAES(g.name), sort_order: g.sort_order })),
    );
    const variantLabels = await Promise.all(
      (variants || []).map(async (v: any) => ({ ...v, label: await decryptAES(v.label) })),
    );

    const menuLine =
      [catNames.filter(Boolean).join(", "), subNames.filter(Boolean).join(", ")].filter(Boolean).join(" › ") || "—";
    const typeLine =
      String(product.product_type || "")
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean)
        .join(" • ") || "—";

    const fields: { name: string; value: string; inline?: boolean }[] = [
      { name: "📂 Menu / Sous-catégories", value: menuLine.slice(0, 1024), inline: false },
      { name: "🏷️ Type de produit", value: typeLine.slice(0, 1024), inline: false },
      { name: "\u200b", value: "\u2800", inline: false },
    ];

    const variantLine = (v: any) => {
      const promo = v.promo_price && Number(v.promo_price) > 0;
      const priceStr = promo
        ? `~~${formatPrice(v.price)}~~ **${formatPrice(v.promo_price)}**`
        : `**${formatPrice(v.price)}**`;
      return `• ${v.label} — ${priceStr}`;
    };

    for (const g of groupNames) {
      const items = variantLabels.filter((v) => v.group_id === g.id);
      if (!items.length) continue;
      fields.push({
        name: `🎚️ ${g.name || "Déclinaisons"}`.slice(0, 256),
        value: items.map(variantLine).join("\n").slice(0, 1024),
        inline: false,
      });
    }

    const ungrouped = variantLabels.filter((v) => !v.group_id);
    if (ungrouped.length) {
      fields.push({
        name: "🎚️ Déclinaisons",
        value: ungrouped.map(variantLine).join("\n").slice(0, 1024),
        inline: false,
      });
    }
    if (!variantLabels.length) {
      fields.push({ name: "💶 Prix", value: `**${formatPrice(product.price)}**`, inline: false });
    }

    const heroImg = product.image_url || (Array.isArray(product.image_urls) ? product.image_urls[0] : null);
    const embed: any = {
      title: (name || "Nouveau produit").slice(0, 256),
      description: (description || "").slice(0, 4000) || undefined,
      color: PRODUCT_COLOR,
      fields,
      footer: { text: "PLUGS MARKET — Nouveau produit" },
      timestamp: new Date().toISOString(),
    };
    if (heroImg) embed.image = { url: heroImg };

    const row: any = { type: 1, components: [] };
    row.components.push({
      type: 2,
      style: 5,
      label: "🛒 Voir le produit",
      url: `${siteBaseUrl()}/product/${product.id}`,
    });
    if (cfg.support_button_id) {
      row.components.push({
        type: 2,
        style: 1,
        label: "🎫 Support",
        custom_id: `ticket_open_${cfg.support_button_id}`,
      });
    }
    const components = [row];

    const token = await getBotToken();
    if (!token) {
      if (mode === "create") await supabase.from("discord_product_autopost_posts").delete().eq("product_id", productId);
      return { ok: false, error: "no_bot" };
    }

    let res: Response;
    if (mode === "update") {
      const msgId = existing!.message_id;
      const url =
        cfg.channel_type === 15
          ? `${DISCORD_API}/channels/${msgId}/messages/${msgId}`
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
    let parsed: any = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = text;
    }

    if (!res.ok) {
      if (mode === "create") await supabase.from("discord_product_autopost_posts").delete().eq("product_id", productId);
      return { ok: false, status: res.status, error: parsed };
    }

    if (mode === "update") return { ok: true, updated: productId, message_id: existing!.message_id };

    const messageId = parsed?.id || parsed?.message?.id || null;
    await supabase.from("discord_product_autopost_posts").update({ message_id: messageId }).eq("product_id", productId);
    return { ok: true, posted: productId, message_id: messageId };
  } catch (e: any) {
    return { ok: false, error: e?.message || "Erreur serveur" };
  }
}

/* ---------- Verify / resync (paginé) ---------- */
type Task =
  | { type: "update"; product_id: string; message_id: string; channel_id: string | null }
  | { type: "delete_orphan"; product_id: string; message_id: string | null; channel_id: string | null }
  | { type: "repost_missing"; product_id: string; message_id: string | null; channel_id: string | null }
  | { type: "create_new"; product_id: string };

export async function handleDiscordProductAutopostVerify(body: Record<string, any>): Promise<any> {
  try {
    if (!(await isAdminSession(body?.session_token))) {
      return { ok: false, success: false, error: "unauthorized" };
    }
    const supabase = db();
    const sessionToken = body?.session_token;

    const offset = Math.max(0, Number(body?.offset ?? 0) | 0);
    const requestedLimit = Number(body?.limit ?? 10);
    const limit = Math.min(Math.max(isFinite(requestedLimit) ? requestedLimit : 10, 1), 20);

    const { data: cfg } = await supabase
      .from("discord_product_autopost_config")
      .select("enabled, guild_id, channel_id, channel_type, support_button_id")
      .eq("id", 1)
      .maybeSingle();
    if (!cfg?.enabled || !cfg.channel_id) return { ok: false, success: false, error: "autopost_disabled" };

    const token = await getBotToken();
    if (!token) return { ok: false, success: false, error: "no_bot" };
    const isForum = cfg.channel_type === 15;

    const [{ data: products }, { data: posts }] = await Promise.all([
      supabase.from("products").select("id"),
      supabase.from("discord_product_autopost_posts").select("product_id, message_id, channel_id"),
    ]);

    const productIds = new Set<string>((products || []).map((p: any) => p.id));
    const postedIds = new Set<string>((posts || []).map((p: any) => p.product_id));

    const discordExists = async (p: any): Promise<boolean> => {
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
    };

    const sortedPosts = [...(posts || [])].sort((a: any, b: any) =>
      String(a.product_id).localeCompare(String(b.product_id)),
    );

    const tasks: Task[] = [];
    for (const p of sortedPosts) {
      if (!productIds.has(p.product_id)) {
        tasks.push({
          type: "delete_orphan",
          product_id: p.product_id,
          message_id: p.message_id,
          channel_id: p.channel_id,
        });
        continue;
      }
      const onDiscord = await discordExists(p);
      tasks.push({
        type: onDiscord ? "update" : "repost_missing",
        product_id: p.product_id,
        message_id: p.message_id,
        channel_id: p.channel_id,
      } as Task);
    }

    const newOnes = (products || [])
      .filter((p: any) => !postedIds.has(p.id))
      .map((p: any) => p.id)
      .sort((a: string, b: string) => a.localeCompare(b));
    for (const id of newOnes) tasks.push({ type: "create_new", product_id: id });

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
            } catch {
              /* ignore */
            }
          }
          await supabase.from("discord_product_autopost_posts").delete().eq("product_id", task.product_id);
          deleted++;
        } else if (task.type === "update") {
          const r = await handleDiscordProductAutopost({
            product_id: task.product_id,
            mode: "update",
            session_token: sessionToken,
          });
          if (r?.ok) updated++;
          else failed++;
        } else {
          if (task.type === "repost_missing") {
            await supabase.from("discord_product_autopost_posts").delete().eq("product_id", task.product_id);
          }
          const r = await handleDiscordProductAutopost({
            product_id: task.product_id,
            session_token: sessionToken,
          });
          if (r?.ok && r?.posted) reposted++;
          else if (!r?.ok) failed++;
        }
      } catch {
        failed++;
      }
      await new Promise((res) => setTimeout(res, 250));
    }

    return {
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
    };
  } catch (e: any) {
    return { ok: false, success: false, error: e?.message || "Erreur serveur" };
  }
}
