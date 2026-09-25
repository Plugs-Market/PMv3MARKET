import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { hashSessionToken, legacySessionTokenHash } from "../_shared/session-crypto.ts";
import { SITE_BASE_URL } from "../_shared/site-url.ts";
import { encryptAES, decryptAES } from "../_shared/aes.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

async function deriveWebhookSecret(suffix = ""): Promise<string> {
  const base = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const data = new TextEncoder().encode(`telegram-webhook:v1:${base}`);
  const buf = await crypto.subtle.digest("SHA-256", data);
  const hex = Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
  return suffix ? `${hex.slice(0, 48)}_${suffix}` : hex.slice(0, 56);
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// Convert Telegram message text + entities into HTML (preserves bold, italic,
// links, code, etc. exactly as originally posted). Uses UTF-16 code-unit offsets
// as required by the Telegram API.
function entitiesToHtml(text: string, entities: any[] | null | undefined): string {
  if (!text) return "";
  if (!entities || entities.length === 0) return escapeHtml(text);

  // Telegram offsets/lengths are in UTF-16 code units — JS strings are too.
  const units: string[] = [];
  for (let i = 0; i < text.length; i++) units.push(text[i]);

  // Build open/close tag arrays per position
  const opens: string[][] = Array.from({ length: units.length + 1 }, () => []);
  const closes: string[][] = Array.from({ length: units.length + 1 }, () => []);

  // Sort by offset asc, length desc so outer tags wrap inner ones
  const sorted = [...entities].sort((a, b) => a.offset - b.offset || b.length - a.length);

  for (const e of sorted) {
    const start = e.offset;
    const end = e.offset + e.length;
    if (start < 0 || end > units.length) continue;
    let openTag = "";
    let closeTag = "";
    switch (e.type) {
      case "bold": openTag = "<b>"; closeTag = "</b>"; break;
      case "italic": openTag = "<i>"; closeTag = "</i>"; break;
      case "underline": openTag = "<u>"; closeTag = "</u>"; break;
      case "strikethrough": openTag = "<s>"; closeTag = "</s>"; break;
      case "spoiler": openTag = '<span class="tg-spoiler">'; closeTag = "</span>"; break;
      case "code": openTag = "<code>"; closeTag = "</code>"; break;
      case "pre": {
        const lang = e.language ? ` class="language-${escapeHtml(e.language)}"` : "";
        openTag = `<pre><code${lang}>`; closeTag = "</code></pre>"; break;
      }
      case "blockquote": openTag = "<blockquote>"; closeTag = "</blockquote>"; break;
      case "text_link": {
        const url = e.url || "";
        openTag = `<a href="${escapeHtml(url)}">`; closeTag = "</a>"; break;
      }
      case "text_mention": {
        const uid = e.user?.id;
        openTag = uid ? `<a href="tg://user?id=${uid}">` : "";
        closeTag = uid ? "</a>" : "";
        break;
      }
      // url, mention, hashtag, email, phone_number, bot_command, cashtag — no formatting,
      // Telegram auto-detects them on render.
      default: continue;
    }
    if (!openTag) continue;
    opens[start].push(openTag);
    closes[end].unshift(closeTag);
  }

  let out = "";
  for (let i = 0; i <= units.length; i++) {
    for (const c of closes[i]) out += c;
    for (const o of opens[i]) out += o;
    if (i < units.length) out += escapeHtml(units[i]);
  }
  return out;
}

async function hashTokenSHA256(value: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(value);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hashBuffer)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function validateAdmin(supabase: ReturnType<typeof createClient>, token: string | null) {
  if (!token) return null;
  const tokenHash = await hashSessionToken(token);
  const { data: session } = await supabase
    .from("session_tokens")
    .select("user_id, expires_at")
    .in("token_hash", [tokenHash, await legacySessionTokenHash(token)])
    .maybeSingle();
  if (!session || new Date(session.expires_at) < new Date()) return null;
  const { data: user } = await supabase
    .from("app_users")
    .select("id, grade")
    .eq("id", session.user_id)
    .maybeSingle();
  if (!user || (user.grade !== "Admin")) return null;
  return user;
}

// Simple AES-GCM encrypt/decrypt for bot token storage
async function getKey(): Promise<CryptoKey> {
  const raw = Deno.env.get("AES_ENCRYPTION_KEY");
  if (!raw) throw new Error("AES_ENCRYPTION_KEY is not configured");
  const keyBytes = new TextEncoder().encode(raw.slice(0, 32).padEnd(32, "0"));
  return crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["encrypt", "decrypt"]);
}

async function encrypt(text: string): Promise<string> {
  const key = await getKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(text);
  const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoded);
  const combined = new Uint8Array(iv.length + new Uint8Array(cipher).length);
  combined.set(iv);
  combined.set(new Uint8Array(cipher), iv.length);
  return btoa(String.fromCharCode(...combined));
}

async function decrypt(b64: string): Promise<string> {
  const key = await getKey();
  const combined = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const iv = combined.slice(0, 12);
  const data = combined.slice(12);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, data);
  return new TextDecoder().decode(plain);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );





    const contentType = req.headers.get("content-type") || "";
    let body: any;
    
    if (contentType.includes("multipart/form-data")) {
      const formData = await req.formData();
      body = {
        action: formData.get("action") as string,
        session_token: formData.get("session_token") as string,
        message_text: formData.get("message_text") as string,
        buttons: formData.get("buttons") ? JSON.parse(formData.get("buttons") as string) : undefined,
        image_file: formData.get("image_file") as File | null,
        subscription_image_file: formData.get("subscription_image_file") as File | null,
        media_files: formData.getAll("media_files").filter((f) => f instanceof File) as File[],
        library_media: formData.get("library_media") ? JSON.parse(formData.get("library_media") as string) : undefined,
        bot_target: formData.get("bot_target") as string | null,
        remove_image: formData.get("remove_image") === "true",
        remove_subscription_image: formData.get("remove_subscription_image") === "true",
        captcha_enabled: formData.get("captcha_enabled") as string | null,
        captcha_message: formData.get("captcha_message") as string | null,
        backup_captcha_enabled: formData.get("backup_captcha_enabled") as string | null,
        backup_welcome_enabled: formData.get("backup_welcome_enabled") as string | null,
        backup_subscription_enabled: formData.get("backup_subscription_enabled") as string | null,
        main_subscription_enabled: formData.get("main_subscription_enabled") as string | null,
        subscription_enabled: formData.get("subscription_enabled") as string | null,
        subscription_chat_id: formData.get("subscription_chat_id") as string | null,
        subscription_chat_title: formData.get("subscription_chat_title") as string | null,
        subscription_invite_text: formData.get("subscription_invite_text") as string | null,
        subscription_join_button: formData.get("subscription_join_button") as string | null,
        subscription_verify_button: formData.get("subscription_verify_button") as string | null,
        subscription_failed_message: formData.get("subscription_failed_message") as string | null,
        subscription_success_message: formData.get("subscription_success_message") as string | null,
        subscription_image_url: formData.get("subscription_image_url") as string | null,
        subscription_targets: formData.get("subscription_targets") as string | null,
        subscription_require_all: formData.get("subscription_require_all") as string | null,
        subscription_bot_targets: formData.get("subscription_bot_targets") as string | null,
        subscription_buttons: formData.get("subscription_buttons") as string | null,
      };
    } else {
      body = await req.json();
    }

    const { action, session_token, bot_token, image_url, message_text, buttons } = body;

    // --- get_config: no admin required, just valid session ---
    if (action === "get_config") {
      const admin = await validateAdmin(supabase, session_token || null);
      if (!admin) {
        return new Response(
          JSON.stringify({ error: "Accès refusé" }),
          { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { data: cfg } = await supabase
        .from("telegram_config")
        .select("bot_username, bot_name, is_connected, bot_token_encrypted, backup_bot_token_encrypted, backup_bot_enabled, support_bot_token_encrypted, support_bot_username, support_bot_name, support_bot_enabled")
        .eq("id", 1)
        .maybeSingle();

      const result: any = {
        bot_username: cfg?.bot_username || null,
        bot_name: cfg?.bot_name || null,
        is_connected: cfg?.is_connected || false,
        bot_token_masked: null,
        backup_bot_token_masked: null,
        backup_bot_enabled: cfg?.backup_bot_enabled || false,
        support_bot_token_masked: null,
        support_bot_username: cfg?.support_bot_username || null,
        support_bot_name: cfg?.support_bot_name || null,
        support_bot_enabled: cfg?.support_bot_enabled || false,
      };

      if (cfg?.bot_token_encrypted) {
        try {
          const token = await decrypt(cfg.bot_token_encrypted);
          result.bot_token_masked = "•".repeat(20) + token.slice(-4);
        } catch {}
      }

      if (cfg?.backup_bot_token_encrypted) {
        try {
          const token = await decrypt(cfg.backup_bot_token_encrypted);
          result.backup_bot_token_masked = "•".repeat(20) + token.slice(-4);
        } catch {}
      }

      if (cfg?.support_bot_token_encrypted) {
        try {
          const token = await decrypt(cfg.support_bot_token_encrypted);
          result.support_bot_token_masked = "•".repeat(20) + token.slice(-4);
        } catch {}
      }


      return new Response(
        JSON.stringify({ success: true, config: result }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const admin = await validateAdmin(supabase, session_token || null);
    if (!admin) {
      return new Response(
        JSON.stringify({ error: "Accès refusé" }),
        { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (action === "save_token") {
      if (!bot_token) {
        return new Response(
          JSON.stringify({ error: "Token manquant" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Pre-validate token format to avoid calling Telegram with garbage
      const token = String(bot_token).trim();
      if (!/^\d+:[A-Za-z0-9_-]{20,}$/.test(token)) {
        return new Response(
          JSON.stringify({ error: "Format de token invalide — attendu '123456789:ABC...' depuis @BotFather" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Validate token with Telegram API
      const tgRes = await fetch(`https://api.telegram.org/bot${token}/getMe`);
      const tgData = await tgRes.json().catch(() => ({}));

      if (!tgRes.ok || !tgData?.ok) {
        return new Response(
          JSON.stringify({ error: `Token invalide — ${tgData?.description || "vérifiez avec @BotFather"}` }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const encrypted = await encrypt(bot_token);

      const { error } = await supabase
        .from("telegram_config")
        .update({
          bot_token_encrypted: encrypted,
          bot_username: tgData.result.username,
          bot_name: tgData.result.first_name,
          is_connected: true,
          updated_at: new Date().toISOString(),
        })
        .eq("id", 1);

      if (error) throw error;

      // Set webhook URL
      const webhookUrl = `${Deno.env.get("SUPABASE_URL")}/functions/v1/telegram-webhook`;
      const mainSecret = await deriveWebhookSecret();
      await fetch(`https://api.telegram.org/bot${bot_token}/setWebhook`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: webhookUrl, secret_token: mainSecret, allowed_updates: ["message", "channel_post", "callback_query", "my_chat_member"] }),
      });

      return new Response(
        JSON.stringify({
          success: true,
          bot_info: {
            username: tgData.result.username,
            first_name: tgData.result.first_name,
          },
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (action === "save_backup_token") {
      if (!bot_token) {
        return new Response(
          JSON.stringify({ error: "Token manquant" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      const bToken = String(bot_token).trim();
      if (!/^\d+:[A-Za-z0-9_-]{20,}$/.test(bToken)) {
        return new Response(
          JSON.stringify({ error: "Format de token invalide — attendu '123456789:ABC...' depuis @BotFather" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      // Validate token via Telegram getMe (don't activate webhook)
      const tgRes = await fetch(`https://api.telegram.org/bot${bToken}/getMe`);
      const tgData = await tgRes.json().catch(() => ({}));
      if (!tgRes.ok || !tgData?.ok) {
        return new Response(
          JSON.stringify({ error: `Token de secours invalide — ${tgData?.description || "vérifiez avec @BotFather"}` }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      const encrypted = await encrypt(bot_token);
      const { error } = await supabase
        .from("telegram_config")
        .update({ backup_bot_token_encrypted: encrypted, updated_at: new Date().toISOString() })
        .eq("id", 1);
      if (error) throw error;
      return new Response(
        JSON.stringify({
          success: true,
          backup_bot_info: { username: tgData.result.username, first_name: tgData.result.first_name },
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (action === "clear_backup_token") {
      // Try to remove backup webhook before clearing
      try {
        const { data: prev } = await supabase
          .from("telegram_config")
          .select("backup_bot_token_encrypted")
          .eq("id", 1)
          .maybeSingle();
        if (prev?.backup_bot_token_encrypted) {
          const tk = await decrypt(prev.backup_bot_token_encrypted);
          await fetch(`https://api.telegram.org/bot${tk}/deleteWebhook`, { method: "POST" });
        }
      } catch (e) {
        console.error("backup deleteWebhook failed:", e);
      }

      const { error } = await supabase
        .from("telegram_config")
        .update({
          backup_bot_token_encrypted: null,
          backup_bot_enabled: false,
          updated_at: new Date().toISOString(),
        })
        .eq("id", 1);
      if (error) throw error;
      return new Response(
        JSON.stringify({ success: true }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // ---------------------------------------------------------------
    // BOT SUPPORT (3ème bot — mode secrétariat)
    // ---------------------------------------------------------------
    if (action === "save_support_token") {
      if (!bot_token) {
        return new Response(
          JSON.stringify({ error: "Token manquant" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      const sToken = String(bot_token).trim();
      if (!/^\d+:[A-Za-z0-9_-]{20,}$/.test(sToken)) {
        return new Response(
          JSON.stringify({ error: "Format de token invalide — attendu '123456789:ABC...' depuis @BotFather" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      const tgRes = await fetch(`https://api.telegram.org/bot${sToken}/getMe`);
      const tgData = await tgRes.json().catch(() => ({}));
      if (!tgRes.ok || !tgData?.ok) {
        return new Response(
          JSON.stringify({ error: `Token support invalide — ${tgData?.description || "vérifiez avec @BotFather"}` }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const encrypted = await encrypt(sToken);
      const { error } = await supabase
        .from("telegram_config")
        .update({
          support_bot_token_encrypted: encrypted,
          support_bot_username: tgData.result.username,
          support_bot_name: tgData.result.first_name,
          updated_at: new Date().toISOString(),
        })
        .eq("id", 1);
      if (error) throw error;

      // Enregistre le webhook dédié (indépendant des 2 autres bots)
      const supportSecret = await deriveWebhookSecret("support");
      const supportWebhookUrl = `${Deno.env.get("SUPABASE_URL")}/functions/v1/telegram-support-webhook`;
      const setRes = await fetch(`https://api.telegram.org/bot${sToken}/setWebhook`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: supportWebhookUrl,
          secret_token: supportSecret,
          allowed_updates: ["message", "edited_message", "callback_query", "my_chat_member", "business_connection", "business_message", "edited_business_message", "deleted_business_messages"],
        }),
      });
      const setData = await setRes.json().catch(() => ({}));

      return new Response(
        JSON.stringify({
          success: true,
          webhook_ok: !!setData?.ok,
          webhook_error: setData?.ok ? null : (setData?.description || null),
          support_bot_info: { username: tgData.result.username, first_name: tgData.result.first_name },
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (action === "clear_support_token") {
      try {
        const { data: prev } = await supabase
          .from("telegram_config")
          .select("support_bot_token_encrypted")
          .eq("id", 1)
          .maybeSingle();
        if (prev?.support_bot_token_encrypted) {
          const tk = await decrypt(prev.support_bot_token_encrypted);
          await fetch(`https://api.telegram.org/bot${tk}/deleteWebhook`, { method: "POST" });
        }
      } catch (e) {
        console.error("support deleteWebhook failed:", e);
      }
      const { error } = await supabase
        .from("telegram_config")
        .update({
          support_bot_token_encrypted: null,
          support_bot_username: null,
          support_bot_name: null,
          support_bot_enabled: false,
          updated_at: new Date().toISOString(),
        })
        .eq("id", 1);
      if (error) throw error;
      return new Response(
        JSON.stringify({ success: true }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (action === "set_support_enabled") {
      const enabled = !!(body as any).enabled;
      const { data: cfg } = await supabase
        .from("telegram_config")
        .select("support_bot_token_encrypted")
        .eq("id", 1)
        .maybeSingle();
      if (enabled && !cfg?.support_bot_token_encrypted) {
        return new Response(
          JSON.stringify({ error: "Aucun token support enregistré" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      if (cfg?.support_bot_token_encrypted) {
        try {
          const tk = await decrypt(cfg.support_bot_token_encrypted);
          if (enabled) {
            const supportSecret = await deriveWebhookSecret("support");
            await fetch(`https://api.telegram.org/bot${tk}/setWebhook`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                url: `${Deno.env.get("SUPABASE_URL")}/functions/v1/telegram-support-webhook`,
                secret_token: supportSecret,
                allowed_updates: ["message", "edited_message", "callback_query", "my_chat_member", "business_connection", "business_message", "edited_business_message", "deleted_business_messages"],
              }),
            });
          } else {
            await fetch(`https://api.telegram.org/bot${tk}/deleteWebhook`, { method: "POST" });
          }
        } catch (e) {
          console.error("support webhook toggle failed:", e);
        }
      }
      const { error } = await supabase
        .from("telegram_config")
        .update({ support_bot_enabled: enabled, updated_at: new Date().toISOString() })
        .eq("id", 1);
      if (error) throw error;
      return new Response(
        JSON.stringify({ success: true, enabled }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (action === "test_support_bot") {
      const { data: cfg } = await supabase
        .from("telegram_config")
        .select("support_bot_token_encrypted")
        .eq("id", 1)
        .maybeSingle();
      if (!cfg?.support_bot_token_encrypted) {
        return new Response(
          JSON.stringify({ error: "Aucun bot support configuré" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      const tk = await decrypt(cfg.support_bot_token_encrypted);
      const [meRes, hookRes] = await Promise.all([
        fetch(`https://api.telegram.org/bot${tk}/getMe`),
        fetch(`https://api.telegram.org/bot${tk}/getWebhookInfo`),
      ]);
      const me = await meRes.json().catch(() => ({}));
      const hook = await hookRes.json().catch(() => ({}));
      if (!me?.ok) {
        return new Response(
          JSON.stringify({ error: me?.description || "Le bot support ne répond pas" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      return new Response(
        JSON.stringify({
          success: true,
          bot: { username: me.result.username, first_name: me.result.first_name },
          webhook: {
            url: hook?.result?.url || null,
            pending_update_count: hook?.result?.pending_update_count ?? null,
            last_error_message: hook?.result?.last_error_message || null,
          },
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }



    if (action === "set_backup_enabled") {
      const enabled = !!(body as any).enabled;

      const { data: cfg } = await supabase
        .from("telegram_config")
        .select("backup_bot_token_encrypted")
        .eq("id", 1)
        .maybeSingle();

      if (enabled && !cfg?.backup_bot_token_encrypted) {
        return new Response(
          JSON.stringify({ error: "Aucun token de secours enregistré" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      if (cfg?.backup_bot_token_encrypted) {
        try {
          const tk = await decrypt(cfg.backup_bot_token_encrypted);
          const webhookUrl = `${Deno.env.get("SUPABASE_URL")}/functions/v1/telegram-webhook`;
          if (enabled) {
            const backupSecret = await deriveWebhookSecret("backup");
            const setRes = await fetch(`https://api.telegram.org/bot${tk}/setWebhook`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                url: webhookUrl,
                secret_token: backupSecret,
                allowed_updates: ["message", "channel_post", "callback_query", "my_chat_member"],
              }),
            });
            const setData = await setRes.json();
            if (!setRes.ok || !setData.ok) {
              return new Response(
                JSON.stringify({ error: setData?.description || "Echec setWebhook backup" }),
                { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
              );
            }
          } else {
            await fetch(`https://api.telegram.org/bot${tk}/deleteWebhook`, { method: "POST" });
          }
        } catch (e) {
          console.error("backup webhook toggle failed:", e);
          return new Response(
            JSON.stringify({ error: "Erreur webhook backup" }),
            { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }
      }

      const { error } = await supabase
        .from("telegram_config")
        .update({ backup_bot_enabled: enabled, updated_at: new Date().toISOString() })
        .eq("id", 1);
      if (error) throw error;

      return new Response(
        JSON.stringify({ success: true, backup_bot_enabled: enabled }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (action === "test_bot") {
      const { data: config } = await supabase
        .from("telegram_config")
        .select("bot_token_encrypted")
        .eq("id", 1)
        .maybeSingle();

      if (!config?.bot_token_encrypted) {
        return new Response(
          JSON.stringify({ error: "Aucun bot configuré" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const token = await decrypt(config.bot_token_encrypted);
      const tgRes = await fetch(`https://api.telegram.org/bot${token}/getMe`);
      const tgData = await tgRes.json();

      if (!tgRes.ok || !tgData.ok) {
        return new Response(
          JSON.stringify({ error: "Le bot ne répond pas" }),
          { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      return new Response(
        JSON.stringify({ success: true, bot: tgData.result }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (action === "get_welcome") {
      const { data: welcome } = await supabase
        .from("telegram_welcome")
        .select("*")
        .eq("id", 1)
        .maybeSingle();

      return new Response(
        JSON.stringify({ success: true, welcome: welcome || { image_url: null, message_text: "Bienvenue ! 👋", buttons: [], captcha_enabled: false, captcha_message: "Entrez le code : {captcha}" } }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (action === "list_admin_groups") {
      // Return groups/channels where the bot is administrator (with fresh status check)
      const { data: groups } = await supabase
        .from("telegram_groups")
        .select("chat_id, chat_type, title, username, bot_status")
        .order("last_seen_at", { ascending: false });

      const { data: cfg } = await supabase
        .from("telegram_config")
        .select("bot_token_encrypted")
        .eq("id", 1)
        .maybeSingle();

      let admin: any[] = [];
      if (cfg?.bot_token_encrypted) {
        const tk = await decrypt(cfg.bot_token_encrypted);
        const me = await fetch(`https://api.telegram.org/bot${tk}/getMe`).then(r => r.json()).catch(() => null);
        const botId = me?.result?.id;
        for (const g of groups || []) {
          if (!botId) break;
          try {
            const r = await fetch(`https://api.telegram.org/bot${tk}/getChatMember`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ chat_id: g.chat_id, user_id: botId }),
            });
            const d = await r.json();
            if (d.ok && d.result?.status === "administrator") {
              admin.push({ ...g, bot_status: "administrator" });
            }
          } catch { /* skip */ }
        }
      }

      return new Response(
        JSON.stringify({ success: true, groups: admin }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (action === "save_welcome") {
      // Read existing values to preserve them when client doesn't send anything
      const { data: existing } = await supabase
        .from("telegram_welcome")
        .select("image_url, subscription_image_url")
        .eq("id", 1)
        .maybeSingle();

      // --- Welcome image ---
      // Priority: new uploaded file > explicit removal > explicit URL provided > existing
      let finalImageUrl: string | null = existing?.image_url ?? null;

      if (body.image_file && body.image_file instanceof File) {
        const file = body.image_file as File;
        if (!/^image\/(jpeg|png|webp|gif)$/.test((file.type || "").toLowerCase()) || file.size > 10 * 1024 * 1024) {
          throw new Error("Image invalide (JPEG/PNG/WEBP/GIF, 10 Mo max)");
        }
        const ext = file.name.split(".").pop() || "jpg";
        const fileName = `welcome_${Date.now()}.${ext}`;
        const { error: uploadError } = await supabase.storage
          .from("telegram-images")
          .upload(fileName, file, { contentType: file.type, upsert: true });
        if (uploadError) throw uploadError;
        const { data: publicUrl } = supabase.storage
          .from("telegram-images")
          .getPublicUrl(fileName);
        finalImageUrl = publicUrl.publicUrl;
      } else if (body.remove_image) {
        finalImageUrl = null;
      } else if (typeof image_url === "string" && image_url.length > 0) {
        finalImageUrl = image_url;
      } else if (typeof body.image_url === "string" && body.image_url.length > 0) {
        finalImageUrl = body.image_url;
      }

      // --- Subscription image ---
      let finalSubscriptionImageUrl: string | null = existing?.subscription_image_url ?? null;

      if (body.subscription_image_file && body.subscription_image_file instanceof File) {
        const file = body.subscription_image_file as File;
        if (!/^image\/(jpeg|png|webp|gif)$/.test((file.type || "").toLowerCase()) || file.size > 10 * 1024 * 1024) {
          throw new Error("Image invalide (JPEG/PNG/WEBP/GIF, 10 Mo max)");
        }
        const ext = file.name.split(".").pop() || "jpg";
        const fileName = `subscription_${Date.now()}.${ext}`;
        const { error: upErr } = await supabase.storage
          .from("telegram-images")
          .upload(fileName, file, { contentType: file.type, upsert: true });
        if (upErr) throw upErr;
        const { data: pub } = supabase.storage.from("telegram-images").getPublicUrl(fileName);
        finalSubscriptionImageUrl = pub.publicUrl;
      } else if (body.remove_subscription_image) {
        finalSubscriptionImageUrl = null;
      } else if (typeof body.subscription_image_url === "string" && body.subscription_image_url.length > 0) {
        finalSubscriptionImageUrl = body.subscription_image_url;
      }

      const updateData: any = {
        image_url: finalImageUrl,
        subscription_image_url: finalSubscriptionImageUrl,
        buttons: buttons || [],
        updated_at: new Date().toISOString(),
      };
      if (message_text !== undefined && message_text !== null) {
        updateData.message_text = message_text || "Bienvenue ! 👋";
      }
      if (body.captcha_enabled !== undefined) {
        updateData.captcha_enabled = body.captcha_enabled === true || body.captcha_enabled === "true";
      }
      if (body.captcha_message !== undefined) {
        updateData.captcha_message = body.captcha_message || "Entrez le code : {captcha}";
      }
      if (body.subscription_enabled !== undefined) {
        updateData.subscription_enabled = body.subscription_enabled === true || body.subscription_enabled === "true";
      }
      if (body.subscription_chat_id !== undefined) {
        updateData.subscription_chat_id = body.subscription_chat_id ? Number(body.subscription_chat_id) : null;
      }
      if (body.subscription_chat_title !== undefined) {
        updateData.subscription_chat_title = body.subscription_chat_title || null;
      }
      if (body.subscription_invite_text !== undefined && body.subscription_invite_text !== null) {
        updateData.subscription_invite_text = body.subscription_invite_text;
      }
      if (body.subscription_join_button !== undefined && body.subscription_join_button !== null) {
        updateData.subscription_join_button = body.subscription_join_button;
      }
      if (body.subscription_verify_button !== undefined && body.subscription_verify_button !== null) {
        updateData.subscription_verify_button = body.subscription_verify_button;
      }
      if (body.subscription_failed_message !== undefined && body.subscription_failed_message !== null) {
        updateData.subscription_failed_message = body.subscription_failed_message;
      }
      if (body.subscription_success_message !== undefined && body.subscription_success_message !== null) {
        updateData.subscription_success_message = body.subscription_success_message;
      }
      if (body.backup_captcha_enabled !== undefined) {
        updateData.backup_captcha_enabled = body.backup_captcha_enabled === true || body.backup_captcha_enabled === "true";
      }
      if (body.backup_welcome_enabled !== undefined) {
        updateData.backup_welcome_enabled = body.backup_welcome_enabled === true || body.backup_welcome_enabled === "true";
      }
      if (body.backup_subscription_enabled !== undefined) {
        updateData.backup_subscription_enabled = body.backup_subscription_enabled === true || body.backup_subscription_enabled === "true";
      }
      if (body.main_subscription_enabled !== undefined) {
        updateData.main_subscription_enabled = body.main_subscription_enabled === true || body.main_subscription_enabled === "true";
      }
      if (body.subscription_targets !== undefined) {
        let arr: any[] = [];
        try {
          arr = typeof body.subscription_targets === "string"
            ? JSON.parse(body.subscription_targets)
            : body.subscription_targets;
        } catch { arr = []; }
        if (!Array.isArray(arr)) arr = [];
        updateData.subscription_targets = arr
          .filter((t: any) => t && t.chat_id)
          .map((t: any, i: number) => ({
            chat_id: Number(t.chat_id),
            title: typeof t.title === "string" ? t.title : null,
            username: typeof t.username === "string" ? t.username.replace(/^@/, "") : null,
            invite_url: typeof t.invite_url === "string" ? t.invite_url.trim() : "",
            button_label: typeof t.button_label === "string" ? t.button_label : "",
            row: typeof t.row === "number" ? t.row : i,
            sort_order: typeof t.sort_order === "number" ? t.sort_order : i,
          }));
      }
      if (body.subscription_require_all !== undefined) {
        updateData.subscription_require_all = body.subscription_require_all === true || body.subscription_require_all === "true";
      }
      if (body.subscription_bot_targets !== undefined) {
        let arr: any[] = [];
        try {
          arr = typeof body.subscription_bot_targets === "string"
            ? JSON.parse(body.subscription_bot_targets)
            : body.subscription_bot_targets;
        } catch { arr = []; }
        if (!Array.isArray(arr)) arr = [];
        updateData.subscription_bot_targets = arr
          .filter((t: any) => t && (t.kind === "main" || t.kind === "backup"))
          .map((t: any, i: number) => ({
            kind: t.kind === "backup" ? "backup" : "main",
            button_label: typeof t.button_label === "string" ? t.button_label : "",
            row: typeof t.row === "number" ? t.row : i,
            sort_order: typeof t.sort_order === "number" ? t.sort_order : i,
          }));
      }
      if (body.subscription_buttons !== undefined) {
        let arr: any[] = [];
        try {
          arr = typeof body.subscription_buttons === "string"
            ? JSON.parse(body.subscription_buttons)
            : body.subscription_buttons;
        } catch { arr = []; }
        if (!Array.isArray(arr)) arr = [];
        updateData.subscription_buttons = arr
          .filter((b: any) => b && typeof b.text === "string" && b.text.trim().length > 0)
          .map((b: any, i: number) => {
            const type = b.type === "miniapp" ? "miniapp" : b.type === "invite" ? "invite" : b.type === "bot" ? "bot" : "link";
            const out: any = {
              text: String(b.text),
              type,
              url: typeof b.url === "string" ? b.url : "",
              row: typeof b.row === "number" ? b.row : i,
            };
            if (type === "invite") {
              out.invite_chat_ids = Array.isArray(b.invite_chat_ids)
                ? b.invite_chat_ids.map((x: any) => Number(x)).filter((x: number) => Number.isFinite(x))
                : [];
            }
            if (type === "bot") {
              out.bot_kind = b.bot_kind === "backup" ? "backup" : "main";
            }
            return out;
          });
      }

      const { error } = await supabase
        .from("telegram_welcome")
        .upsert({ id: 1, ...updateData }, { onConflict: "id" });

      if (error) {
        console.error("save_welcome update error:", error);
        return new Response(
          JSON.stringify({ error: error.message || "Erreur lors de la sauvegarde" }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Re-fetch to confirm and return fresh state to client
      const { data: fresh } = await supabase
        .from("telegram_welcome")
        .select("*")
        .eq("id", 1)
        .maybeSingle();

      return new Response(
        JSON.stringify({ success: true, image_url: finalImageUrl, subscription_image_url: finalSubscriptionImageUrl, welcome: fresh }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (action === "disconnect") {
      // Remove webhook first
      const { data: cfg } = await supabase
        .from("telegram_config")
        .select("bot_token_encrypted")
        .eq("id", 1)
        .maybeSingle();

      if (cfg?.bot_token_encrypted) {
        try {
          const tk = await decrypt(cfg.bot_token_encrypted);
          await fetch(`https://api.telegram.org/bot${tk}/deleteWebhook`);
        } catch { /* ignore */ }
      }

      const { error } = await supabase
        .from("telegram_config")
        .update({
          bot_token_encrypted: null,
          bot_username: null,
          bot_name: null,
          is_connected: false,
          updated_at: new Date().toISOString(),
        })
        .eq("id", 1);

      if (error) throw error;

      return new Response(
        JSON.stringify({ success: true }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (action === "list_telegram_users") {
      const { count: totalCount } = await supabase
        .from("telegram_interactions")
        .select("*", { count: "exact", head: true });

      // Pagination pour contourner la limite par défaut (1000 lignes) de PostgREST
      const PAGE_SIZE = 1000;
      let users: any[] = [];
      let from = 0;
      while (true) {
        const { data: page, error } = await supabase
          .from("telegram_interactions")
          .select("*")
          .order("last_seen_at", { ascending: false })
          .range(from, from + PAGE_SIZE - 1);
        if (error) throw error;
        if (!page || page.length === 0) break;
        users = users.concat(page);
        if (page.length < PAGE_SIZE) break;
        from += PAGE_SIZE;
      }


      // Decrypt PII fields
      const decryptedUsers = await Promise.all(
        (users || []).map(async (u: any) => {
          const out: any = { ...u };
          try { if (u.username) out.username = await decrypt(u.username); } catch {}
          try { if (u.first_name) out.first_name = await decrypt(u.first_name); } catch {}
          try { if (u.last_name) out.last_name = await decrypt(u.last_name); } catch {}
          try { if (u.language_code) out.language_code = await decrypt(u.language_code); } catch {}
          try { if (u.last_ip) out.last_ip = await decrypt(u.last_ip); } catch {}
          try { if (u.last_user_agent) out.last_user_agent = await decrypt(u.last_user_agent); } catch {}
          return out;
        })
      );

      // Attach latest fingerprint per Telegram chat from session history
      const chatIds = decryptedUsers.map((u: any) => Number(u.chat_id)).filter((n: number) => Number.isFinite(n));
      if (chatIds.length) {
        const { data: fpRows } = await supabase
          .from("user_session_history")
          .select("telegram_chat_id, visitor_uid, fp_combined_hash, device_hash, last_seen_at")
          .in("telegram_chat_id", chatIds)
          .not("fp_combined_hash", "is", null)
          .order("last_seen_at", { ascending: false });
        const fpMap = new Map<number, { fp: string | null; uid: string | null; dev: string | null }>();
        for (const r of fpRows || []) {
          const cid = Number((r as any).telegram_chat_id);
          if (!Number.isFinite(cid) || fpMap.has(cid)) continue;
          fpMap.set(cid, { fp: (r as any).fp_combined_hash ?? null, uid: (r as any).visitor_uid ?? null, dev: (r as any).device_hash ?? null });
        }
        for (const u of decryptedUsers) {
          const m = fpMap.get(Number(u.chat_id));
          u.fp_combined_hash = m?.fp ?? null;
          u.visitor_uid = m?.uid ?? null;
          u.device_hash = m?.dev ?? null;
        }

      }

      return new Response(
        JSON.stringify({ success: true, users: decryptedUsers, totalCount: totalCount || 0 }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (action === "list_banned_telegram_users") {
      const { count: totalCount } = await supabase
        .from("telegram_interactions")
        .select("*", { count: "exact", head: true })
        .eq("is_banned", true);

      const PAGE_SIZE = 1000;
      let users: any[] = [];
      let from = 0;
      while (true) {
        const { data: page, error } = await supabase
          .from("telegram_interactions")
          .select("*")
          .eq("is_banned", true)
          .order("banned_at", { ascending: false })
          .range(from, from + PAGE_SIZE - 1);
        if (error) throw error;
        if (!page || page.length === 0) break;
        users = users.concat(page);
        if (page.length < PAGE_SIZE) break;
        from += PAGE_SIZE;
      }

      const decryptedUsers = await Promise.all(
        (users || []).map(async (u: any) => {
          const out: any = { ...u };
          try { if (u.username) out.username = await decrypt(u.username); } catch {}
          try { if (u.first_name) out.first_name = await decrypt(u.first_name); } catch {}
          try { if (u.last_name) out.last_name = await decrypt(u.last_name); } catch {}
          try { if (u.language_code) out.language_code = await decrypt(u.language_code); } catch {}
          try { if (u.last_ip) out.last_ip = await decrypt(u.last_ip); } catch {}
          try { if (u.last_user_agent) out.last_user_agent = await decrypt(u.last_user_agent); } catch {}
          return out;
        })
      );

      return new Response(
        JSON.stringify({ success: true, users: decryptedUsers, totalCount: totalCount || 0 }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (action === "ban_telegram_user") {
      const { chat_id, reason, duration_hours } = body;
      if (!chat_id) {
        return new Response(
          JSON.stringify({ error: "chat_id manquant" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const banUntil = duration_hours ? new Date(Date.now() + duration_hours * 3600000).toISOString() : null;

      const { error } = await supabase
        .from("telegram_interactions")
        .update({
          is_banned: true,
          ban_reason: reason || null,
          ban_until: banUntil,
          banned_at: new Date().toISOString(),
        })
        .eq("chat_id", chat_id);

      if (error) throw error;

      // Purge tous les messages bot↔user encore présents côté Telegram
      let deletedCount = 0;
      try {
        const { data: cfg } = await supabase
          .from("telegram_config")
          .select("bot_token_encrypted, backup_bot_token_encrypted")
          .eq("id", 1)
          .maybeSingle();
        if (cfg?.bot_token_encrypted) {
          const botTokens = [cfg.bot_token_encrypted, cfg.backup_bot_token_encrypted]
            .filter(Boolean)
            .map((enc: string) => decrypt(enc));
          const tokens = await Promise.all(botTokens);
          const { data: rows } = await supabase
            .from("telegram_archived_messages")
            .select("id, telegram_message_id, encrypted_media_path")
            .eq("chat_id", chat_id)
            .order("telegram_message_id", { ascending: true });

          // Determine the message_id range to scan.
          // En chat privé les archives n'existent pas → on lit last_message_id
          // depuis telegram_interactions et on scanne en arrière.
          let min = 0;
          let max = 0;
          const archivedIds: number[] = (rows || []).map((r: any) => Number(r.telegram_message_id));
          if (archivedIds.length > 0) {
            min = archivedIds[0];
            max = archivedIds[archivedIds.length - 1];
          } else {
            const { data: inter } = await supabase
              .from("telegram_interactions")
              .select("last_message_id")
              .eq("chat_id", chat_id)
              .maybeSingle();
            const last = Number(inter?.last_message_id || 0);
            if (last > 0) {
              max = last;
              min = 1;
            }
          }

          if (max > 0) {
            // En chat privé, les message_id sont séquentiels et partagés
            // bot/user → on tente la suppression sur toute la plage [min..max]
            // pour purger aussi les messages envoyés par le bot.
            const MAX_RANGE = 1000;
            const start = Math.max(min, max - MAX_RANGE + 1);
            const range: number[] = [];
            const lookAhead = Math.min(max + 100, max + MAX_RANGE);
            for (let i = start; i <= lookAhead; i++) range.push(i);

            const CONCURRENCY = 8;
            for (let i = 0; i < range.length; i += CONCURRENCY) {
              const batch = range.slice(i, i + CONCURRENCY);
              const results = await Promise.all(batch.flatMap((mid) => tokens.map(async (tk) => {
                try {
                  const res = await fetch(`https://api.telegram.org/bot${tk}/deleteMessage`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ chat_id, message_id: mid }),
                  });
                  const d = await res.json();
                  return d.ok === true;
                } catch { return false; }
              })));
              deletedCount += results.filter(Boolean).length;
            }

            // Nettoyage des médias chiffrés + lignes archive pour ce chat (si présents)
            const mediaPaths = (rows || [])
              .map((r: any) => r.encrypted_media_path)
              .filter((p: string | null): p is string => !!p);
            if (mediaPaths.length > 0) {
              await supabase.storage.from("telegram-archives").remove(mediaPaths);
            }
            await supabase
              .from("telegram_archived_messages")
              .delete()
              .eq("chat_id", chat_id);
          }

          // Envoie un message de notification de bannissement après la purge
          try {
            const primaryToken = tokens[0];
            if (primaryToken) {
              let durationText = "Permanent";
              if (banUntil) {
                const untilDate = new Date(banUntil);
                durationText = `Jusqu'au ${untilDate.toLocaleString("fr-FR", { timeZone: "Europe/Paris" })}`;
              }
              const reasonText = reason && String(reason).trim().length > 0
                ? String(reason)
                : "Non spécifiée";
              const text =
                `🚫 <b>Vous avez été banni</b>\n\n` +
                `<b>Raison :</b> ${reasonText}\n` +
                `<b>Durée :</b> ${durationText}\n\n` +
                `Vous n'avez plus accès au bot ni au site.`;
              await fetch(`https://api.telegram.org/bot${primaryToken}/sendMessage`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ chat_id, text, parse_mode: "HTML" }),
              });
            }
          } catch (e) {
            console.error("ban_telegram_user notify error:", e);
          }
        }
      } catch (e) {
        console.error("ban_telegram_user purge error:", e);
      }

      return new Response(
        JSON.stringify({ success: true, deleted_messages: deletedCount }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (action === "unban_telegram_user") {
      const { chat_id } = body;
      if (!chat_id) {
        return new Response(
          JSON.stringify({ error: "chat_id manquant" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { error } = await supabase
        .from("telegram_interactions")
        .update({ is_banned: false, ban_reason: null, ban_until: null, banned_at: null })
        .eq("chat_id", chat_id);

      if (error) throw error;

      return new Response(
        JSON.stringify({ success: true }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (action === "check_webhook") {
      const { data: cfg } = await supabase
        .from("telegram_config")
        .select("bot_token_encrypted")
        .eq("id", 1)
        .maybeSingle();

      if (!cfg?.bot_token_encrypted) {
        return new Response(
          JSON.stringify({ error: "Aucun bot configuré" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const tk = await decrypt(cfg.bot_token_encrypted);
      
      // Get current webhook info
      const infoRes = await fetch(`https://api.telegram.org/bot${tk}/getWebhookInfo`);
      const infoData = await infoRes.json();

      // Re-set webhook
      const webhookUrl = `${Deno.env.get("SUPABASE_URL")}/functions/v1/telegram-webhook`;
      const mainSecret = await deriveWebhookSecret();
      const setRes = await fetch(`https://api.telegram.org/bot${tk}/setWebhook`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: webhookUrl, secret_token: mainSecret, allowed_updates: ["message", "channel_post", "callback_query", "my_chat_member"] }),
      });
      const setData = await setRes.json();

      return new Response(
        JSON.stringify({ success: true, webhook_info: infoData, set_result: setData, webhook_url: webhookUrl }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (action === "broadcast") {
      const broadcastText = body.message_text || message_text;
      if (!broadcastText?.trim()) {
        return new Response(
          JSON.stringify({ error: "Message manquant" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Determine bot target (main | backup)
      const botTarget = (body.bot_target || "main") === "backup" ? "backup" : "main";

      // Get bot tokens
      const { data: cfg } = await supabase
        .from("telegram_config")
        .select("bot_token_encrypted, backup_bot_token_encrypted, backup_bot_enabled")
        .eq("id", 1)
        .maybeSingle();

      const tokenEncrypted = botTarget === "backup"
        ? cfg?.backup_bot_token_encrypted
        : cfg?.bot_token_encrypted;

      if (!tokenEncrypted) {
        return new Response(
          JSON.stringify({ error: botTarget === "backup" ? "Aucun bot de secours configuré" : "Aucun bot configuré" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const botTk = await decrypt(tokenEncrypted);




      // Upload each media to Storage and classify as photo/video.
      // For videos, also keep the original File so we can send them as multipart upload to
      // Telegram (sendVideo by URL is unreliable: Telegram has strict size/timeout limits
      // when downloading from a public URL, and often the video never reaches users).
      type MediaItem = {
        type: "photo" | "video";
        url: string;
        file_id?: string;
        file?: File;
        bucket?: string;
        path?: string;
      };
      const mediaItems: MediaItem[] = [];

      // ---- 1) Médias issus de la bibliothèque (réutilisation file_id) ----
      // Hash du token bot pour la clé de cache (ne stocke JAMAIS le token brut).
      const botTokenHash = await hashTokenSHA256(botTk);
      const libraryMediaInput: Array<{ bucket: string; path: string; type: string; url: string }> =
        Array.isArray(body.library_media) ? body.library_media : [];
      if (libraryMediaInput.length > 0) {
        const keys = libraryMediaInput.map((m) => ({ bucket: m.bucket, path: m.path }));
        // Récupère tous les file_id déjà connus pour ce bot et ces (bucket,path)
        const { data: cached } = await supabase
          .from("telegram_media_file_ids")
          .select("bucket, path, media_type, file_id")
          .eq("bot_token_hash", botTokenHash)
          .in("bucket", Array.from(new Set(keys.map((k) => k.bucket))))
          .in("path", Array.from(new Set(keys.map((k) => k.path))));
        const cacheMap = new Map<string, string>();
        for (const r of cached || []) cacheMap.set(`${r.bucket}::${r.path}::${r.media_type}`, r.file_id);

        for (const m of libraryMediaInput.slice(0, 9)) {
          const type: "photo" | "video" = m.type === "video" ? "video" : "photo";
          const cachedId = cacheMap.get(`${m.bucket}::${m.path}::${type}`);
          mediaItems.push({
            type,
            url: m.url,
            bucket: m.bucket,
            path: m.path,
            file_id: cachedId,
          });
        }
      }

      // ---- 2) Médias uploadés depuis l'appareil ----
      const incomingMedia: File[] = [];
      if (Array.isArray(body.media_files)) {
        for (const f of body.media_files) {
          if (f instanceof File) incomingMedia.push(f);
        }
      }
      if (incomingMedia.length === 0 && body.image_file instanceof File && mediaItems.length === 0) {
        incomingMedia.push(body.image_file as File);
      }
      const remainingSlots = Math.max(0, 9 - mediaItems.length);
      const mediaFiles = incomingMedia.slice(0, remainingSlots);

      for (const file of mediaFiles) {
        const mt = (file.type || "").toLowerCase();
        if (!/^(image\/(jpeg|png|webp|gif)|video\/(mp4|webm|quicktime))$/.test(mt)) {
          throw new Error("Format de média non supporté");
        }
        if (file.size > 50 * 1024 * 1024) throw new Error("Média trop volumineux (50 Mo max)");
        const ext = (file.name.split(".").pop() || "bin").toLowerCase();
        const fileName = `broadcast_${Date.now()}_${mediaItems.length}.${ext}`;
        const { error: upErr } = await supabase.storage
          .from("telegram-images")
          .upload(fileName, file, { contentType: file.type, upsert: true });
        if (upErr) throw upErr;
        const { data: pubUrl } = supabase.storage.from("telegram-images").getPublicUrl(fileName);
        const isVideo = (file.type || "").startsWith("video/") || ["mp4", "mov", "webm", "mkv", "avi"].includes(ext);
        mediaItems.push({
          type: isVideo ? "video" : "photo",
          url: pubUrl.publicUrl,
          file: isVideo ? file : undefined,
          bucket: "telegram-images",
          path: fileName,
        });
      }

      // Build inline keyboard — boutons groupés par `row` (compat: si pas de row -> 1 par ligne)
      const broadcastButtons = body.buttons ? (typeof body.buttons === "string" ? JSON.parse(body.buttons) : body.buttons) : [];
      let replyMarkup: any = undefined;
      if (broadcastButtons.length > 0) {
        const valid = broadcastButtons
          .filter((b: any) => b.text?.trim() && b.url?.trim())
          .map((b: any, idx: number) => ({
            ...b,
            _row: typeof b.row === "number" ? b.row : idx,
            _idx: idx,
          }));

        // Regrouper par row puis trier les rows
        const rowsMap = new Map<number, any[]>();
        for (const b of valid) {
          if (!rowsMap.has(b._row)) rowsMap.set(b._row, []);
          rowsMap.get(b._row)!.push(b);
        }
        const sortedRowKeys = Array.from(rowsMap.keys()).sort((a, b) => a - b);
        const keyboard = sortedRowKeys.map((rk) =>
          rowsMap
            .get(rk)!
            .sort((a, b) => a._idx - b._idx)
            .map((b: any) =>
              b.type === "web_app"
                ? { text: b.text, web_app: { url: b.url } }
                : { text: b.text, url: b.url }
            )
        );
        if (keyboard.length > 0) {
          replyMarkup = { inline_keyboard: keyboard };
        }
      }

      // Récupère TOUS les utilisateurs (pagination, pas de limite à 1000)
      const PAGE = 1000;
      const allUsers: { chat_id: number }[] = [];
      for (let from = 0; ; from += PAGE) {
        const { data: page, error: pageErr } = await supabase
          .from("telegram_interactions")
          .select("chat_id")
          .eq("is_banned", false)
          .eq(botTarget === "backup" ? "used_backup_bot" : "used_main_bot", true)
          .order("chat_id", { ascending: true })
          .range(from, from + PAGE - 1);
        if (pageErr) throw pageErr;
        if (!page || page.length === 0) break;
        allUsers.push(...(page as any[]));
        if (page.length < PAGE) break;
      }

      // Dédoublonne par chat_id
      const seen = new Set<number>();
      const users = allUsers.filter((u) => {
        if (seen.has(u.chat_id)) return false;
        seen.add(u.chat_id);
        return true;
      });

      const newlyCaptured = new Set<number>();
      const captureFileIds = (results: any[]) => {
        for (let i = 0; i < results.length && i < mediaItems.length; i++) {
          const m = results[i];
          if (mediaItems[i].file_id) continue;
          if (m?.photo && Array.isArray(m.photo) && m.photo.length > 0) {
            mediaItems[i].file_id = m.photo[m.photo.length - 1].file_id;
            newlyCaptured.add(i);
          } else if (m?.video?.file_id) {
            mediaItems[i].file_id = m.video.file_id;
            newlyCaptured.add(i);
          }
        }
      };

      // Persiste les file_id capturés pour réutilisation lors d'envois ultérieurs.
      // N'enregistre QUE les médias provenant de la bibliothèque (bucket+path stables),
      // pas les uploads jetables "broadcast_<timestamp>" qui ne seront jamais réutilisés.
      const persistCapturedFileIds = async () => {
        if (newlyCaptured.size === 0) return;
        const rows: any[] = [];
        for (const idx of newlyCaptured) {
          const m = mediaItems[idx];
          if (!m.file_id || !m.bucket || !m.path) continue;
          if (m.path.startsWith("broadcast_")) continue;
          rows.push({
            bot_token_hash: botTokenHash,
            bucket: m.bucket,
            path: m.path,
            media_type: m.type,
            file_id: m.file_id,
          });
        }
        if (rows.length === 0) return;
        const { error } = await supabase
          .from("telegram_media_file_ids")
          .upsert(rows, { onConflict: "bot_token_hash,bucket,path,media_type" });
        if (error) console.warn("[file_id cache] upsert failed:", error.message);
        newlyCaptured.clear();
      };

      const refOf = (m: MediaItem) => m.file_id || m.url;

      const sendSingleMedia = async (
        chatId: number,
        m: MediaItem,
        caption: string | null,
        markup: any,
      ) => {
        const endpoint = m.type === "video" ? "sendVideo" : "sendPhoto";
        if (m.type === "video" && !m.file_id && m.file instanceof File) {
          const fd = new FormData();
          fd.append("chat_id", String(chatId));
          if (caption) { fd.append("caption", caption); fd.append("parse_mode", "HTML"); }
          if (markup) fd.append("reply_markup", JSON.stringify(markup));
          fd.append("supports_streaming", "true");
          fd.append("video", m.file, m.file.name);
          const r = await fetch(`https://api.telegram.org/bot${botTk}/${endpoint}`, { method: "POST", body: fd });
          return await r.json();
        }
        const payload: any = {
          chat_id: chatId,
          ...(caption ? { caption, parse_mode: "HTML" } : {}),
          ...(markup ? { reply_markup: markup } : {}),
        };
        payload[m.type] = refOf(m);
        const r = await fetch(`https://api.telegram.org/bot${botTk}/${endpoint}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        return await r.json();
      };

      // Envoi à UN utilisateur (texte / mono média / multi médias)
      const sendOne = async (chatId: number): Promise<boolean> => {
        try {
          if (mediaItems.length === 0) {
            const tgRes = await fetch(`https://api.telegram.org/bot${botTk}/sendMessage`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                chat_id: chatId,
                text: broadcastText.trim(),
                parse_mode: "HTML",
                ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
              }),
            });
            const tgResult = await tgRes.json();
            return !!tgResult.ok;
          }
          if (mediaItems.length === 1) {
            const tgResult = await sendSingleMedia(chatId, mediaItems[0], broadcastText.trim(), replyMarkup);
            if (tgResult.ok && tgResult.result) captureFileIds([tgResult.result]);
            return !!tgResult.ok;
          }
          const includeCaptionInAlbum = !replyMarkup;
          const mediaPayload = mediaItems.map((m, idx) => {
            const item: any = { type: m.type, media: refOf(m) };
            if (includeCaptionInAlbum && idx === 0) {
              item.caption = broadcastText.trim();
              item.parse_mode = "HTML";
            }
            return item;
          });
          const tgRes = await fetch(`https://api.telegram.org/bot${botTk}/sendMediaGroup`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ chat_id: chatId, media: mediaPayload }),
          });
          const tgResult = await tgRes.json();
          if (tgResult.ok && Array.isArray(tgResult.result)) captureFileIds(tgResult.result);
          if (tgResult.ok && replyMarkup) {
            await fetch(`https://api.telegram.org/bot${botTk}/sendMessage`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                chat_id: chatId,
                text: broadcastText.trim(),
                parse_mode: "HTML",
                reply_markup: replyMarkup,
              }),
            });
          }
          return !!tgResult.ok;
        } catch (e) {
          console.error(`Broadcast error for ${chatId}:`, e);
          return false;
        }
      };

      // Crée le job en DB (avec historique : message, boutons, nb médias)
      // Si la table n'existe pas encore sur ce remix (migration non appliquée),
      // on continue sans persistance plutôt que de planter tout le broadcast.
      const { data: jobRow, error: jobErr } = await supabase
        .from("telegram_broadcast_jobs")
        .insert({
          bot_target: botTarget,
          total: users.length,
          status: "running",
          message_text: broadcastText.trim(),
          buttons: broadcastButtons || [],
          media_count: mediaItems.length,
        })
        .select("id")
        .single();
      const schemaMissing = !!jobErr && ((jobErr as any).code === "42P01" || /telegram_broadcast_jobs/.test(String(jobErr.message || "")));
      if (jobErr && !schemaMissing) throw jobErr;
      const jobId: string | null = schemaMissing ? null : (jobRow?.id as string);

      // Traitement en tâche de fond : continue même si le client ferme l'onglet.
      // Limite Telegram globale : ~30 msg/s. On vise 25/s avec concurrence 25/seconde.
      const processBroadcast = async () => {
        const RATE_PER_SEC = 25;
        let sent = 0;
        let failed = 0;
        let cursor = 0;
        let lastDbFlush = Date.now();

        while (cursor < users.length) {
          const tickStart = Date.now();
          const batch = users.slice(cursor, cursor + RATE_PER_SEC);
          cursor += batch.length;

          const results = await Promise.all(batch.map((u) => sendOne(u.chat_id)));
          for (const ok of results) ok ? sent++ : failed++;

          // Dès qu'on a capturé un file_id (généralement après le tout 1er envoi),
          // on le persiste pour les broadcasts suivants → plus aucun re-upload.
          await persistCapturedFileIds();

          // Flush progress en DB au max toutes les 2s
          if (jobId && (Date.now() - lastDbFlush > 2000 || cursor >= users.length)) {
            await supabase
              .from("telegram_broadcast_jobs")
              .update({ sent, failed, updated_at: new Date().toISOString() })
              .eq("id", jobId);
            lastDbFlush = Date.now();
          }

          // Respect du rate global : si le tick a duré < 1s, on attend le reste
          const elapsed = Date.now() - tickStart;
          if (cursor < users.length && elapsed < 1000) {
            await new Promise((r) => setTimeout(r, 1000 - elapsed));
          }
        }

        if (jobId) {
          await supabase
            .from("telegram_broadcast_jobs")
            .update({
              sent,
              failed,
              status: "completed",
              finished_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            })
            .eq("id", jobId);
        }
      };

      // Détache l'exécution : la réponse HTTP part immédiatement
      // mais l'edge runtime continue le traitement en arrière-plan.
      try {
        // @ts-ignore - EdgeRuntime est disponible dans Supabase Edge Functions
        EdgeRuntime.waitUntil(
          processBroadcast().catch(async (err) => {
            console.error("Broadcast background error:", err);
            if (jobId) {
              await supabase
                .from("telegram_broadcast_jobs")
                .update({
                  status: "failed",
                  error: String(err?.message || err),
                  finished_at: new Date().toISOString(),
                  updated_at: new Date().toISOString(),
                })
                .eq("id", jobId);
            }
          }),
        );
      } catch {
        // Fallback : si EdgeRuntime indisponible, traite quand même (bloquant)
        await processBroadcast();
      }

      return new Response(
        JSON.stringify({
          success: true,
          job_id: jobId,
          total: users.length,
          queued: true,
          schema_missing: schemaMissing || undefined,
          warning: schemaMissing
            ? "Table telegram_broadcast_jobs absente sur ce projet. L'envoi fonctionne mais sans historique ni suivi de progression. Appliquez les migrations SQL pour activer l'historique."
            : undefined,
        }),
        { status: 202, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // Helper : reconnaît une erreur Postgres "relation does not exist".
    const isMissingTable = (e: any) =>
      !!e && (e.code === "42P01" || /telegram_broadcast_jobs/.test(String(e.message || "")));

    if (action === "broadcast_status") {
      const jobId = body.job_id;
      if (!jobId) {
        return new Response(JSON.stringify({ error: "job_id manquant" }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const { data: job, error: jErr } = await supabase
        .from("telegram_broadcast_jobs")
        .select("*")
        .eq("id", jobId)
        .maybeSingle();
      if (jErr) {
        if (isMissingTable(jErr)) {
          return new Response(JSON.stringify({ success: true, job: null, schema_missing: true }), {
            status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
        throw jErr;
      }
      if (!job) {
        return new Response(JSON.stringify({ error: "Job introuvable" }), {
          status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ success: true, job }), {
        status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (action === "list_broadcast_jobs") {
      const limit = Math.min(Number(body.limit) || 50, 200);
      const { data: jobs, error: lbErr } = await supabase
        .from("telegram_broadcast_jobs")
        .select("id, bot_target, total, sent, failed, status, error, message_text, buttons, media_count, created_at, finished_at, updated_at")
        .order("created_at", { ascending: false })
        .limit(limit);
      if (lbErr) {
        if (isMissingTable(lbErr)) {
          return new Response(JSON.stringify({
            success: true,
            jobs: [],
            schema_missing: true,
            warning: "Table telegram_broadcast_jobs absente. Appliquez les migrations SQL du remix pour activer l'historique.",
          }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
        }
        throw lbErr;
      }
      return new Response(JSON.stringify({ success: true, jobs: jobs || [] }), {
        status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (action === "delete_broadcast_job") {
      const jobId = body.job_id;
      if (!jobId) {
        return new Response(JSON.stringify({ error: "job_id manquant" }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const { error: delErr } = await supabase
        .from("telegram_broadcast_jobs")
        .delete()
        .eq("id", jobId);
      if (delErr && !isMissingTable(delErr)) throw delErr;
      return new Response(JSON.stringify({ success: true, schema_missing: delErr ? true : undefined }), {
        status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }


    if (action === "list_groups") {
      const { data: groups, error: grpErr } = await supabase
        .from("telegram_groups")
        .select("*")
        .order("last_seen_at", { ascending: false });

      if (grpErr) throw grpErr;

      // Optionally refresh member count from Telegram API
      const { data: cfg } = await supabase
        .from("telegram_config")
        .select("bot_token_encrypted")
        .eq("id", 1)
        .maybeSingle();

      let enrichedGroups = groups || [];

      if (cfg?.bot_token_encrypted) {
        try {
          const tk = await decrypt(cfg.bot_token_encrypted);
          enrichedGroups = await Promise.all(
            (groups || []).map(async (g: any) => {
              if (g.bot_status === "left" || g.bot_status === "kicked") return g;
              try {
                const res = await fetch(`https://api.telegram.org/bot${tk}/getChat`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ chat_id: g.chat_id }),
                });
                const chatData = await res.json();
                if (chatData.ok) {
                  const memberRes = await fetch(`https://api.telegram.org/bot${tk}/getChatMemberCount`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ chat_id: g.chat_id }),
                  });
                  const memberData = await memberRes.json();
                  return {
                    ...g,
                    title: chatData.result.title || g.title,
                    username: chatData.result.username || g.username,
                    member_count: memberData.ok ? memberData.result : g.member_count,
                  };
                }
                return g;
              } catch {
                return g;
              }
            })
          );
        } catch { /* ignore */ }
      }

      return new Response(
        JSON.stringify({ success: true, groups: enrichedGroups }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (action === "get_group_detail") {
      const { chat_id } = body;
      if (!chat_id) {
        return new Response(
          JSON.stringify({ error: "chat_id manquant" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { data: cfg } = await supabase
        .from("telegram_config")
        .select("bot_token_encrypted")
        .eq("id", 1)
        .maybeSingle();

      if (!cfg?.bot_token_encrypted) {
        return new Response(
          JSON.stringify({ error: "Aucun bot configuré" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const tk = await decrypt(cfg.bot_token_encrypted);
      let admins: any[] = [];

      try {
        const res = await fetch(`https://api.telegram.org/bot${tk}/getChatAdministrators`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chat_id }),
        });
        const data = await res.json();
        if (data.ok) {
          admins = (data.result || []).map((m: any) => ({
            user_id: m.user.id,
            first_name: m.user.first_name || "",
            last_name: m.user.last_name || undefined,
            username: m.user.username || undefined,
            status: m.status,
            is_bot: m.user.is_bot || false,
          }));
          // Sort: creator first, then admins
          admins.sort((a: any, b: any) => {
            if (a.status === "creator") return -1;
            if (b.status === "creator") return 1;
            return 0;
          });
        }
      } catch (e) {
        console.error("getChatAdministrators error:", e);
      }

      return new Response(
        JSON.stringify({ success: true, admins }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (action === "refresh_groups") {
      // Re-set webhook with my_chat_member to ensure detection is active
      const { data: cfg } = await supabase
        .from("telegram_config")
        .select("bot_token_encrypted")
        .eq("id", 1)
        .maybeSingle();

      if (!cfg?.bot_token_encrypted) {
        return new Response(
          JSON.stringify({ error: "Aucun bot configuré" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const tk = await decrypt(cfg.bot_token_encrypted);
      const webhookUrl = `${Deno.env.get("SUPABASE_URL")}/functions/v1/telegram-webhook`;
      const mainSecret = await deriveWebhookSecret();
      await fetch(`https://api.telegram.org/bot${tk}/setWebhook`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: webhookUrl, secret_token: mainSecret, allowed_updates: ["message", "channel_post", "callback_query", "my_chat_member"] }),
      });

      return new Response(
        JSON.stringify({ success: true }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (action === "check_chats_health") {
      // Calls getChat / getChatMember on every known chat to detect bans, kicks, deletions, restrictions.
      const { data: cfg } = await supabase
        .from("telegram_config")
        .select("bot_token_encrypted")
        .eq("id", 1)
        .maybeSingle();
      if (!cfg?.bot_token_encrypted) {
        return new Response(JSON.stringify({ error: "Aucun bot configuré" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
      const tk = await decrypt(cfg.bot_token_encrypted);
      const tgBase = `https://api.telegram.org/bot${tk}`;

      // Fetch bot id once
      let botId: number | null = null;
      try {
        const me = await fetch(`${tgBase}/getMe`).then((r) => r.json());
        botId = me?.result?.id ?? null;
      } catch { /* ignore */ }

      const { data: allGroups } = await supabase
        .from("telegram_groups")
        .select("id, chat_id, bot_status");

      const results: Array<{ chat_id: number; status: string; previous: string; reason?: string }> = [];
      let banned = 0, ok = 0, gone = 0;

      for (const g of (allGroups || [])) {
        let newStatus = g.bot_status;
        let reason: string | undefined;
        try {
          const res = await fetch(`${tgBase}/getChat`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ chat_id: g.chat_id }),
          });
          const j = await res.json();

          if (j.ok) {
            // Chat reachable; verify bot membership for true status
            if (botId) {
              try {
                const mr = await fetch(`${tgBase}/getChatMember`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ chat_id: g.chat_id, user_id: botId }),
                });
                const mj = await mr.json();
                const ms = mj?.result?.status;
                if (ms === "kicked") { newStatus = "kicked"; gone++; }
                else if (ms === "left") { newStatus = "left"; gone++; }
                else if (ms === "restricted") { newStatus = "restricted"; banned++; reason = "Bot restreint"; }
                else if (ms) { newStatus = ms; ok++; }
                else { ok++; }
              } catch { ok++; }
            } else { ok++; }
          } else {
            const desc = String(j.description || "").toLowerCase();
            const code = j.error_code;
            if (code === 403 && (desc.includes("kicked") || desc.includes("blocked"))) {
              newStatus = "kicked"; gone++; reason = j.description;
            } else if (code === 400 && (desc.includes("chat not found") || desc.includes("peer_id_invalid"))) {
              newStatus = "not_found"; gone++; reason = "Chat introuvable / supprimé";
            } else if (desc.includes("restricted") || desc.includes("banned") || desc.includes("channel_private")) {
              newStatus = "banned"; banned++; reason = j.description;
            } else if (code === 403) {
              newStatus = "banned"; banned++; reason = j.description || "Accès refusé";
            } else {
              reason = j.description;
            }
          }

          if (newStatus !== g.bot_status) {
            const update: any = { bot_status: newStatus, last_seen_at: new Date().toISOString() };
            if (["left", "kicked", "not_found", "banned"].includes(newStatus)) {
              update.left_at = new Date().toISOString();
            } else {
              update.left_at = null;
            }
            await supabase.from("telegram_groups").update(update).eq("id", g.id);
          }

          results.push({ chat_id: g.chat_id, status: newStatus, previous: g.bot_status, reason });
        } catch (e) {
          results.push({ chat_id: g.chat_id, status: g.bot_status, previous: g.bot_status, reason: String(e) });
        }
        await new Promise((r) => setTimeout(r, 60));
      }

      return new Response(
        JSON.stringify({ success: true, total: (allGroups || []).length, banned, gone, ok, results }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (action === "publish_product") {
      const { product_id, product_name, product_description, product_price, product_image_url, product_variants, target_type, target_chat_id } = body;

      if (!product_id || !product_name) {
        return new Response(
          JSON.stringify({ error: "Données produit manquantes" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { data: cfg } = await supabase
        .from("telegram_config")
        .select("bot_token_encrypted, bot_username")
        .eq("id", 1)
        .maybeSingle();

      if (!cfg?.bot_token_encrypted) {
        return new Response(
          JSON.stringify({ error: "Aucun bot configuré" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const botTk = await decrypt(cfg.bot_token_encrypted);

      // Build message text
      let text = `🛒 <b>${product_name}</b>\n`;
      if (product_description) {
        const cleanDesc = (product_description as string).replace(/\[.*?\]/g, "").slice(0, 300);
        if (cleanDesc.trim()) text += `\n${cleanDesc}\n`;
      }
      text += "\n";
      const variants = product_variants || [];
      if (variants.length > 0) {
        text += "💰 <b>Prix :</b>\n";
        for (const v of variants) {
          text += `  • ${v.label} — <b>${Number(v.price).toFixed(2)} €</b>\n`;
        }
      } else {
        text += `💰 <b>${Number(product_price).toFixed(2)} €</b>\n`;
      }

      const productUrl = `${SITE_BASE_URL}/product/${product_id}`;
      const isChannel = target_type === "group";
      const buttonRow = isChannel
        ? [{ text: "🔗 Voir le produit", url: productUrl }]
        : [{ text: "🛍 Voir le produit", web_app: { url: productUrl } }];
      const replyMarkup = { inline_keyboard: [buttonRow] };

      if (target_type === "group" && target_chat_id) {
        let tgRes: Response;
        if (product_image_url) {
          tgRes = await fetch(`https://api.telegram.org/bot${botTk}/sendPhoto`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              chat_id: target_chat_id,
              photo: product_image_url,
              caption: text.trim(),
              parse_mode: "HTML",
              reply_markup: replyMarkup,
            }),
          });
        } else {
          tgRes = await fetch(`https://api.telegram.org/bot${botTk}/sendMessage`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              chat_id: target_chat_id,
              text: text.trim(),
              parse_mode: "HTML",
              reply_markup: replyMarkup,
            }),
          });
        }
        const tgResult = await tgRes.json();
        if (!tgResult.ok) {
          return new Response(
            JSON.stringify({ error: `Erreur Telegram: ${tgResult.description || "inconnue"}` }),
            { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }
        return new Response(
          JSON.stringify({ success: true, sent: 1, total: 1 }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      } else {
        const { data: users, error: usersErr } = await supabase
          .from("telegram_interactions")
          .select("chat_id")
          .eq("is_banned", false);
        if (usersErr) throw usersErr;

        let sent = 0;
        let failed = 0;
        let photoFileId: string | null = product_image_url || null;

        for (const u of (users || [])) {
          try {
            let tgRes: Response;
            if (photoFileId) {
              tgRes = await fetch(`https://api.telegram.org/bot${botTk}/sendPhoto`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  chat_id: u.chat_id,
                  photo: photoFileId,
                  caption: text.trim(),
                  parse_mode: "HTML",
                  reply_markup: replyMarkup,
                }),
              });
            } else {
              tgRes = await fetch(`https://api.telegram.org/bot${botTk}/sendMessage`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  chat_id: u.chat_id,
                  text: text.trim(),
                  parse_mode: "HTML",
                  reply_markup: replyMarkup,
                }),
              });
            }
            const tgResult = await tgRes.json();
            if (tgResult.ok) {
              sent++;
              if (photoFileId && tgResult.result?.photo && sent === 1) {
                const photos = tgResult.result.photo;
                photoFileId = photos[photos.length - 1].file_id;
              }
            } else { failed++; }
          } catch { failed++; }
        }

        return new Response(
          JSON.stringify({ success: true, sent, failed, total: (users || []).length }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
    }

    // === Admin notifications: list ===
    if (action === "list_admin_notifications") {
      const { data, error } = await supabase
        .from("telegram_admin_notifications")
        .select("id, event_key, label, description, message_template, default_template, buttons, default_buttons, is_enabled, updated_at")
        .order("label", { ascending: true });
      if (error) throw error;
      return new Response(
        JSON.stringify({ success: true, notifications: data || [] }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // === Admin notifications: update (template + enabled) ===
    if (action === "update_admin_notification") {
      const { id, message_template, is_enabled, buttons } = body;
      if (!id) {
        return new Response(
          JSON.stringify({ error: "ID manquant" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      const updateData: any = { updated_at: new Date().toISOString() };
      if (typeof message_template === "string") updateData.message_template = message_template;
      if (typeof is_enabled === "boolean") updateData.is_enabled = is_enabled;
      if (Array.isArray(buttons)) {
        updateData.buttons = buttons
          .filter((b: any) => b && typeof b.text === "string" && typeof b.url === "string")
          .slice(0, 8)
          .map((b: any, i: number) => ({
            text: String(b.text).slice(0, 64),
            url: String(b.url).slice(0, 500),
            type: b.type === "link" ? "link" : "miniapp",
            row: Number.isFinite(Number(b.row)) ? Number(b.row) : i,
          }));
      }

      const { error } = await supabase
        .from("telegram_admin_notifications")
        .update(updateData)
        .eq("id", id);
      if (error) throw error;
      return new Response(
        JSON.stringify({ success: true }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // === Admin notifications: check link status (admin a-t-il son telegram_id lié ?) ===
    if (action === "get_admin_link_status") {
      const { data: adminRow } = await supabase
        .from("app_users")
        .select("telegram_id, username")
        .eq("grade", "Admin")
        .not("telegram_id", "is", null)
        .order("created_at", { ascending: true })
        .limit(1)
        .maybeSingle();
      const { data: cfg } = await supabase
        .from("telegram_config")
        .select("bot_username, is_connected")
        .eq("id", 1)
        .maybeSingle();
      return new Response(
        JSON.stringify({
          success: true,
          linked: !!adminRow?.telegram_id,
          admin_username: adminRow?.username || null,
          bot_username: cfg?.bot_username || null,
          bot_connected: !!cfg?.is_connected,
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // === Admin notifications: send a test message ===
    if (action === "test_admin_notification") {
      const { id } = body;
      if (!id) {
        return new Response(
          JSON.stringify({ error: "ID manquant" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      const { data: notif } = await supabase
        .from("telegram_admin_notifications")
        .select("message_template, label")
        .eq("id", id)
        .maybeSingle();
      if (!notif) {
        return new Response(
          JSON.stringify({ error: "Notification introuvable" }),
          { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      const { data: adminRow } = await supabase
        .from("app_users")
        .select("telegram_id")
        .eq("grade", "Admin")
        .not("telegram_id", "is", null)
        .order("created_at", { ascending: true })
        .limit(1)
        .maybeSingle();
      if (!adminRow?.telegram_id) {
        return new Response(
          JSON.stringify({ error: "Aucun admin lié à Telegram. Démarrez le bot avec votre compte admin via /start." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      const { data: cfg } = await supabase
        .from("telegram_config")
        .select("bot_token_encrypted")
        .eq("id", 1)
        .maybeSingle();
      if (!cfg?.bot_token_encrypted) {
        return new Response(
          JSON.stringify({ error: "Bot non configuré" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      const botTk = await decrypt(cfg.bot_token_encrypted);
      const previewVars: Record<string, string> = {
        username: "demo_user",
        ticket_id: "demo-ticket-id",
        order_id: "demo-order-id",
        message_preview: "Ceci est un message de test depuis le panel admin.",
      };
      let text = notif.message_template;
      for (const [k, v] of Object.entries(previewVars)) {
        text = text.replace(new RegExp(`\\{${k}\\}`, "g"), v);
      }
      const r = await fetch(`https://api.telegram.org/bot${botTk}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: adminRow.telegram_id,
          text: `🧪 [TEST] ${notif.label}\n\n${text}`,
          parse_mode: "HTML",
          disable_web_page_preview: true,
        }),
      });
      const r2 = await r.json();
      if (!r2.ok) {
        return new Response(
          JSON.stringify({ error: `Telegram: ${r2.description || "échec"}` }),
          { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      return new Response(
        JSON.stringify({ success: true }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // === User notifications: list ===
    if (action === "list_user_notifications") {
      const { data, error } = await supabase
        .from("telegram_user_notifications")
        .select("id, event_key, label, description, message_template, default_template, buttons, default_buttons, is_enabled, updated_at")
        .order("label", { ascending: true });
      if (error) throw error;
      return new Response(
        JSON.stringify({ success: true, notifications: data || [] }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // === User notifications: update (template + enabled) ===
    if (action === "update_user_notification") {
      const { id, message_template, is_enabled, buttons } = body;
      if (!id) {
        return new Response(
          JSON.stringify({ error: "ID manquant" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      const updateData: any = { updated_at: new Date().toISOString() };
      if (typeof message_template === "string") updateData.message_template = message_template;
      if (typeof is_enabled === "boolean") updateData.is_enabled = is_enabled;
      if (Array.isArray(buttons)) {
        updateData.buttons = buttons
          .filter((b: any) => b && typeof b.text === "string" && typeof b.url === "string")
          .slice(0, 8)
          .map((b: any, i: number) => ({
            text: String(b.text).slice(0, 64),
            url: String(b.url).slice(0, 500),
            type: b.type === "link" ? "link" : "miniapp",
            row: Number.isFinite(Number(b.row)) ? Number(b.row) : i,
          }));
      }

      const { error } = await supabase
        .from("telegram_user_notifications")
        .update(updateData)
        .eq("id", id);
      if (error) throw error;
      return new Response(
        JSON.stringify({ success: true }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // === User notifications: send a test message to the admin (for preview) ===
    if (action === "test_user_notification") {
      const { id } = body;
      if (!id) {
        return new Response(
          JSON.stringify({ error: "ID manquant" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      const { data: notif } = await supabase
        .from("telegram_user_notifications")
        .select("message_template, label")
        .eq("id", id)
        .maybeSingle();
      if (!notif) {
        return new Response(
          JSON.stringify({ error: "Notification introuvable" }),
          { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      // Send test to admin's Telegram
      const { data: adminRow } = await supabase
        .from("app_users")
        .select("telegram_id")
        .eq("grade", "Admin")
        .not("telegram_id", "is", null)
        .order("created_at", { ascending: true })
        .limit(1)
        .maybeSingle();
      if (!adminRow?.telegram_id) {
        return new Response(
          JSON.stringify({ error: "Aucun admin lié à Telegram." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      const { data: cfg } = await supabase
        .from("telegram_config")
        .select("bot_token_encrypted")
        .eq("id", 1)
        .maybeSingle();
      if (!cfg?.bot_token_encrypted) {
        return new Response(
          JSON.stringify({ error: "Bot non configuré" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      const botTk = await decrypt(cfg.bot_token_encrypted);
      const previewVars: Record<string, string> = {
        order_id_short: "a1b2c3d4",
        new_status: "Livrée",
        ticket_id: "demo-ticket",
        amount: "25.00",
        new_balance: "75.50",
      };
      let text = notif.message_template;
      for (const [k, v] of Object.entries(previewVars)) {
        text = text.replace(new RegExp(`\\{${k}\\}`, "g"), v);
      }
      const r = await fetch(`https://api.telegram.org/bot${botTk}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: adminRow.telegram_id,
          text: `🧪 [TEST USER NOTIF] ${notif.label}\n\n${text}`,
          parse_mode: "HTML",
          disable_web_page_preview: true,
        }),
      });
      const r2 = await r.json();
      if (!r2.ok) {
        return new Response(
          JSON.stringify({ error: `Telegram: ${r2.description || "échec"}` }),
          { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      return new Response(
        JSON.stringify({ success: true }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // === Get currently linked admin telegram_id ===
    if (action === "get_admin_telegram_id") {
      const { data: adminRow } = await supabase
        .from("app_users")
        .select("telegram_id, username")
        .eq("grade", "Admin")
        .order("created_at", { ascending: true })
        .limit(1)
        .maybeSingle();
      return new Response(
        JSON.stringify({
          success: true,
          telegram_id: adminRow?.telegram_id ?? null,
          admin_username: adminRow?.username ?? null,
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // === Set admin telegram_id manually (lié au compte Admin principal) ===
    if (action === "set_admin_telegram_id") {
      const raw = body.telegram_id;
      let tgId: number | null = null;
      if (raw === null || raw === "" || raw === undefined) {
        tgId = null;
      } else {
        const n = typeof raw === "number" ? raw : parseInt(String(raw).trim(), 10);
        if (!Number.isFinite(n) || n <= 0 || n > 9_999_999_999_999) {
          return new Response(
            JSON.stringify({ error: "Telegram ID invalide" }),
            { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }
        tgId = n;
      }

      // Trouver le compte Admin principal (le plus ancien)
      const { data: adminRow } = await supabase
        .from("app_users")
        .select("id")
        .eq("grade", "Admin")
        .order("created_at", { ascending: true })
        .limit(1)
        .maybeSingle();

      if (!adminRow?.id) {
        return new Response(
          JSON.stringify({ error: "Aucun compte Admin trouvé" }),
          { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { error } = await supabase
        .from("app_users")
        .update({ telegram_id: tgId, updated_at: new Date().toISOString() })
        .eq("id", adminRow.id);

      if (error) {
        return new Response(
          JSON.stringify({ error: "Erreur sauvegarde" }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      return new Response(
        JSON.stringify({ success: true, telegram_id: tgId }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // ====== ARCHIVE ACTIONS ======

    if (action === "get_archive_status") {
      const { chat_id } = body;
      if (!chat_id) {
        return new Response(JSON.stringify({ error: "chat_id manquant" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
      const { data: arch } = await supabase
        .from("telegram_chat_archives")
        .select("is_enabled, enabled_at")
        .eq("chat_id", chat_id)
        .maybeSingle();
      const { count } = await supabase
        .from("telegram_archived_messages")
        .select("*", { count: "exact", head: true })
        .eq("chat_id", chat_id);
      return new Response(JSON.stringify({
        success: true,
        is_enabled: arch?.is_enabled || false,
        enabled_at: arch?.enabled_at || null,
        message_count: count || 0,
      }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "toggle_archive") {
      const { chat_id, enable } = body;
      if (!chat_id) {
        return new Response(JSON.stringify({ error: "chat_id manquant" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
      await supabase.from("telegram_chat_archives").upsert({
        chat_id,
        is_enabled: !!enable,
        enabled_at: new Date().toISOString(),
      }, { onConflict: "chat_id" });
      return new Response(JSON.stringify({ success: true, is_enabled: !!enable }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "list_archived_messages") {
      const { chat_id, limit = 50 } = body;
      if (!chat_id) {
        return new Response(JSON.stringify({ error: "chat_id manquant" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
      const { data: rows } = await supabase
        .from("telegram_archived_messages")
        .select("id, telegram_message_id, message_type, encrypted_payload, encrypted_media_path, original_date")
        .eq("chat_id", chat_id)
        .order("original_date", { ascending: false })
        .limit(Math.min(Number(limit) || 50, 200));

      const messages = await Promise.all((rows || []).map(async (r: any) => {
        let payload: any = {};
        try { payload = JSON.parse(await decrypt(r.encrypted_payload)); } catch { /* */ }
        return {
          id: r.id,
          telegram_message_id: r.telegram_message_id,
          message_type: r.message_type,
          original_date: r.original_date,
          has_media: !!r.encrypted_media_path,
          text: payload.text || payload.caption || null,
          sender_name: payload.sender_name || null,
          file_name: payload.file_name || null,
        };
      }));

      return new Response(JSON.stringify({ success: true, messages }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "delete_archive") {
      const { chat_id } = body;
      if (!chat_id) {
        return new Response(JSON.stringify({ error: "chat_id manquant" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
      // List + remove media files in storage
      const { data: rows } = await supabase
        .from("telegram_archived_messages")
        .select("encrypted_media_path")
        .eq("chat_id", chat_id);
      const paths = (rows || []).map((r: any) => r.encrypted_media_path).filter(Boolean);
      if (paths.length) {
        await supabase.storage.from("telegram-archives").remove(paths);
      }
      await supabase.from("telegram_archived_messages").delete().eq("chat_id", chat_id);
      return new Response(JSON.stringify({ success: true, removed: paths.length }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "replay_archive") {
      const { source_chat_id, target_chat_id } = body;
      if (!source_chat_id || !target_chat_id) {
        return new Response(JSON.stringify({ error: "Chats manquants" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
      const { data: cfg } = await supabase
        .from("telegram_config")
        .select("bot_token_encrypted")
        .eq("id", 1)
        .maybeSingle();
      if (!cfg?.bot_token_encrypted) {
        return new Response(JSON.stringify({ error: "Aucun bot configuré" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
      const tk = await decrypt(cfg.bot_token_encrypted);
      const tgBase = `https://api.telegram.org/bot${tk}`;

      const { data: rows } = await supabase
        .from("telegram_archived_messages")
        .select("*")
        .eq("chat_id", source_chat_id)
        .order("original_date", { ascending: true });

      let sent = 0;
      let failed = 0;

      for (const r of (rows || [])) {
        try {
          let payload: any = {};
          try { payload = JSON.parse(await decrypt(r.encrypted_payload)); } catch { /* */ }
          const sender = payload.sender_name || "?";
          const dateStr = new Date(r.original_date).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
          const header = `<b>📥 ${escapeHtml(sender)}</b> <i>· ${escapeHtml(dateStr)}</i>`;

          // Decrypt media if any
          let mediaBytes: Uint8Array | null = null;
          if (r.encrypted_media_path) {
            const { data: blob } = await supabase.storage.from("telegram-archives").download(r.encrypted_media_path);
            if (blob) {
              const enc = new Uint8Array(await blob.arrayBuffer());
              const key = await getKey();
              const iv = enc.slice(0, 12);
              const data = enc.slice(12);
              const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, data);
              mediaBytes = new Uint8Array(plain);
            }
          }

          if (r.message_type === "text" || !mediaBytes) {
            const text = payload.text || payload.caption || "";
            if (!text && !mediaBytes) { failed++; continue; }
            const ents = payload.entities || payload.caption_entities || null;
            const formatted = entitiesToHtml(text, ents);
            const fullText = `${header}\n\n${formatted}`.slice(0, 4000);
            const res = await fetch(`${tgBase}/sendMessage`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ chat_id: target_chat_id, text: fullText, parse_mode: "HTML", disable_web_page_preview: false }),
            });
            if (res.ok) sent++; else { failed++; console.error("Replay text failed:", await res.text()); }
          } else {
            // Send media (photo/video/document) via multipart
            const endpoint = r.message_type === "photo" ? "sendPhoto"
              : r.message_type === "video" ? "sendVideo"
              : r.message_type === "audio" ? "sendAudio"
              : r.message_type === "voice" ? "sendVoice"
              : r.message_type === "sticker" ? "sendSticker"
              : "sendDocument";
            const fieldName = r.message_type === "photo" ? "photo"
              : r.message_type === "video" ? "video"
              : r.message_type === "audio" ? "audio"
              : r.message_type === "voice" ? "voice"
              : r.message_type === "sticker" ? "sticker"
              : "document";
            const fileName = payload.file_name || `file.${r.message_type === "photo" ? "jpg" : r.message_type === "video" ? "mp4" : "bin"}`;
            const mime = payload.mime_type || (r.message_type === "photo" ? "image/jpeg" : "application/octet-stream");
            const captionTxt = payload.caption || payload.text || "";
            const captionEnts = payload.caption_entities || payload.entities || null;
            const captionFormatted = entitiesToHtml(captionTxt, captionEnts);
            const caption = `${header}${captionFormatted ? `\n\n${captionFormatted}` : ""}`.slice(0, 1000);

            const boundary = "----ReplayBoundary" + Date.now() + "_" + sent;
            const enc = new TextEncoder();
            const parts: Uint8Array[] = [];
            parts.push(enc.encode(`--${boundary}\r\nContent-Disposition: form-data; name="chat_id"\r\n\r\n${target_chat_id}\r\n`));
            if (r.message_type !== "sticker") {
              parts.push(enc.encode(`--${boundary}\r\nContent-Disposition: form-data; name="caption"\r\n\r\n${caption}\r\n`));
              parts.push(enc.encode(`--${boundary}\r\nContent-Disposition: form-data; name="parse_mode"\r\n\r\nHTML\r\n`));
            }
            parts.push(enc.encode(`--${boundary}\r\nContent-Disposition: form-data; name="${fieldName}"; filename="${fileName}"\r\nContent-Type: ${mime}\r\n\r\n`));
            parts.push(mediaBytes);
            parts.push(enc.encode(`\r\n--${boundary}--\r\n`));
            const totalLen = parts.reduce((s, p) => s + p.length, 0);
            const bodyBytes = new Uint8Array(totalLen);
            let offset = 0;
            for (const p of parts) { bodyBytes.set(p, offset); offset += p.length; }
            const res = await fetch(`${tgBase}/${endpoint}`, {
              method: "POST",
              headers: { "Content-Type": `multipart/form-data; boundary=${boundary}` },
              body: bodyBytes,
            });
            if (res.ok) sent++; else { failed++; console.error("Replay media failed:", await res.text()); }
            // For stickers, send header separately (stickers don't accept caption)
            if (r.message_type === "sticker") {
              await fetch(`${tgBase}/sendMessage`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ chat_id: target_chat_id, text: header, parse_mode: "HTML" }),
              });
            }
          }
          // Throttle to respect Telegram rate limits (~30 msg/s, but use 50ms gap to be safe)
          await new Promise((r) => setTimeout(r, 80));
        } catch (e) {
          console.error("Replay error for message:", e);
          failed++;
        }
      }

      return new Response(JSON.stringify({ success: true, sent, failed, total: (rows || []).length }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // ========== Announce Templates (encrypted at rest) ==========
    if (action === "list_announce_templates") {
      const admin = await validateAdmin(supabase, session_token || null);
      if (!admin) return new Response(JSON.stringify({ error: "Non autorisé" }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      const { data: rows, error } = await supabase
        .from("telegram_announce_templates")
        .select("id, name, encrypted_payload, updated_at")
        .order("updated_at", { ascending: false });
      if (error) return new Response(JSON.stringify({ error: error.message }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      const templates: any[] = [];
      for (const r of rows || []) {
        try {
          const json = await decrypt(r.encrypted_payload);
          const payload = JSON.parse(json);
          templates.push({
            id: r.id,
            name: r.name,
            message: payload.message || "",
            buttons: Array.isArray(payload.buttons) ? payload.buttons : [],
            savedAt: r.updated_at,
          });
        } catch (e) {
          console.error("Decrypt template failed:", r.id, e);
        }
      }
      return new Response(JSON.stringify({ success: true, templates }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "save_announce_template") {
      const admin = await validateAdmin(supabase, session_token || null);
      if (!admin) return new Response(JSON.stringify({ error: "Non autorisé" }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      const name = (body.name || "").toString().trim();
      const message = (body.message || "").toString();
      const btns = Array.isArray(body.buttons) ? body.buttons : [];
      if (!name) return new Response(JSON.stringify({ error: "Nom requis" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      if (!message.trim()) return new Response(JSON.stringify({ error: "Message vide" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      const encrypted = await encrypt(JSON.stringify({ message, buttons: btns }));
      const { error } = await supabase
        .from("telegram_announce_templates")
        .upsert({ name, encrypted_payload: encrypted, updated_at: new Date().toISOString() }, { onConflict: "name" });
      if (error) return new Response(JSON.stringify({ error: error.message }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      return new Response(JSON.stringify({ success: true }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "delete_announce_template") {
      const admin = await validateAdmin(supabase, session_token || null);
      if (!admin) return new Response(JSON.stringify({ error: "Non autorisé" }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      const name = (body.name || "").toString().trim();
      if (!name) return new Response(JSON.stringify({ error: "Nom requis" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      const { error } = await supabase.from("telegram_announce_templates").delete().eq("name", name);
      if (error) return new Response(JSON.stringify({ error: error.message }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      return new Response(JSON.stringify({ success: true }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // ===== Réglage global: bouton "Créer le ticket de vérification" MEET-UP =====
    if (action === "get_meetup_ticket_setting") {
      const { data } = await supabase.from("site_settings").select("meetup_ticket_enabled").eq("id", 1).maybeSingle();
      return new Response(JSON.stringify({ success: true, enabled: data?.meetup_ticket_enabled !== false }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "set_meetup_ticket_setting") {
      const admin = await validateAdmin(supabase, session_token || null);
      if (!admin) return new Response(JSON.stringify({ error: "Non autorisé" }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      const enabled = Boolean(body.enabled);
      const { error } = await supabase.from("site_settings").update({ meetup_ticket_enabled: enabled, updated_at: new Date().toISOString() }).eq("id", 1);
      if (error) return new Response(JSON.stringify({ error: error.message }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      return new Response(JSON.stringify({ success: true }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // ===== Liens de contact Telegram (assignés aux catégories boutique) =====
    if (action === "list_contact_links") {
      const { data, error } = await supabase
        .from("telegram_contact_links")
        .select("*")
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: true });
      if (error) return new Response(JSON.stringify({ error: error.message }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      return new Response(JSON.stringify({ success: true, links: data || [] }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "upsert_contact_link") {
      const id = body.id ? String(body.id) : null;
      const label = (body.label || "").toString().trim();
      let telegram_url = (body.telegram_url || "").toString().trim();
      const category_ids: string[] = Array.isArray(body.category_ids) ? body.category_ids.filter((x: any) => typeof x === "string") : [];
      const sort_order = Number.isFinite(Number(body.sort_order)) ? Number(body.sort_order) : 0;
      const is_active = body.is_active === undefined ? true : Boolean(body.is_active);
      const ALLOWED_PLATFORMS = ["telegram", "potato", "signal", "session", "whatsapp"];
      const platform_raw = (body.platform || "telegram").toString().trim().toLowerCase();
      const platform = ALLOWED_PLATFORMS.includes(platform_raw) ? platform_raw : "telegram";
      if (!label || !telegram_url) {
        return new Response(JSON.stringify({ error: "Libellé et URL requis" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
      // Auto-prepend https:// if missing (accepte t.me/xxx, @xxx, etc.)
      if (telegram_url.startsWith("@")) {
        telegram_url = (platform === "telegram" ? "https://t.me/" : "https://") + telegram_url.slice(1);
      } else if (!/^https?:\/\//i.test(telegram_url)) {
        telegram_url = "https://" + telegram_url.replace(/^\/+/, "");
      }
      try {
        const payload = { label, telegram_url, category_ids, sort_order, is_active, platform };
        if (id) {
          const { error } = await supabase.from("telegram_contact_links").update(payload).eq("id", id);
          if (error) {
            console.error("upsert_contact_link update error:", error);
            return new Response(JSON.stringify({ error: error.message || "Erreur mise à jour" }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
          }
        } else {
          const { error } = await supabase.from("telegram_contact_links").insert(payload);
          if (error) {
            console.error("upsert_contact_link insert error:", error);
            return new Response(JSON.stringify({ error: error.message || "Erreur insertion" }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
          }
        }
      } catch (e: any) {
        console.error("upsert_contact_link exception:", e);
        return new Response(JSON.stringify({ error: e?.message || "Erreur serveur" }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
      return new Response(JSON.stringify({ success: true }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "delete_contact_link") {
      const id = body.id ? String(body.id) : "";
      if (!id) return new Response(JSON.stringify({ error: "id requis" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      const { error } = await supabase.from("telegram_contact_links").delete().eq("id", id);
      if (error) return new Response(JSON.stringify({ error: error.message }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      return new Response(JSON.stringify({ success: true }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "refresh_user_reachability") {
      // Re-vérifie pour chaque utilisateur si les bots (principal / secours)
      // peuvent encore le contacter. Utile après un changement de token :
      // les utilisateurs doivent relancer /start sur le nouveau bot pour
      // être joignables, et leurs flags `used_main_bot` / `used_backup_bot`
      // doivent refléter la réalité pour que `broadcast` cible les bons users.
      const { data: cfg } = await supabase
        .from("telegram_config")
        .select("bot_token_encrypted, backup_bot_token_encrypted, backup_bot_enabled")
        .eq("id", 1)
        .maybeSingle();

      const mainTk = cfg?.bot_token_encrypted
        ? await decrypt(cfg.bot_token_encrypted).catch(() => null)
        : null;
      const backupTk = (cfg?.backup_bot_enabled && cfg?.backup_bot_token_encrypted)
        ? await decrypt(cfg.backup_bot_token_encrypted).catch(() => null)
        : null;

      if (!mainTk && !backupTk) {
        return new Response(
          JSON.stringify({ error: "Aucun bot configuré" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { data: rows, error: listErr } = await supabase
        .from("telegram_interactions")
        .select("chat_id");
      if (listErr) throw listErr;

      const allUsers = (rows || [])
        .map((r: any) => Number(r.chat_id))
        .filter((n) => Number.isFinite(n));

      const probe = async (tk: string, chatId: number): Promise<boolean> => {
        try {
          const r = await fetch(`https://api.telegram.org/bot${tk}/sendChatAction`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ chat_id: chatId, action: "typing" }),
          });
          const d = await r.json().catch(() => ({}));
          return !!(r.ok && d?.ok === true);
        } catch {
          return false;
        }
      };

      let mainReachable = 0;
      let backupReachable = 0;
      let scanned = 0;

      const CHUNK = 20;
      for (let i = 0; i < allUsers.length; i += CHUNK) {
        const slice = allUsers.slice(i, i + CHUNK);
        const results = await Promise.all(slice.map(async (chatId) => {
          const okMain = mainTk ? await probe(mainTk, chatId) : false;
          const okBackup = backupTk ? await probe(backupTk, chatId) : false;
          return { chatId, okMain, okBackup };
        }));

        await Promise.all(results.map(async (res) => {
          const patch: any = {};
          if (mainTk) patch.used_main_bot = res.okMain;
          if (backupTk) patch.used_backup_bot = res.okBackup;
          if (Object.keys(patch).length > 0) {
            await supabase.from("telegram_interactions").update(patch).eq("chat_id", res.chatId);
          }
          if (res.okMain) mainReachable++;
          if (res.okBackup) backupReachable++;
          scanned++;
        }));

        await new Promise((r) => setTimeout(r, 80));
      }

      return new Response(
        JSON.stringify({
          success: true,
          scanned,
          total: allUsers.length,
          main_reachable: mainReachable,
          backup_reachable: backupReachable,
          main_checked: !!mainTk,
          backup_checked: !!backupTk,
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }


    // ===== Formulaires de commande MEET-UP / LIVRAISON =====
    if (action === "list_meetup_order_forms") {
      const { data, error } = await supabase
        .from("meetup_order_forms")
        .select("product_type, title, form_fields, is_active, updated_at");
      if (error) return new Response(JSON.stringify({ error: error.message }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      return new Response(JSON.stringify({ success: true, forms: data || [] }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "upsert_meetup_order_form") {
      const admin = await validateAdmin(supabase, session_token || null);
      if (!admin) return new Response(JSON.stringify({ error: "Non autorisé" }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      const product_type = (body.product_type || "").toString().trim().toUpperCase();
      if (!["MEET-UP", "LIVRAISON"].includes(product_type)) {
        return new Response(JSON.stringify({ error: "Type invalide" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
      const title = (body.title || "").toString();
      const is_active = body.is_active === undefined ? true : Boolean(body.is_active);
      const raw_fields = Array.isArray(body.form_fields) ? body.form_fields : [];
      const ALLOWED_TYPES = ["text", "email", "tel", "number", "textarea"];
      const form_fields = raw_fields
        .filter((f: any) => f && typeof f === "object")
        .map((f: any) => ({
          id: String(f.id || crypto.randomUUID()),
          label: String(f.label || "").slice(0, 200),
          placeholder: String(f.placeholder || "").slice(0, 200),
          type: ALLOWED_TYPES.includes(String(f.type)) ? String(f.type) : "text",
          required: Boolean(f.required),
        }))
        .filter((f: any) => f.label.trim().length > 0);
      const { error } = await supabase
        .from("meetup_order_forms")
        .upsert({ product_type, title, form_fields, is_active, updated_at: new Date().toISOString() }, { onConflict: "product_type" });
      if (error) return new Response(JSON.stringify({ error: error.message }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      return new Response(JSON.stringify({ success: true }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "delete_meetup_order_form") {
      const admin = await validateAdmin(supabase, session_token || null);
      if (!admin) return new Response(JSON.stringify({ error: "Non autorisé" }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      const product_type = (body.product_type || "").toString().trim().toUpperCase();
      if (!["MEET-UP", "LIVRAISON"].includes(product_type)) {
        return new Response(JSON.stringify({ error: "Type invalide" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
      const { error } = await supabase.from("meetup_order_forms").delete().eq("product_type", product_type);
      if (error) return new Response(JSON.stringify({ error: error.message }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      return new Response(JSON.stringify({ success: true }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // ============================================================
    // BOT SUPPORT — gestion des conversations (mode secrétariat)
    // ============================================================
    if (action?.startsWith("support_chat_")) {
      const admin = await validateAdmin(supabase, session_token || null);
      if (!admin) {
        return new Response(JSON.stringify({ error: "Accès refusé" }), { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
      const ok = (payload: unknown) => new Response(JSON.stringify(payload), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      const bad = (msg: string, status = 400) => new Response(JSON.stringify({ error: msg }), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      const dec = async (v: string | null): Promise<string | null> => {
        if (!v) return null;
        try { return await decryptAES(v); } catch { return null; }
      };
      const getSupportToken = async (): Promise<string | null> => {
        const { data: cfg } = await supabase
          .from("telegram_config")
          .select("support_bot_token_encrypted")
          .eq("id", 1)
          .maybeSingle();
        if (!cfg?.support_bot_token_encrypted) return null;
        try { return await decrypt(cfg.support_bot_token_encrypted); } catch { return null; }
      };
      // Renvoie le token du bot RELIÉ au profil secrétariat de la conversation,
      // avec repli sur le bot support global si le profil n'a pas son propre bot.
      const getTokenForConversation = async (profileId: string | null): Promise<{ token: string | null; via: string }> => {
        if (profileId) {
          const { data: p } = await supabase
            .from("telegram_secretary_profiles")
            .select("bot_token_encrypted, display_name")
            .eq("id", profileId)
            .maybeSingle();
          if ((p as any)?.bot_token_encrypted) {
            try {
              return { token: await decrypt((p as any).bot_token_encrypted), via: (p as any).display_name || "profil" };
            } catch { /* repli */ }
          }
        }
        return { token: await getSupportToken(), via: "support" };
      };


      // Fenêtre de réponse Telegram : un bot ne peut recontacter un utilisateur
      // que dans les 24h suivant son dernier message entrant.
      const REPLY_WINDOW_MS = 24 * 60 * 60 * 1000;
      const getReplyWindow = async (conversationId: string) => {
        const { data: last } = await supabase
          .from("telegram_support_messages")
          .select("created_at")
          .eq("conversation_id", conversationId)
          .eq("direction", "in")
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        const lastIn = (last as any)?.created_at ?? null;
        if (!lastIn) {
          return { last_incoming_at: null, expires_at: null, expired: true };
        }
        const expiresAt = new Date(new Date(lastIn).getTime() + REPLY_WINDOW_MS);
        return {
          last_incoming_at: lastIn,
          expires_at: expiresAt.toISOString(),
          expired: Date.now() > expiresAt.getTime(),
        };
      };
      const WINDOW_ERROR =
        "Fenêtre de 24h expirée : Telegram interdit au bot de recontacter ce client tant qu'il n'a pas envoyé un nouveau message.";


      if (action === "support_chat_list") {
        const includeArchived = !!(body as any).include_archived;
        let q = supabase
          .from("telegram_support_conversations")
          .select("id, profile_id, contact_telegram_id, contact_username, contact_name, chat_type, last_message_at, last_message_preview, unread_count, is_archived, is_blocked")
          .order("last_message_at", { ascending: false })
          .limit(300);
        if (!includeArchived) q = q.eq("is_archived", false);
        const { data: convs, error } = await q;
        if (error) return bad(error.message, 500);

        const { data: profiles } = await supabase
          .from("telegram_secretary_profiles")
          .select("id, display_name, username, is_active, is_default, bot_username");
        const pMap = new Map((profiles || []).map((p: any) => [p.id, p]));

        const conversations = [];
        for (const c of convs || []) {
          conversations.push({
            id: c.id,
            profile_id: c.profile_id,
            profile_name: c.profile_id ? (pMap.get(c.profile_id) as any)?.display_name ?? null : null,
            contact_telegram_id: c.contact_telegram_id,
            contact_username: await dec(c.contact_username),
            contact_name: await dec(c.contact_name),
            chat_type: c.chat_type,
            last_message_at: c.last_message_at,
            last_message_preview: await dec(c.last_message_preview),
            unread_count: c.unread_count,
            is_archived: c.is_archived,
            is_blocked: c.is_blocked,
          });
        }
        return ok({ conversations, profiles: profiles || [] });
      }

      if (action === "support_chat_messages") {
        const conversationId = (body as any).conversation_id;
        if (!conversationId) return bad("conversation_id manquant");
        const { data: conv } = await supabase
          .from("telegram_support_conversations")
          .select("id, profile_id, contact_telegram_id, contact_username, contact_name, is_blocked, is_archived, unread_count")
          .eq("id", conversationId)
          .maybeSingle();
        if (!conv) return bad("Conversation introuvable", 404);

        const { data: msgs, error } = await supabase
          .from("telegram_support_messages")
          .select("id, telegram_message_id, direction, body, media_type, media_url, media_mime, media_file_id, is_read, is_deleted, edited_at, created_at, reply_to_message_id, reply_to_text, reply_to_author")
          .eq("conversation_id", conversationId)
          .eq("is_deleted", false)
          .order("created_at", { ascending: true })
          .limit(500);
        if (error) return bad(error.message, 500);

        const messages = [];
        for (const m of msgs || []) {
          const { media_file_id, ...rest } = m as any;
          messages.push({
            ...rest,
            has_media_file: !!media_file_id,
            body: await dec(m.body),
            reply_to_text: await dec((m as any).reply_to_text),
            reply_to_author: await dec((m as any).reply_to_author),
          });
        }

        if ((conv as any).unread_count > 0) {
          await supabase.from("telegram_support_conversations").update({ unread_count: 0 }).eq("id", conversationId);
          await supabase.from("telegram_support_messages").update({ is_read: true }).eq("conversation_id", conversationId).eq("is_read", false);
        }

        return ok({
          conversation: {
            id: conv.id,
            profile_id: (conv as any).profile_id,
            contact_telegram_id: (conv as any).contact_telegram_id,
            contact_username: await dec((conv as any).contact_username),
            contact_name: await dec((conv as any).contact_name),
            is_blocked: (conv as any).is_blocked,
            is_archived: (conv as any).is_archived,
          },
          reply_window: await getReplyWindow(conversationId),
          messages,
        });
      }

      if (action === "support_chat_send") {
        const conversationId = (body as any).conversation_id;
        const text = ((body as any).text || "").toString().trim();
        if (!conversationId || !text) return bad("Message vide");
        if (text.length > 4000) return bad("Message trop long");

        const { data: conv } = await supabase
          .from("telegram_support_conversations")
          .select("id, contact_telegram_id, is_blocked, profile_id, business_connection_id")
          .eq("id", conversationId)
          .maybeSingle();
        if (!conv) return bad("Conversation introuvable", 404);
        if ((conv as any).is_blocked) return bad("Contact bloqué");
        if ((await getReplyWindow(conversationId)).expired) return bad(WINDOW_ERROR, 409);

        // Envoi via le compte/bot Telegram relié au profil de la conversation
        const { token, via } = await getTokenForConversation((conv as any).profile_id ?? null);
        if (!token) return bad("Aucun bot support configuré");

        const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chat_id: (conv as any).contact_telegram_id,
            text,
            parse_mode: "HTML",
            // Mode secrétariat : envoie au nom du compte professionnel relié
            ...((conv as any).business_connection_id
              ? { business_connection_id: (conv as any).business_connection_id }
              : {}),
            reply_to_message_id: (body as any).reply_to_message_id || undefined,
          }),
        });
        const sent = await res.json().catch(() => ({}));
        if (!sent?.ok) return bad(sent?.description || "Envoi Telegram échoué");

        const nowIso = new Date().toISOString();
        const replyToId = (body as any).reply_to_message_id
          ? Number((body as any).reply_to_message_id)
          : null;
        const replyToText = ((body as any).reply_to_text || "").toString().slice(0, 300);
        const replyToAuthor = ((body as any).reply_to_author || "").toString().slice(0, 120);
        await supabase.from("telegram_support_messages").insert({
          conversation_id: conversationId,
          telegram_message_id: sent.result?.message_id ?? null,
          direction: "out",
          body: await encryptAES(text),
          is_read: true,
          sent_by: admin.id,
          reply_to_message_id: replyToId,
          reply_to_text: replyToText ? await encryptAES(replyToText) : null,
          reply_to_author: replyToAuthor ? await encryptAES(replyToAuthor) : null,
        });
        await supabase.from("telegram_support_conversations").update({
          last_message_at: nowIso,
          last_message_preview: await encryptAES(text.slice(0, 160)),
          updated_at: nowIso,
        }).eq("id", conversationId);

        return ok({ success: true, sent_via: via });

      }

      if (action === "support_chat_mark_read") {
        const conversationId = (body as any).conversation_id;
        if (!conversationId) return bad("conversation_id manquant");
        await supabase.from("telegram_support_conversations").update({ unread_count: 0 }).eq("id", conversationId);
        await supabase.from("telegram_support_messages").update({ is_read: true }).eq("conversation_id", conversationId);
        return ok({ success: true });
      }

      if (action === "support_chat_set_flag") {
        const conversationId = (body as any).conversation_id;
        const field = (body as any).field;
        const value = !!(body as any).value;
        if (!conversationId || !["is_archived", "is_blocked"].includes(field)) return bad("Paramètres invalides");
        const { error } = await supabase
          .from("telegram_support_conversations")
          .update({ [field]: value, updated_at: new Date().toISOString() })
          .eq("id", conversationId);
        if (error) return bad(error.message, 500);
        return ok({ success: true });
      }

      // --- Fiche complète d'un contact Telegram (infos publiques + stats) ---
      if (action === "support_chat_contact_info") {
        const conversationId = (body as any).conversation_id;
        if (!conversationId) return bad("conversation_id manquant");
        const { data: conv } = await supabase
          .from("telegram_support_conversations")
          .select("id, profile_id, contact_telegram_id, contact_username, contact_name, chat_type, business_connection_id, owner_telegram_id, is_blocked, is_archived, unread_count, created_at, last_message_at")
          .eq("id", conversationId)
          .maybeSingle();
        if (!conv) return bad("Conversation introuvable", 404);

        const { data: statRows } = await supabase
          .from("telegram_support_messages")
          .select("direction, created_at, media_type")
          .eq("conversation_id", conversationId)
          .eq("is_deleted", false)
          .order("created_at", { ascending: true })
          .limit(2000);
        const rows = statRows || [];
        const stats = {
          total: rows.length,
          incoming: rows.filter((r: any) => r.direction === "in").length,
          outgoing: rows.filter((r: any) => r.direction === "out").length,
          media: rows.filter((r: any) => !!r.media_type).length,
          first_message_at: rows[0]?.created_at ?? null,
          last_message_at: rows[rows.length - 1]?.created_at ?? (conv as any).last_message_at,
          last_incoming_at: [...rows].reverse().find((r: any) => r.direction === "in")?.created_at ?? null,
          last_outgoing_at: [...rows].reverse().find((r: any) => r.direction === "out")?.created_at ?? null,
        };

        // Infos publiques en direct depuis Telegram (getChat)
        let telegram: Record<string, unknown> | null = null;
        let photo_url: string | null = null;
        let telegram_error: string | null = null;
        try {
          const { token } = await getTokenForConversation((conv as any).profile_id ?? null);
          if (token) {
            const r = await fetch(`https://api.telegram.org/bot${token}/getChat`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ chat_id: (conv as any).contact_telegram_id }),
            });
            const j = await r.json().catch(() => ({}));
            if (j?.ok && j.result) {
              const c = j.result;
              telegram = {
                id: c.id,
                type: c.type,
                first_name: c.first_name ?? null,
                last_name: c.last_name ?? null,
                username: c.username ?? null,
                title: c.title ?? null,
                bio: c.bio ?? null,
                description: c.description ?? null,
                is_premium: !!c.is_premium,
                is_verified: !!c.is_verified,
                is_scam: !!c.is_scam,
                is_fake: !!c.is_fake,
                has_private_forwards: !!c.has_private_forwards,
                has_restricted_voice_and_video_messages: !!c.has_restricted_voice_and_video_messages,
                accent_color_id: c.accent_color_id ?? null,
                active_usernames: c.active_usernames ?? null,
                emoji_status_custom_emoji_id: c.emoji_status_custom_emoji_id ?? null,
                invite_link: c.invite_link ?? null,
              };
              const smallId = c.photo?.small_file_id;
              if (smallId) {
                const fr = await fetch(`https://api.telegram.org/bot${token}/getFile`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ file_id: smallId }),
                });
                const fj = await fr.json().catch(() => ({}));
                if (fj?.ok && fj.result?.file_path) {
                  const dl = await fetch(`https://api.telegram.org/file/bot${token}/${fj.result.file_path}`);
                  if (dl.ok) {
                    const bytes = new Uint8Array(await dl.arrayBuffer());
                    const storagePath = `support/avatars/${(conv as any).contact_telegram_id}.jpg`;
                    await supabase.storage.from("telegram-images")
                      .upload(storagePath, bytes, { contentType: "image/jpeg", upsert: true });
                    photo_url = supabase.storage.from("telegram-images").getPublicUrl(storagePath).data.publicUrl
                      + `?v=${Date.now()}`;
                  }
                }
              }
            } else {
              telegram_error = j?.description || "Informations Telegram indisponibles";
            }
          } else {
            telegram_error = "Aucun bot support configuré";
          }
        } catch (_e) {
          telegram_error = "Informations Telegram indisponibles";
        }

        const storedName = await dec((conv as any).contact_name);
        const parts = (storedName || "").trim().split(/\s+/).filter(Boolean);
        return ok({
          contact: {
            conversation_id: conv.id,
            telegram_id: (conv as any).contact_telegram_id,
            username: await dec((conv as any).contact_username),
            full_name: storedName,
            first_name: (telegram?.first_name as string) ?? (parts[0] ?? null),
            last_name: (telegram?.last_name as string) ?? (parts.length > 1 ? parts.slice(1).join(" ") : null),
            chat_type: (conv as any).chat_type,
            business_connection_id: (conv as any).business_connection_id ?? null,
            owner_telegram_id: (conv as any).owner_telegram_id ?? null,
            is_blocked: (conv as any).is_blocked,
            is_archived: (conv as any).is_archived,
            unread_count: (conv as any).unread_count,
            created_at: (conv as any).created_at,
            photo_url,
          },
          telegram,
          telegram_error,
          stats,
        });
      }

      // --- Récupère (et met en cache) le média d'un message Telegram ---
      if (action === "support_chat_media") {
        const messageId = (body as any).message_id;
        if (!messageId) return bad("message_id manquant");
        const { data: msg } = await supabase
          .from("telegram_support_messages")
          .select("id, conversation_id, media_type, media_file_id, media_url, media_mime")
          .eq("id", messageId)
          .maybeSingle();
        if (!msg) return bad("Message introuvable", 404);
        if ((msg as any).media_url) {
          return ok({ url: (msg as any).media_url, media_type: (msg as any).media_type, mime: (msg as any).media_mime });
        }
        const fileId = await dec((msg as any).media_file_id);
        if (!fileId) return bad("Aucun média disponible", 404);

        const { data: conv } = await supabase
          .from("telegram_support_conversations")
          .select("profile_id")
          .eq("id", (msg as any).conversation_id)
          .maybeSingle();
        const { token } = await getTokenForConversation((conv as any)?.profile_id ?? null);
        if (!token) return bad("Aucun bot support configuré");

        const fRes = await fetch(`https://api.telegram.org/bot${token}/getFile`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ file_id: fileId }),
        });
        const fJson = await fRes.json().catch(() => ({}));
        if (!fJson?.ok || !fJson.result?.file_path) {
          const desc = String(fJson?.description || "");
          // Limite de l'API Bot Telegram : téléchargement impossible au-delà de 20 Mo
          const tooBig = /too big/i.test(desc);
          return ok({
            url: null,
            unavailable: true,
            reason: tooBig ? "too_big" : "unavailable",
            message: tooBig
              ? "Média trop volumineux (plus de 20 Mo) : Telegram ne permet pas au bot de le télécharger."
              : desc || "Média indisponible sur Telegram",
            media_type: (msg as any).media_type,
          });
        }
        const filePath = fJson.result.file_path as string;
        const dl = await fetch(`https://api.telegram.org/file/bot${token}/${filePath}`);
        if (!dl.ok) {
          return ok({ url: null, unavailable: true, reason: "download_failed", message: "Téléchargement du média échoué", media_type: (msg as any).media_type });
        }

        const bytes = new Uint8Array(await dl.arrayBuffer());
        const mime = dl.headers.get("content-type") || "application/octet-stream";
        const ext = (filePath.split(".").pop() || "bin").toLowerCase().slice(0, 5);
        const storagePath = `support/${(msg as any).conversation_id}/${messageId}.${ext}`;
        const { error: upErr } = await supabase.storage
          .from("telegram-images")
          .upload(storagePath, bytes, { contentType: mime, upsert: true });
        if (upErr) return bad(upErr.message, 500);
        const { data: pub } = supabase.storage.from("telegram-images").getPublicUrl(storagePath);
        const url = pub.publicUrl;
        await supabase.from("telegram_support_messages")
          .update({ media_url: url, media_mime: mime })
          .eq("id", messageId);
        return ok({ url, media_type: (msg as any).media_type, mime });
      }

      // --- Envoi d'une image / vidéo depuis le panel via le bot ---
      if (action === "support_chat_send_media") {
        const conversationId = (body as any).conversation_id;
        const kind = ((body as any).kind || "photo").toString();
        const caption = ((body as any).caption || "").toString().slice(0, 1000);
        const fileName = ((body as any).file_name || "media").toString().replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80);
        const b64raw = ((body as any).file_base64 || "").toString();
        if (!conversationId || !b64raw) return bad("Fichier manquant");
        if (!["photo", "video", "document"].includes(kind)) return bad("Type de média invalide");

        const commaIdx = b64raw.indexOf(",");
        const b64 = b64raw.startsWith("data:") && commaIdx > -1 ? b64raw.slice(commaIdx + 1) : b64raw;
        let bytes: Uint8Array;
        try {
          const bin = atob(b64);
          bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        } catch { return bad("Fichier illisible"); }
        if (bytes.length > 45 * 1024 * 1024) return bad("Fichier trop volumineux (45 Mo max)");
        const mime = ((body as any).mime || (kind === "video" ? "video/mp4" : "image/jpeg")).toString();

        const { data: conv } = await supabase
          .from("telegram_support_conversations")
          .select("id, contact_telegram_id, is_blocked, profile_id, business_connection_id")
          .eq("id", conversationId)
          .maybeSingle();
        if (!conv) return bad("Conversation introuvable", 404);
        if ((conv as any).is_blocked) return bad("Contact bloqué");
        if ((await getReplyWindow(conversationId)).expired) return bad(WINDOW_ERROR, 409);
        const { token, via } = await getTokenForConversation((conv as any).profile_id ?? null);
        if (!token) return bad("Aucun bot support configuré");

        const storagePath = `support/${conversationId}/out_${Date.now()}_${fileName}`;
        const { error: upErr } = await supabase.storage
          .from("telegram-images")
          .upload(storagePath, bytes, { contentType: mime, upsert: true });
        if (upErr) return bad(upErr.message, 500);
        const { data: pub } = supabase.storage.from("telegram-images").getPublicUrl(storagePath);
        const publicUrl = pub.publicUrl;

        const endpoint = kind === "video" ? "sendVideo" : kind === "document" ? "sendDocument" : "sendPhoto";
        const fd = new FormData();
        fd.append("chat_id", String((conv as any).contact_telegram_id));
        if (caption) { fd.append("caption", caption); fd.append("parse_mode", "HTML"); }
        if ((conv as any).business_connection_id) fd.append("business_connection_id", (conv as any).business_connection_id);
        if ((body as any).reply_to_message_id) fd.append("reply_to_message_id", String((body as any).reply_to_message_id));
        if (kind === "video") fd.append("supports_streaming", "true");
        fd.append(kind, new Blob([bytes], { type: mime }), fileName);
        const tgRes = await fetch(`https://api.telegram.org/bot${token}/${endpoint}`, { method: "POST", body: fd });
        const sent = await tgRes.json().catch(() => ({}));
        if (!sent?.ok) return bad(sent?.description || "Envoi Telegram échoué");

        const nowIso = new Date().toISOString();
        const previewTxt = caption || (kind === "video" ? "🎬 Vidéo" : kind === "document" ? "📎 Document" : "📷 Photo");
        const replyToId = (body as any).reply_to_message_id ? Number((body as any).reply_to_message_id) : null;
        const replyToText = ((body as any).reply_to_text || "").toString().slice(0, 300);
        const replyToAuthor = ((body as any).reply_to_author || "").toString().slice(0, 120);
        await supabase.from("telegram_support_messages").insert({
          conversation_id: conversationId,
          telegram_message_id: sent.result?.message_id ?? null,
          direction: "out",
          body: caption ? await encryptAES(caption) : null,
          media_type: kind,
          media_url: publicUrl,
          media_mime: mime,
          is_read: true,
          sent_by: admin.id,
          reply_to_message_id: replyToId,
          reply_to_text: replyToText ? await encryptAES(replyToText) : null,
          reply_to_author: replyToAuthor ? await encryptAES(replyToAuthor) : null,
        });
        await supabase.from("telegram_support_conversations").update({
          last_message_at: nowIso,
          last_message_preview: await encryptAES(previewTxt.slice(0, 160)),
          updated_at: nowIso,
        }).eq("id", conversationId);

        return ok({ success: true, sent_via: via, url: publicUrl });
      }



      if (action === "support_chat_delete_message") {
        const messageId = (body as any).message_id;
        if (!messageId) return bad("message_id manquant");
        const { data: msg } = await supabase
          .from("telegram_support_messages")
          .select("id, telegram_message_id, conversation_id")
          .eq("id", messageId)
          .maybeSingle();
        if (!msg) return bad("Message introuvable", 404);
        if ((msg as any).telegram_message_id) {
          try {
            const { data: conv } = await supabase
              .from("telegram_support_conversations")
              .select("contact_telegram_id, profile_id, business_connection_id")
              .eq("id", (msg as any).conversation_id)
              .maybeSingle();
            const { token } = await getTokenForConversation((conv as any)?.profile_id ?? null);
            if (token && conv) {
              const bcId = (conv as any).business_connection_id;
              // En mode secrétariat, la suppression passe par deleteBusinessMessages
              const url = bcId
                ? `https://api.telegram.org/bot${token}/deleteBusinessMessages`
                : `https://api.telegram.org/bot${token}/deleteMessage`;
              const payload = bcId
                ? { business_connection_id: bcId, message_ids: [(msg as any).telegram_message_id] }
                : { chat_id: (conv as any).contact_telegram_id, message_id: (msg as any).telegram_message_id };
              await fetch(url, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload),
              });
            }
          } catch (e) { console.error("support deleteMessage failed:", e); }
        }
        await supabase.from("telegram_support_messages").update({ is_deleted: true, body: null }).eq("id", messageId);
        return ok({ success: true });
      }

      if (action === "support_chat_delete_conversation") {
        const conversationId = (body as any).conversation_id;
        if (!conversationId) return bad("conversation_id manquant");
        const { error } = await supabase.from("telegram_support_conversations").delete().eq("id", conversationId);
        if (error) return bad(error.message, 500);
        return ok({ success: true });
      }

      // Réassigne une conversation à un autre profil secrétariat
      if (action === "support_chat_assign") {
        const conversationId = (body as any).conversation_id;
        const profileId = (body as any).profile_id || null;
        if (!conversationId) return bad("conversation_id manquant");
        const { error } = await supabase
          .from("telegram_support_conversations")
          .update({ profile_id: profileId, updated_at: new Date().toISOString() })
          .eq("id", conversationId);
        if (error) return bad(error.message, 500);
        return ok({ success: true });
      }

      return bad("Action support inconnue");
    }

    // ============================================================
    // BOT SUPPORT — profils secrétariat (comptes Telegram reliés)
    // ============================================================
    if (action?.startsWith("support_profile_")) {
      const admin = await validateAdmin(supabase, session_token || null);
      if (!admin) {
        return new Response(JSON.stringify({ error: "Accès refusé" }), { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
      const ok = (payload: unknown) => new Response(JSON.stringify(payload), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      const bad = (msg: string, status = 400) => new Response(JSON.stringify({ error: msg }), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

      if (action === "support_profile_list") {
        const { data, error } = await supabase
          .from("telegram_secretary_profiles")
          .select("id, telegram_id, username, display_name, code, is_active, is_default, auto_reply, notes, bot_username, bot_name, bot_webhook_ok, created_at")
          .order("created_at", { ascending: true });
        if (error) return bad(error.message, 500);
        const profiles = (data || []).map((p: any) => ({ ...p, has_bot: !!p.bot_username }));
        return ok({ profiles });
      }

      if (action === "support_profile_save") {
        const p = (body as any).profile || {};
        const displayName = (p.display_name || "").toString().trim();
        if (!displayName) return bad("Nom du profil requis");
        const payload: Record<string, unknown> = {
          display_name: displayName,
          username: (p.username || "").toString().trim().replace(/^@/, "") || null,
          telegram_id: p.telegram_id ? Number(p.telegram_id) : null,
          auto_reply: (p.auto_reply || "").toString().trim() || null,
          notes: (p.notes || "").toString().trim() || null,
          is_active: p.is_active !== false,
          is_default: !!p.is_default,
          updated_at: new Date().toISOString(),
        };

        let profileId = p.id as string | undefined;
        if (profileId) {
          const { error } = await supabase.from("telegram_secretary_profiles").update(payload).eq("id", profileId);
          if (error) return bad(error.message, 500);
        } else {
          payload.code = crypto.randomUUID().replace(/-/g, "").slice(0, 12);
          const { data, error } = await supabase.from("telegram_secretary_profiles").insert(payload).select("id").single();
          if (error) return bad(error.message, 500);
          profileId = data.id;
        }

        if (payload.is_default) {
          await supabase.from("telegram_secretary_profiles").update({ is_default: false }).neq("id", profileId!);
        }
        return ok({ success: true, id: profileId });
      }

      // Relie un compte/bot Telegram propre au profil : les réponses admin
      // partiront alors de CE compte et non du bot support global.
      if (action === "support_profile_set_bot") {
        const profileId = (body as any).profile_id;
        const botToken = ((body as any).bot_token || "").toString().trim();
        if (!profileId || !botToken) return bad("Profil et token requis");
        if (!/^\d{6,}:[A-Za-z0-9_-]{20,}$/.test(botToken)) return bad("Format de token invalide");

        const meRes = await fetch(`https://api.telegram.org/bot${botToken}/getMe`);
        const me = await meRes.json().catch(() => ({}));
        if (!me?.ok) return bad(me?.description || "Token Telegram refusé");

        const secret = await deriveWebhookSecret(`p_${String(profileId).replace(/-/g, "").slice(0, 8)}`);
        const url = `${Deno.env.get("SUPABASE_URL")}/functions/v1/telegram-support-webhook`;
        const setRes = await fetch(`https://api.telegram.org/bot${botToken}/setWebhook`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            url,
            secret_token: secret,
            allowed_updates: ["message", "edited_message", "my_chat_member", "business_connection", "business_message", "edited_business_message", "deleted_business_messages"],
          }),
        });
        const setData = await setRes.json().catch(() => ({}));

        const { error } = await supabase.from("telegram_secretary_profiles").update({
          bot_token_encrypted: await encrypt(botToken),
          bot_username: me.result?.username || null,
          bot_name: me.result?.first_name || null,
          bot_webhook_ok: !!setData?.ok,
          updated_at: new Date().toISOString(),
        }).eq("id", profileId);
        if (error) return bad(error.message, 500);

        return ok({
          success: true,
          bot: { username: me.result?.username, name: me.result?.first_name },
          webhook_ok: !!setData?.ok,
          webhook_error: setData?.ok ? null : (setData?.description || null),
        });
      }

      if (action === "support_profile_clear_bot") {
        const profileId = (body as any).profile_id;
        if (!profileId) return bad("profile_id manquant");
        const { error } = await supabase.from("telegram_secretary_profiles").update({
          bot_token_encrypted: null, bot_username: null, bot_name: null, bot_webhook_ok: false,
          updated_at: new Date().toISOString(),
        }).eq("id", profileId);
        if (error) return bad(error.message, 500);
        return ok({ success: true });
      }

      if (action === "support_profile_delete") {
        const profileId = (body as any).profile_id;
        if (!profileId) return bad("profile_id manquant");
        const { error } = await supabase.from("telegram_secretary_profiles").delete().eq("id", profileId);
        if (error) return bad(error.message, 500);
        return ok({ success: true });
      }

      return bad("Action profil inconnue");
    }



    return new Response(
      JSON.stringify({ error: "Action inconnue" }),
      { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (error) {
    console.error("Admin Telegram error:", error);
    const message = error instanceof Error && error.message.includes("AES_ENCRYPTION_KEY")
      ? "Configuration backend incomplète : AES_ENCRYPTION_KEY manque sur ce remix"
      : "Erreur serveur";
    return new Response(
      JSON.stringify({ error: message }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
