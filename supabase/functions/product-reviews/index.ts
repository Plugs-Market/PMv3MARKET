import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { SITE_BASE_URL } from "../_shared/site-url.ts";
import { notifyAdmin } from "../_shared/notify-admin.ts";
import { hashSessionToken, legacySessionTokenHash } from "../_shared/session-crypto.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

// --- AES-256-GCM Decryption helpers ---
function hexToBytes(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < hex.length; i += 2) {
    bytes[i / 2] = parseInt(hex.substring(i, i + 2), 16);
  }
  return bytes;
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

let _cachedKey: CryptoKey | null = null;
async function getAESKey(): Promise<CryptoKey> {
  if (_cachedKey) return _cachedKey;
  const keyHex = Deno.env.get("AES_ENCRYPTION_KEY");
  if (!keyHex) throw new Error("AES_ENCRYPTION_KEY not set");
  let keyBytes: Uint8Array;
  if (/^[0-9a-fA-F]{64}$/.test(keyHex)) {
    keyBytes = hexToBytes(keyHex);
  } else {
    const encoded = new TextEncoder().encode(keyHex);
    const hashBuffer = await crypto.subtle.digest("SHA-256", encoded);
    keyBytes = new Uint8Array(hashBuffer);
  }
  _cachedKey = await crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["decrypt"]);
  return _cachedKey;
}

async function decryptAES(encrypted: string): Promise<string> {
  const key = await getAESKey();
  const [ivB64, ctB64] = encrypted.split(":");
  if (!ivB64 || !ctB64) return encrypted;
  try {
    const iv = base64ToBytes(ivB64);
    const ciphertext = base64ToBytes(ctB64);
    const decrypted = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ciphertext);
    return new TextDecoder().decode(decrypted);
  } catch {
    return encrypted;
  }
}

// AES-GCM key used for telegram bot token (matches telegram-webhook encryption scheme)
let _cachedTgKey: CryptoKey | null = null;
async function getTgKey(): Promise<CryptoKey> {
  if (_cachedTgKey) return _cachedTgKey;
  const raw = Deno.env.get("AES_ENCRYPTION_KEY")!;
  const keyBytes = new TextEncoder().encode(raw.slice(0, 32).padEnd(32, "0"));
  _cachedTgKey = await crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["decrypt"]);
  return _cachedTgKey;
}

async function decryptTgToken(b64: string): Promise<string> {
  const key = await getTgKey();
  const combined = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const iv = combined.slice(0, 12);
  const data = combined.slice(12);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, data);
  return new TextDecoder().decode(plain);
}

// Validate Telegram Mini App initData using bot token (HMAC-SHA256).
// Returns parsed user if valid, else null.
async function verifyTelegramInitData(
  initData: string,
  botTokens: string[],
): Promise<{ id: number; username?: string; first_name?: string; last_name?: string } | null> {
  try {
    const params = new URLSearchParams(initData);
    const hash = params.get("hash");
    if (!hash) return null;
    params.delete("hash");
    const dataCheckArr: string[] = [];
    const keys = Array.from(params.keys()).sort();
    for (const k of keys) dataCheckArr.push(`${k}=${params.get(k)}`);
    const dataCheckString = dataCheckArr.join("\n");

    for (const botToken of botTokens) {
      if (!botToken) continue;
      const secretKey = await crypto.subtle.importKey(
        "raw",
        new TextEncoder().encode("WebAppData"),
        { name: "HMAC", hash: "SHA-256" },
        false,
        ["sign"],
      );
      const secret = await crypto.subtle.sign("HMAC", secretKey, new TextEncoder().encode(botToken));
      const hmacKey = await crypto.subtle.importKey(
        "raw",
        secret,
        { name: "HMAC", hash: "SHA-256" },
        false,
        ["sign"],
      );
      const sig = await crypto.subtle.sign("HMAC", hmacKey, new TextEncoder().encode(dataCheckString));
      const computed = Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, "0")).join("");
      if (computed === hash) {
        const userJson = params.get("user");
        if (!userJson) return null;
        const user = JSON.parse(userJson);
        if (!user?.id) return null;
        // Optional: check auth_date is recent (within 24h)
        const authDate = parseInt(params.get("auth_date") || "0", 10);
        if (authDate && Date.now() / 1000 - authDate > 86400) return null;
        return user;
      }
    }
    return null;
  } catch {
    return null;
  }
}

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const body = await req.json();
    const { action, product_id, rating, comment, is_anonymous, session_token, review_id, init_data } = body;
    const rawImages: unknown = body?.images;
    const rawFiles: unknown = body?.files;

    // ---- Review image helpers ----
    const SUPA_URL = Deno.env.get("SUPABASE_URL")!;
    const ALLOWED_REVIEW_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];
    const MAX_REVIEW_IMAGE_SIZE = 8 * 1024 * 1024; // 8 MB
    const MAX_REVIEW_IMAGES = 6;
    const isReviewPath = (p: unknown): p is string =>
      typeof p === "string" &&
      /^reviews\/[a-zA-Z0-9_-]+\.(jpg|jpeg|png|webp|gif)$/i.test(p);
    const pathToPublicUrl = (path: string) =>
      `${SUPA_URL}/storage/v1/object/public/chat-images/${path}`;
    const normalizeImagesInput = (input: unknown): string[] => {
      if (!Array.isArray(input)) return [];
      const paths: string[] = [];
      for (const raw of input.slice(0, MAX_REVIEW_IMAGES)) {
        if (typeof raw !== "string") continue;
        // Accept either a bare storage path or a full public URL that we produced earlier.
        let path = raw;
        const marker = "/storage/v1/object/public/chat-images/";
        const idx = raw.indexOf(marker);
        if (idx >= 0) path = raw.slice(idx + marker.length);
        if (isReviewPath(path)) paths.push(path);
      }
      return paths;
    };
    const imagesFromRow = (row: any): string[] => {
      const arr = Array.isArray(row?.images) ? row.images : [];
      return arr
        .map((v: unknown) => (typeof v === "string" ? v : ""))
        .filter((s: string) => s.length > 0)
        .map((s: string) => (s.startsWith("http") ? s : pathToPublicUrl(s)));
    };

    // ---- PREPARE REVIEW IMAGE UPLOADS: signed upload URLs to chat-images/reviews/<uuid>.ext ----
    if (action === "prepare_review_uploads") {
      // Authenticate: either app user via session_token OR telegram initData
      let ownerFolder: string | null = null;
      if (session_token) {
        const th = await hashSessionToken(session_token);
        const { data: sess } = await supabase
          .from("session_tokens")
          .select("user_id, expires_at")
          .in("token_hash", [th, await legacySessionTokenHash(session_token)])
          .gt("expires_at", new Date().toISOString())
          .maybeSingle();
        if (sess) ownerFolder = String(sess.user_id);
      }
      if (!ownerFolder && typeof init_data === "string" && init_data) {
        const { data: cfg } = await supabase
          .from("telegram_config")
          .select("bot_token_encrypted, backup_bot_token_encrypted")
          .eq("id", 1)
          .maybeSingle();
        const tokens: string[] = [];
        try { if (cfg?.bot_token_encrypted) tokens.push(await decryptTgToken(cfg.bot_token_encrypted)); } catch {}
        try { if (cfg?.backup_bot_token_encrypted) tokens.push(await decryptTgToken(cfg.backup_bot_token_encrypted)); } catch {}
        const tgUser = tokens.length ? await verifyTelegramInitData(init_data, tokens) : null;
        if (tgUser) ownerFolder = `tg${tgUser.id}`;
      }
      if (!ownerFolder) return json({ error: "Non authentifié" }, 401);

      const files = Array.isArray(rawFiles) ? rawFiles : [];
      if (files.length === 0) return json({ error: "files requis" }, 400);
      if (files.length > MAX_REVIEW_IMAGES) return json({ error: `Maximum ${MAX_REVIEW_IMAGES} images` }, 400);

      const uploads: { path: string; token: string; url: string }[] = [];
      for (const f of files) {
        const t = (f as any)?.type;
        const s = (f as any)?.size;
        if (typeof t !== "string" || !ALLOWED_REVIEW_IMAGE_TYPES.includes(t)) {
          return json({ error: "Format image non supporté" }, 400);
        }
        if (typeof s !== "number" || s <= 0 || s > MAX_REVIEW_IMAGE_SIZE) {
          return json({ error: "Image trop volumineuse (max 8 Mo)" }, 400);
        }
        const ext = t === "image/png" ? "png" : t === "image/webp" ? "webp" : t === "image/gif" ? "gif" : "jpg";
        const path = `reviews/${crypto.randomUUID()}.${ext}`;
        const { data, error } = await (supabase.storage.from("chat-images") as any).createSignedUploadUrl(path);
        if (error || !data?.token) return json({ error: "Préparation upload échouée" }, 500);
        uploads.push({ path, token: data.token, url: pathToPublicUrl(path) });
      }
      return json({ success: true, uploads });
    }

    // GET ALL REVIEWS — public
    if (action === "get_all_reviews") {
      const { data: reviews, error } = await supabase
        .from("product_reviews")
        .select("id, product_id, user_id, rating, comment, is_anonymous, created_at, source, telegram_username, telegram_first_name, images")
        .eq("status", "approved")
        .order("created_at", { ascending: false })
        .limit(50);

      if (error) return json({ error: error.message }, 500);

      // Fetch product info
      const productIds = [...new Set(reviews.map((r: any) => r.product_id))];
      let productMap: Record<string, { name: string; image_url: string | null }> = {};
      if (productIds.length > 0) {
        const { data: products } = await supabase
          .from("products")
          .select("id, name, image_url")
          .in("id", productIds);
        if (products) {
          for (const p of products) {
            productMap[p.id] = { name: await decryptAES(p.name), image_url: p.image_url };
          }
        }
      }

      // Fetch usernames (only for app-source non-anonymous reviews with user_id)
      const userIds = [...new Set(reviews.filter((r: any) => !r.is_anonymous && r.user_id).map((r: any) => r.user_id))];
      let usernameMap: Record<string, string> = {};
      if (userIds.length > 0) {
        const { data: users } = await supabase.from("app_users").select("id, username").in("id", userIds);
        if (users) for (const u of users) usernameMap[u.id] = u.username;
      }

      const formatted = reviews.map((r: any) => {
        let username: string | null = null;
        if (r.is_anonymous) username = null;
        else if (r.source === "telegram") {
          const tg = r.telegram_username ? `@${r.telegram_username}` : (r.telegram_first_name || "Utilisateur Telegram");
          username = `${tg} (Telegram)`;
        } else username = usernameMap[r.user_id] || "Utilisateur";
        return {
          id: r.id,
          rating: r.rating,
          comment: r.comment,
          is_anonymous: r.is_anonymous,
          username,
          source: r.source,
          created_at: r.created_at,
          product_id: r.product_id,
          product_name: productMap[r.product_id]?.name || "Produit",
          product_image: productMap[r.product_id]?.image_url || null,
          images: imagesFromRow(r),
        };
      });

      return json({ success: true, reviews: formatted });
    }

    // GET REVIEWS — public, no auth needed
    if (action === "get_reviews") {
      if (!product_id) return json({ error: "product_id requis" }, 400);

      // Resolve current session (if any) to know who the requester is
      let currentUserId: string | null = null;
      if (session_token) {
        const tokenHash2 = await hashSessionToken(session_token);
        const { data: sess } = await supabase
          .from("session_tokens")
          .select("user_id, expires_at")
          .in("token_hash", [tokenHash2, await legacySessionTokenHash(session_token)])
          .gt("expires_at", new Date().toISOString())
          .maybeSingle();
        if (sess) currentUserId = sess.user_id;
      }

      const { data: reviews, error } = await supabase
        .from("product_reviews")
        .select("id, product_id, user_id, rating, comment, is_anonymous, created_at, source, telegram_username, telegram_first_name, images")
        .eq("product_id", product_id)
        .eq("status", "approved")
        .order("created_at", { ascending: false });

      if (error) return json({ error: error.message }, 500);

      const userIds = [...new Set(reviews.filter((r: any) => !r.is_anonymous && r.user_id).map((r: any) => r.user_id))];
      let usernameMap: Record<string, string> = {};

      if (userIds.length > 0) {
        const { data: users } = await supabase
          .from("app_users")
          .select("id, username")
          .in("id", userIds);
        if (users) {
          for (const u of users) {
            usernameMap[u.id] = u.username;
          }
        }
      }

      const formatted = reviews.map((r: any) => {
        let username: string | null = null;
        if (r.is_anonymous) username = null;
        else if (r.source === "telegram") {
          const tg = r.telegram_username ? `@${r.telegram_username}` : (r.telegram_first_name || "Utilisateur Telegram");
          username = `${tg} (Telegram)`;
        } else username = usernameMap[r.user_id] || "Utilisateur";
        const isMine = !!(currentUserId && r.user_id && r.user_id === currentUserId);
        return {
          id: r.id,
          rating: r.rating,
          comment: r.comment,
          is_anonymous: r.is_anonymous,
          username,
          source: r.source,
          created_at: r.created_at,
          is_mine: isMine,
          images: imagesFromRow(r),
        };
      });

      return json({ success: true, reviews: formatted, can_review: !!currentUserId });
    }

    // ADD REVIEW — requires auth
    if (action === "add_review") {
      if (!session_token) return json({ error: "Non authentifié" }, 401);

      // Validate session
      const crypto = globalThis.crypto;
      const tokenHash = await hashSessionToken(session_token);

      const { data: session } = await supabase
        .from("session_tokens")
        .select("user_id, expires_at")
        .in("token_hash", [tokenHash, await legacySessionTokenHash(session_token)])
        .gt("expires_at", new Date().toISOString())
        .maybeSingle();

      if (!session) return json({ error: "Session invalide" }, 401);

      if (!product_id) return json({ error: "product_id requis" }, 400);
      if (!rating || rating < 1 || rating > 5) return json({ error: "Note entre 1 et 5" }, 400);
      if (typeof comment !== "string" || comment.trim().length === 0) return json({ error: "Commentaire requis" }, 400);
      if (comment.trim().length > 1000) return json({ error: "Commentaire trop long (max 1000)" }, 400);

      // Check if user already reviewed this product
      const { data: existing } = await supabase
        .from("product_reviews")
        .select("id")
        .eq("product_id", product_id)
        .eq("user_id", session.user_id)
        .maybeSingle();

      if (existing) return json({ error: "Vous avez déjà laissé un avis sur ce produit" }, 400);

      const { error: insertError } = await supabase
        .from("product_reviews")
        .insert({
          product_id,
          user_id: session.user_id,
          rating: Math.round(rating),
          comment: comment.trim(),
          is_anonymous: !!is_anonymous,
          source: "app",
          status: "pending",
          images: normalizeImagesInput(rawImages),
        });

      if (insertError) return json({ error: insertError.message }, 500);

      // Notify admin via Telegram (fire-and-forget)
      try {
        const { data: prod } = await supabase
          .from("products")
          .select("name")
          .eq("id", product_id)
          .maybeSingle();
        const { data: u } = await supabase
          .from("app_users")
          .select("username")
          .eq("id", session.user_id)
          .maybeSingle();
        const productName = prod?.name ? await decryptAES(prod.name) : "Produit";
        const displayName = is_anonymous ? "Anonyme" : (u?.username || "Utilisateur");
        notifyAdmin(
          supabase,
          "review_created",
          {
            username: displayName,
            product_name: productName,
            product_id,
            rating: Math.round(rating),
            message_preview: comment.trim().slice(0, 200),
          },
          {
            text: "⭐ Voir les avis",
            url: `${SITE_BASE_URL}/?admin=reviews&product=${product_id}`,
          },
        );
      } catch {}

      return json({ success: true });
    }

    // ADD REVIEW VIA TELEGRAM MINI APP — validated by initData signature
    if (action === "add_telegram_review") {
      if (!init_data || typeof init_data !== "string") {
        return json({ error: "init_data Telegram requis" }, 401);
      }
      if (!product_id) return json({ error: "product_id requis" }, 400);
      if (!rating || rating < 1 || rating > 5) return json({ error: "Note entre 1 et 5" }, 400);
      if (typeof comment !== "string" || comment.trim().length === 0)
        return json({ error: "Commentaire requis" }, 400);
      if (comment.trim().length > 1000)
        return json({ error: "Commentaire trop long (max 1000)" }, 400);

      // Load bot tokens to validate the signature (main + backup)
      const { data: cfg } = await supabase
        .from("telegram_config")
        .select("bot_token_encrypted, backup_bot_token_encrypted")
        .eq("id", 1)
        .maybeSingle();

      const tokens: string[] = [];
      try {
        if (cfg?.bot_token_encrypted) tokens.push(await decryptTgToken(cfg.bot_token_encrypted));
      } catch {}
      try {
        if (cfg?.backup_bot_token_encrypted)
          tokens.push(await decryptTgToken(cfg.backup_bot_token_encrypted));
      } catch {}

      if (tokens.length === 0) return json({ error: "Bot Telegram non configuré" }, 500);

      const tgUser = await verifyTelegramInitData(init_data, tokens);
      if (!tgUser) return json({ error: "Signature Telegram invalide" }, 401);

      // Prevent duplicates from same Telegram user on same product
      const { data: existing } = await supabase
        .from("product_reviews")
        .select("id")
        .eq("product_id", product_id)
        .eq("telegram_chat_id", tgUser.id)
        .maybeSingle();
      if (existing) return json({ error: "Vous avez déjà laissé un avis sur ce produit" }, 400);

      const { error: insertError } = await supabase.from("product_reviews").insert({
        product_id,
        user_id: null,
        rating: Math.round(rating),
        comment: comment.trim(),
        is_anonymous: !!is_anonymous,
        source: "telegram",
        status: "pending",
        telegram_chat_id: tgUser.id,
        telegram_username: tgUser.username ?? null,
        telegram_first_name: tgUser.first_name ?? null,
        images: normalizeImagesInput(rawImages),
      });

      if (insertError) return json({ error: insertError.message }, 500);

      // Notify admin
      try {
        const { data: prod } = await supabase
          .from("products")
          .select("name")
          .eq("id", product_id)
          .maybeSingle();
        const productName = prod?.name ? await decryptAES(prod.name) : "Produit";
        const displayName = is_anonymous
          ? "Anonyme"
          : tgUser.username
            ? `@${tgUser.username} (Telegram)`
            : `${tgUser.first_name || "Utilisateur Telegram"} (Telegram)`;
        notifyAdmin(
          supabase,
          "review_created",
          {
            username: displayName,
            product_name: productName,
            product_id,
            rating: Math.round(rating),
            message_preview: comment.trim().slice(0, 200),
          },
          {
            text: "⭐ Voir les avis",
            url: `${SITE_BASE_URL}/?admin=reviews&product=${product_id}`,
          },
        );
      } catch {}

      return json({ success: true });
    }


    if (action === "delete_review") {
      if (!session_token) return json({ error: "Non authentifié" }, 401);

      const crypto = globalThis.crypto;
      const tokenHash = await hashSessionToken(session_token);

      const { data: session } = await supabase
        .from("session_tokens")
        .select("user_id, expires_at")
        .in("token_hash", [tokenHash, await legacySessionTokenHash(session_token)])
        .gt("expires_at", new Date().toISOString())
        .maybeSingle();

      if (!session) return json({ error: "Session invalide" }, 401);

      const reviewId = product_id; // reuse field for review id
      if (!reviewId) return json({ error: "review_id requis" }, 400);

      const { error: delError } = await supabase
        .from("product_reviews")
        .delete()
        .eq("id", reviewId)
        .eq("user_id", session.user_id);

      if (delError) return json({ error: delError.message }, 500);

      return json({ success: true });
    }

    // ADMIN: LIST ALL REVIEWS
    if (action === "admin_list_reviews") {
      if (!session_token) return json({ error: "Non authentifié" }, 401);

      const tokenHash = await hashSessionToken(session_token);

      const { data: sess } = await supabase
        .from("session_tokens")
        .select("user_id, expires_at")
        .in("token_hash", [tokenHash, await legacySessionTokenHash(session_token)])
        .gt("expires_at", new Date().toISOString())
        .maybeSingle();
      if (!sess) return json({ error: "Session invalide" }, 401);

      const { data: admin } = await supabase
        .from("app_users")
        .select("grade")
        .eq("id", sess.user_id)
        .maybeSingle();
      if (!admin || (admin.grade !== "Admin"))
        return json({ error: "Accès refusé" }, 403);

      const { data: reviews, error } = await supabase
        .from("product_reviews")
        .select("id, product_id, user_id, rating, comment, is_anonymous, created_at, source, status, telegram_chat_id, telegram_username, telegram_first_name, images")
        .order("status", { ascending: true }) // pending first (alphabetical: pending < approved)
        .order("created_at", { ascending: false });
      if (error) return json({ error: error.message }, 500);

      const productIds = [...new Set(reviews.map((r: any) => r.product_id))];
      let productMap: Record<string, { name: string; image_url: string | null }> = {};
      if (productIds.length > 0) {
        const { data: products } = await supabase.from("products").select("id, name, image_url").in("id", productIds);
        if (products) {
          for (const p of products) {
            productMap[p.id] = { name: await decryptAES(p.name), image_url: p.image_url };
          }
        }
      }

      const userIds = [...new Set(reviews.filter((r: any) => r.user_id).map((r: any) => r.user_id))];
      let usernameMap: Record<string, string> = {};
      if (userIds.length > 0) {
        const { data: users } = await supabase.from("app_users").select("id, username").in("id", userIds);
        if (users) for (const u of users) usernameMap[u.id] = u.username;
      }

      const formatted = reviews.map((r: any) => {
        let username = "Inconnu";
        if (r.source === "telegram") {
          const tg = r.telegram_username ? `@${r.telegram_username}` : (r.telegram_first_name || "Utilisateur Telegram");
          username = tg;
        } else if (r.user_id) {
          username = usernameMap[r.user_id] || "Inconnu";
        }
        return {
          id: r.id,
          rating: r.rating,
          comment: r.comment,
          is_anonymous: r.is_anonymous,
          username,
          source: r.source,
          status: r.status,
          telegram_chat_id: r.telegram_chat_id ? String(r.telegram_chat_id) : null,
          telegram_username: r.telegram_username,
          created_at: r.created_at,
          product_name: productMap[r.product_id]?.name || "Produit",
          product_image: productMap[r.product_id]?.image_url || null,
          images: imagesFromRow(r),
        };
      });

      return json({ success: true, reviews: formatted });
    }

    // ADMIN: APPROVE A REVIEW (set status='approved')
    if (action === "admin_approve_review") {
      if (!session_token) return json({ error: "Non authentifié" }, 401);
      const rid = review_id || product_id;
      if (!rid) return json({ error: "review_id requis" }, 400);

      const tokenHash = await hashSessionToken(session_token);

      const { data: sess } = await supabase
        .from("session_tokens")
        .select("user_id, expires_at")
        .in("token_hash", [tokenHash, await legacySessionTokenHash(session_token)])
        .gt("expires_at", new Date().toISOString())
        .maybeSingle();
      if (!sess) return json({ error: "Session invalide" }, 401);

      const { data: admin } = await supabase
        .from("app_users")
        .select("grade")
        .eq("id", sess.user_id)
        .maybeSingle();
      if (!admin || admin.grade !== "Admin")
        return json({ error: "Accès refusé" }, 403);

      const { error: updErr } = await supabase
        .from("product_reviews")
        .update({ status: "approved" })
        .eq("id", rid);

      if (updErr) return json({ error: updErr.message }, 500);
      return json({ success: true });
    }

    // ADMIN: DELETE ANY REVIEW
    if (action === "admin_delete_review") {
      if (!session_token) return json({ error: "Non authentifié" }, 401);

      const rid = review_id || product_id;
      if (!rid) return json({ error: "review_id requis" }, 400);

      const tokenHash = await hashSessionToken(session_token);

      const { data: sess } = await supabase
        .from("session_tokens")
        .select("user_id, expires_at")
        .in("token_hash", [tokenHash, await legacySessionTokenHash(session_token)])
        .gt("expires_at", new Date().toISOString())
        .maybeSingle();
      if (!sess) return json({ error: "Session invalide" }, 401);

      const { data: admin } = await supabase
        .from("app_users")
        .select("grade")
        .eq("id", sess.user_id)
        .maybeSingle();
      if (!admin || admin.grade !== "Admin")
        return json({ error: "Accès refusé" }, 403);

      const { error: delError } = await supabase
        .from("product_reviews")
        .delete()
        .eq("id", rid);

      if (delError) return json({ error: delError.message }, 500);

      return json({ success: true });
    }

    return json({ error: "Action inconnue" }, 400);
  } catch (e) {
    return json({ error: "Erreur serveur" }, 500);
  }
});
