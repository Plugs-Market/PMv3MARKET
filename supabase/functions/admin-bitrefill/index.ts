import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { hashSessionToken, legacySessionTokenHash } from "../_shared/session-crypto.ts";
import { getApiToken } from "../_shared/api-credentials.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const BITREFILL_BASE = "https://api.bitrefill.com/v2";

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

/* ---------- AES (same scheme as admin-shop) ---------- */
function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
  return out;
}
function bytesToBase64(b: Uint8Array): string {
  let s = "";
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return btoa(s);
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
  _cachedKey = await crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["encrypt", "decrypt"]);
  return _cachedKey;
}
async function encryptAES(plaintext: string): Promise<string> {
  const key = await getAESKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(plaintext);
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoded);
  return bytesToBase64(iv) + ":" + bytesToBase64(new Uint8Array(ciphertext));
}

/* ---------- Auth ---------- */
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
  if (!user || user.grade !== "Admin") return null;
  return user;
}

/* ---------- Bitrefill HTTP ---------- */
async function authHeaders(): Promise<Record<string, string> | null> {
  const key = await getApiToken("bitrefill");
  if (!key) return null;
  // Support both Personal (Bearer) and Business ("id:secret" → Basic)
  if (key.includes(":") && !key.startsWith("sk_")) {
    return { Authorization: "Basic " + btoa(key) };
  }
  return { Authorization: `Bearer ${key}` };
}

async function brFetch(path: string, init: RequestInit = {}): Promise<{ ok: boolean; status: number; body: any }> {
  const h = await authHeaders();
  if (!h) return { ok: false, status: 401, body: { error: "BITREFILL_API_KEY non configurée" } };
  const res = await fetch(`${BITREFILL_BASE}${path}`, {
    ...init,
    headers: {
      ...h,
      "Content-Type": "application/json",
      ...(init.headers || {}),
    },
  });
  let body: any = null;
  try { body = await res.json(); } catch { body = null; }
  return { ok: res.ok, status: res.status, body };
}

/* ---------- Currency conversion (Bitrefill account currency → EUR) ---------- */
let _accountCurrency: string | null = null;
async function getAccountCurrency(): Promise<string> {
  if (_accountCurrency) return _accountCurrency;
  const r = await brFetch("/accounts/balance");
  const cur = (r.body?.data?.currency || r.body?.currency || "BTC").toString().toUpperCase();
  _accountCurrency = cur;
  return cur;
}

const _rateCache: Record<string, { rate: number; at: number }> = {};
async function getEurRate(from: string): Promise<number> {
  const key = from.toUpperCase();
  if (key === "EUR") return 1;
  const cached = _rateCache[key];
  if (cached && Date.now() - cached.at < 5 * 60 * 1000) return cached.rate;

  let rate = 0;
  try {
    if (key === "BTC") {
      const res = await fetch("https://api.coinbase.com/v2/prices/BTC-EUR/spot");
      const j = await res.json();
      rate = Number(j?.data?.amount || 0);
    } else {
      // Fiat conversion via Frankfurter (ECB rates, free, no key)
      const res = await fetch(`https://api.frankfurter.app/latest?from=${encodeURIComponent(key)}&to=EUR`);
      const j = await res.json();
      rate = Number(j?.rates?.EUR || 0);
    }
  } catch (e) {
    console.error("[admin-bitrefill] rate fetch failed", key, e);
  }
  if (!rate || !isFinite(rate)) {
    // Fallback approximations (very rough — better than 0)
    const fallback: Record<string, number> = { BTC: 90000, USD: 0.92, GBP: 1.17 };
    rate = fallback[key] || 1;
  }
  _rateCache[key] = { rate, at: Date.now() };
  return rate;
}

/**
 * Convertit un prix Bitrefill (renvoyé dans la devise du compte) en EUR.
 * - EUR : prix tel quel
 * - BTC : montant supposé en satoshis (entiers) → BTC → EUR
 * - autres fiat : prix * taux/EUR
 */
async function convertToEur(amount: number, accountCurrency: string): Promise<number> {
  const cur = (accountCurrency || "BTC").toUpperCase();
  if (!amount || !isFinite(amount)) return 0;
  if (cur === "EUR") return amount;
  const rate = await getEurRate(cur);
  if (cur === "BTC") {
    // Bitrefill renvoie le prix BTC en satoshis (entiers)
    const btc = amount / 1e8;
    return Math.round(btc * rate * 100) / 100;
  }
  return Math.round(amount * rate * 100) / 100;
}

/* ---------- Image helpers ---------- */
function bitrefillImageUrl(raw: any): string | null {
  if (!raw || typeof raw !== "string") return null;
  if (raw.startsWith("http://") || raw.startsWith("https://")) return raw;
  if (raw.startsWith("//")) return "https:" + raw;
  // Bitrefill returns a Cloudinary slug (e.g. "esim-regional-europe")
  const slug = raw.replace(/^\/+/, "").replace(/\.(png|jpg|jpeg|webp)$/i, "");
  return `https://www.bitrefill.com/content/cn/q_auto,f_auto,c_thumb,h_320,w_320/v1/${slug}.png`;
}
function enrichImages(p: any) {
  if (!p) return p;
  const url = bitrefillImageUrl(p.image) || bitrefillImageUrl(p.images?.[0]);
  if (url) {
    p.image = url;
    p.image_url = url;
    p.images = [url, ...(Array.isArray(p.images) ? p.images.slice(1) : [])];
  }
  return p;
}

/* ---------- Handler ---------- */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const body = await req.json();
    const { action, session_token } = body;

    const admin = await validateAdmin(supabase, session_token || null);
    if (!admin) return json({ error: "Accès refusé" }, 403);

    /* ---- ping & balance ---- */
    if (action === "ping") {
      const configured = !!Deno.env.get("BITREFILL_API_KEY");
      if (!configured) return json({ success: true, configured: false });
      const ping = await brFetch("/ping");
      if (!ping.ok) return json({ success: true, configured: true, connected: false, error: ping.body?.error || `HTTP ${ping.status}` });
      const bal = await brFetch("/accounts/balance");
      return json({
        success: true,
        configured: true,
        connected: true,
        balance: bal.ok ? bal.body?.data ?? null : null,
      });
    }

    /* ---- search ---- */
    if (action === "search") {
      const q = (body.q || "").toString().trim();
      const country = (body.country || "").toString().trim();
      const limit = Math.min(Number(body.limit) || 30, 60);
      const skip = Math.max(0, Number(body.skip) || 0);
      const params = new URLSearchParams();
      if (q) params.set("q", q);
      if (country) params.set("country", country);
      params.set("limit", String(limit));
      if (skip > 0) params.set("skip", String(skip));
      const r = await brFetch(`/products/search?${params.toString()}`);
      if (!r.ok) return json({ error: r.body?.error || `Bitrefill ${r.status}` }, r.status || 502);
      const list = r.body?.data ?? r.body ?? [];
      const arr = Array.isArray(list) ? list : [];
      arr.forEach(enrichImages);
      return json({ success: true, products: arr, skip, limit });
    }


    /* ---- product detail ---- */
    if (action === "product_detail") {
      const id = (body.id || "").toString().trim();
      if (!id) return json({ error: "id requis" }, 400);
      const r = await brFetch(`/products/${encodeURIComponent(id)}`);
      if (!r.ok) return json({ error: r.body?.error || `Bitrefill ${r.status}` }, r.status || 502);
      const product = enrichImages(r.body?.data ?? r.body);
      // Enrichir chaque package avec price_eur (converti depuis la devise du compte)
      if (product?.packages?.length) {
        const accountCur = await getAccountCurrency();
        for (const p of product.packages) {
          const raw = Number(p.price ?? 0);
          p.price_eur = await convertToEur(raw, accountCur);
        }
        product._account_currency = accountCur;
      }
      return json({ success: true, product });
    }

    /* ---- import product (1+ packages → variants) ---- */
    if (action === "import_product") {
      const productId = (body.product_id || "").toString().trim();
      // Accept either package_ids (array, preferred) or legacy single package_id
      let packageIds: string[] = Array.isArray(body.package_ids)
        ? body.package_ids.map((x: any) => String(x))
        : (body.package_id ? [String(body.package_id)] : []);
      packageIds = Array.from(new Set(packageIds.filter(Boolean)));
      const categoryId = body.category_id ?? null;
      const subcategoryId = body.subcategory_id ?? null;
      const markupPercent = Number(body.markup_percent) || 0;
      if (!productId || packageIds.length === 0) {
        return json({ error: "product_id et au moins un package requis" }, 400);
      }

      // Fetch fresh detail
      const r = await brFetch(`/products/${encodeURIComponent(productId)}`);
      if (!r.ok) return json({ error: r.body?.error || `Bitrefill ${r.status}` }, r.status || 502);
      const product = enrichImages(r.body?.data ?? r.body);

      const pkgs = (product?.packages || []).filter((p: any) =>
        packageIds.includes(String(p.id)) || packageIds.includes(String(p.value)),
      );
      if (pkgs.length === 0) return json({ error: "Packages introuvables" }, 400);

      const accountCur = await getAccountCurrency();
      // compute final price per package
      const priced: { pkg: any; baseEur: number; finalEur: number; label: string }[] = [];
      for (const p of pkgs) {
        const baseEur = await convertToEur(Number(p.price ?? 0), accountCur);
        const finalEur = Math.round(baseEur * (1 + markupPercent / 100) * 100) / 100;
        const label = `${p.value ?? ""}${p.currency ? " " + p.currency : (product.currency ? " " + product.currency : "")}`.trim() || String(p.id);
        priced.push({ pkg: p, baseEur, finalEur, label });
      }
      priced.sort((a, b) => a.finalEur - b.finalEur);

      const primary = priced[0];
      const productName = product.name;
      const description = (product.description || product.redemption?.instructions || product.disclaimer || "").toString().slice(0, 4000);
      const encName = await encryptAES(productName);
      const encDesc = description ? await encryptAES(description) : null;
      const image = product.image || product.images?.[0] || null;

      const { data: maxOrder } = await supabase
        .from("products").select("sort_order")
        .order("sort_order", { ascending: false }).limit(1).maybeSingle();

      // variant_packages map: label → package_id (used at fulfill time)
      const variantPackages: Record<string, string> = {};
      for (const it of priced) variantPackages[it.label] = String(it.pkg.id ?? it.pkg.value);

      const { data: newProd, error } = await supabase.from("products").insert({
        name: encName,
        description: encDesc,
        price: primary.finalEur,
        image_url: image,
        image_urls: image ? [image] : [],
        image_group_ids: image ? [""] : [],
        video_urls: [],
        video_group_ids: [],
        product_type: "DIGITAL",
        is_pinned: false,
        stats_public: false,
        sort_order: (maxOrder?.sort_order ?? 0) + 1,
        bitrefill_product_id: productId,
        bitrefill_package_id: String(primary.pkg.id ?? primary.pkg.value),
        bitrefill_currency: primary.pkg.currency || product.currency || null,
        bitrefill_country: product.country_code || product.country || null,
        bitrefill_meta: {
          name: productName,
          value: primary.pkg.value,
          base_price_eur: primary.baseEur,
          markup_percent: markupPercent,
          redemption_methods: product.redemption_methods || null,
          country: product.country || product.country_code || null,
          variant_packages: variantPackages,
          snapshot_at: new Date().toISOString(),
        },
      }).select("id").single();
      if (error) return json({ error: error.message }, 500);

      // Create a variant group + variants when more than one package
      if (priced.length > 1) {
        const { data: group, error: gErr } = await supabase.from("product_variant_groups").insert({
          product_id: newProd.id,
          name: "Montant",
          sort_order: 0,
        }).select("id").single();
        if (gErr) return json({ error: gErr.message }, 500);

        const variantsPayload = priced.map((it, idx) => ({
          product_id: newProd.id,
          group_id: group.id,
          label: it.label,
          price: it.finalEur,
          sort_order: idx,
        }));
        const { error: vErr } = await supabase.from("product_variants").insert(variantsPayload);
        if (vErr) return json({ error: vErr.message }, 500);
      }

      if (categoryId) {
        await supabase.from("product_categories").insert({ product_id: newProd.id, category_id: categoryId });
      }
      if (subcategoryId) {
        await supabase.from("product_subcategories").insert({ product_id: newProd.id, subcategory_id: subcategoryId });
      }

      return json({
        success: true,
        id: newProd.id,
        name: productName,
        variants: priced.length,
        price_from: primary.finalEur,
      });
    }

    /* ---- list imported ---- */
    if (action === "list_imported") {
      const { data, error } = await supabase
        .from("products")
        .select("id, price, image_url, bitrefill_product_id, bitrefill_package_id, bitrefill_currency, bitrefill_country, bitrefill_meta, created_at")
        .not("bitrefill_product_id", "is", null)
        .order("created_at", { ascending: false });
      if (error) return json({ error: error.message }, 500);
      return json({ success: true, products: data || [] });
    }

    /* ---- sync (refresh price + variants) ---- */
    if (action === "sync_product") {
      const id = body.id;
      if (!id) return json({ error: "id requis" }, 400);
      const { data: prod, error: pErr } = await supabase
        .from("products")
        .select("id, bitrefill_product_id, bitrefill_package_id, bitrefill_meta")
        .eq("id", id).maybeSingle();
      if (pErr || !prod?.bitrefill_product_id) return json({ error: "Produit Bitrefill introuvable" }, 404);

      const r = await brFetch(`/products/${encodeURIComponent(prod.bitrefill_product_id)}`);
      if (!r.ok) return json({ error: r.body?.error || `Bitrefill ${r.status}` }, r.status || 502);
      const remote = r.body?.data ?? r.body;
      const remotePkgs: any[] = remote?.packages || [];
      const findPkg = (pkgId: string) =>
        remotePkgs.find((p: any) => String(p.id) === String(pkgId) || String(p.value) === String(pkgId));

      const accountCur = await getAccountCurrency();
      const meta: any = prod.bitrefill_meta || {};
      const markup = Number(meta.markup_percent || 0);
      const variantPackages: Record<string, string> = meta.variant_packages || {};

      // Refresh associated variants
      const { data: variants } = await supabase
        .from("product_variants")
        .select("id, label")
        .eq("product_id", id);

      const updatedVariants: { label: string; price: number }[] = [];
      if (variants && variants.length > 0) {
        for (const v of variants) {
          const pkgId = variantPackages[v.label];
          const pkg = pkgId ? findPkg(pkgId) : null;
          if (!pkg) continue;
          const baseEur = await convertToEur(Number(pkg.price ?? 0), accountCur);
          const finalEur = Math.round(baseEur * (1 + markup / 100) * 100) / 100;
          await supabase.from("product_variants").update({ price: finalEur }).eq("id", v.id);
          updatedVariants.push({ label: v.label, price: finalEur });
        }
      }

      const primaryPkg = findPkg(prod.bitrefill_package_id || "") || remotePkgs[0];
      if (!primaryPkg) return json({ error: "Package introuvable côté Bitrefill" }, 404);
      const priceEur = await convertToEur(Number(primaryPkg.price ?? 0), accountCur);
      let finalPrice = Math.round(priceEur * (1 + markup / 100) * 100) / 100;
      if (updatedVariants.length > 0) {
        finalPrice = Math.min(...updatedVariants.map((v) => v.price));
      }

      await supabase.from("products").update({
        price: finalPrice,
        bitrefill_meta: {
          ...meta,
          base_price_eur: priceEur,
          snapshot_at: new Date().toISOString(),
        },
      }).eq("id", id);
      return json({ success: true, price: finalPrice, variants_updated: updatedVariants.length });
    }

    /* ---- update_variants (edit packages of an imported product) ---- */
    if (action === "update_variants") {
      const id = body.id;
      let packageIds: string[] = Array.isArray(body.package_ids)
        ? body.package_ids.map((x: any) => String(x)) : [];
      packageIds = Array.from(new Set(packageIds.filter(Boolean)));
      const markupOverride = body.markup_percent !== undefined && body.markup_percent !== null
        ? Number(body.markup_percent) : null;
      if (!id || packageIds.length === 0) {
        return json({ error: "id et au moins un package requis" }, 400);
      }

      const { data: prod, error: pErr } = await supabase
        .from("products")
        .select("id, bitrefill_product_id, bitrefill_meta")
        .eq("id", id).maybeSingle();
      if (pErr || !prod?.bitrefill_product_id) return json({ error: "Produit Bitrefill introuvable" }, 404);

      const r = await brFetch(`/products/${encodeURIComponent(prod.bitrefill_product_id)}`);
      if (!r.ok) return json({ error: r.body?.error || `Bitrefill ${r.status}` }, r.status || 502);
      const product = enrichImages(r.body?.data ?? r.body);
      const pkgs = (product?.packages || []).filter((p: any) =>
        packageIds.includes(String(p.id)) || packageIds.includes(String(p.value)),
      );
      if (pkgs.length === 0) return json({ error: "Packages introuvables" }, 400);

      const meta: any = prod.bitrefill_meta || {};
      const markup = markupOverride !== null ? markupOverride : Number(meta.markup_percent || 0);
      const accountCur = await getAccountCurrency();
      const priced: { pkg: any; baseEur: number; finalEur: number; label: string }[] = [];
      for (const p of pkgs) {
        const baseEur = await convertToEur(Number(p.price ?? 0), accountCur);
        const finalEur = Math.round(baseEur * (1 + markup / 100) * 100) / 100;
        const label = `${p.value ?? ""}${p.currency ? " " + p.currency : (product.currency ? " " + product.currency : "")}`.trim() || String(p.id);
        priced.push({ pkg: p, baseEur, finalEur, label });
      }
      priced.sort((a, b) => a.finalEur - b.finalEur);

      const variantPackages: Record<string, string> = {};
      for (const it of priced) variantPackages[it.label] = String(it.pkg.id ?? it.pkg.value);

      // Wipe existing variants/groups and recreate
      await supabase.from("product_variants").delete().eq("product_id", id);
      await supabase.from("product_variant_groups").delete().eq("product_id", id);

      if (priced.length > 1) {
        const { data: group, error: gErr } = await supabase.from("product_variant_groups").insert({
          product_id: id, name: "Montant", sort_order: 0,
        }).select("id").single();
        if (gErr) return json({ error: gErr.message }, 500);
        const variantsPayload = priced.map((it, idx) => ({
          product_id: id,
          group_id: group.id,
          label: it.label,
          price: it.finalEur,
          sort_order: idx,
        }));
        const { error: vErr } = await supabase.from("product_variants").insert(variantsPayload);
        if (vErr) return json({ error: vErr.message }, 500);
      }

      const primary = priced[0];
      await supabase.from("products").update({
        price: primary.finalEur,
        bitrefill_package_id: String(primary.pkg.id ?? primary.pkg.value),
        bitrefill_currency: primary.pkg.currency || product.currency || null,
        bitrefill_meta: {
          ...meta,
          value: primary.pkg.value,
          base_price_eur: primary.baseEur,
          markup_percent: markup,
          variant_packages: variantPackages,
          snapshot_at: new Date().toISOString(),
        },
      }).eq("id", id);

      return json({ success: true, variants: priced.length, price_from: primary.finalEur });
    }

    /* ---- unlink ---- */
    if (action === "unlink_product") {
      const id = body.id;
      if (!id) return json({ error: "id requis" }, 400);
      await supabase.from("products").update({
        bitrefill_product_id: null,
        bitrefill_package_id: null,
        bitrefill_currency: null,
        bitrefill_country: null,
        bitrefill_meta: null,
      }).eq("id", id);
      return json({ success: true });
    }

    /* ---- fulfill_order (manual retry) ---- */
    if (action === "fulfill_order") {
      const orderId = body.order_id;
      if (!orderId) return json({ error: "order_id requis" }, 400);
      const repostDelivered = body.repost_delivered === true;
      const url = Deno.env.get("SUPABASE_URL")!;
      const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
      const res = await fetch(`${url}/functions/v1/bitrefill-fulfill`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": `Bearer ${key}` },
        body: JSON.stringify({ order_id: orderId, repost_delivered: repostDelivered }),
      });
      const data = await res.json().catch(() => ({}));
      return json(data, res.status);
    }

    return json({ error: "Action inconnue" }, 400);
  } catch (e) {
    console.error("[admin-bitrefill] error:", e);
    return json({ error: (e as Error).message || "Erreur serveur" }, 500);
  }
});
