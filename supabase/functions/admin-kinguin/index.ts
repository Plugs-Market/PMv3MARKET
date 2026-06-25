import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { hashSessionToken, legacySessionTokenHash } from "../_shared/session-crypto.ts";
import { encryptAES, decryptAES } from "../_shared/aes.ts";
import { getApiToken } from "../_shared/api-credentials.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const KINGUIN_BASE = "https://gateway.kinguin.net";

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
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

/* ---------- Kinguin HTTP ---------- */
async function authHeaders(): Promise<Record<string, string> | null> {
  const key = await getApiToken("kinguin");
  if (!key) return null;
  return { "X-Api-Key": key };
}

async function kgFetch(path: string, init: RequestInit = {}): Promise<{ ok: boolean; status: number; body: any }> {
  const h = await authHeaders();
  if (!h) return { ok: false, status: 401, body: { error: "KINGUIN_API_KEY non configurée" } };
  const res = await fetch(`${KINGUIN_BASE}${path}`, {
    ...init,
    headers: { ...h, "Content-Type": "application/json", ...(init.headers || {}) },
  });
  let body: any = null;
  try { body = await res.json(); } catch { body = null; }
  return { ok: res.ok, status: res.status, body };
}

/* ---------- Image helpers ---------- */
function pickImage(p: any): string | null {
  const imgs = p?.images;
  if (imgs && typeof imgs === "object" && !Array.isArray(imgs)) {
    return (
      imgs?.cover?.url ||
      imgs?.cover?.thumbnail ||
      imgs?.screenshots?.[0]?.url ||
      imgs?.screenshots?.[0]?.thumbnail ||
      null
    );
  }
  if (Array.isArray(imgs) && imgs.length) {
    const first = imgs[0];
    if (typeof first === "string") return first;
    return first?.url || first?.thumbnail || null;
  }
  return p?.coverImage || p?.image || null;
}
function pickImages(p: any): string[] {
  const out: string[] = [];
  const imgs = p?.images;
  if (imgs && typeof imgs === "object" && !Array.isArray(imgs)) {
    if (imgs?.cover?.url) out.push(imgs.cover.url);
    for (const s of imgs?.screenshots || []) {
      if (s?.url) out.push(s.url);
    }
  } else if (Array.isArray(imgs)) {
    for (const i of imgs) {
      if (typeof i === "string") out.push(i);
      else if (i?.url) out.push(i.url);
    }
  }
  return Array.from(new Set(out));
}
function kinguinUrl(id: string | number): string {
  return `https://www.kinguin.net/category/${id}`;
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
      const configured = !!Deno.env.get("KINGUIN_API_KEY");
      if (!configured) return json({ success: true, configured: false });
      // Kinguin n'expose pas d'endpoint /account public — on teste via /products?limit=1
      const acc = await kgFetch("/esa/api/v1/products?limit=1");
      if (!acc.ok) {
        return json({ success: true, configured: true, connected: false, error: acc.body?.message || acc.body?.error || `HTTP ${acc.status}` });
      }
      return json({
        success: true,
        configured: true,
        connected: true,
        balance: null,
      });
    }

    /* ---- search ---- */
    if (action === "search") {
      const q = (body.q || "").toString().trim();
      const limit = Math.min(Number(body.limit) || 30, 60);
      const params = new URLSearchParams();

      // Détection ID Kinguin direct (numérique pur, ID explicite, ou URL kinguin.net)
      // Permet de retrouver les produits Top-Up / Gift-Card / Prepaid que la recherche
      // texte (`name=`) de l'API ESA ne référence pas.
      let directId: string | null = (body.kinguin_id ? String(body.kinguin_id).trim() : "") || null;
      if (!directId && q) {
        if (/^\d{2,}$/.test(q)) directId = q;
        else {
          const m = q.match(/kinguin\.net\/[^?#]*?\/(?:category|product)\/(\d+)/i)
                 || q.match(/[?&](?:productId|kinguinId|id)=(\d+)/i);
          if (m) directId = m[1];
        }
      }

      if (directId) {
        // Recherche par ID direct (les produits non-jeux ne remontent que par cette voie)
        params.set("kinguinId", directId);
      } else if (q) {
        params.set("name", q);
      }
      params.set("page", String(Math.max(1, Number(body.page) || 1)));
      params.set("limit", String(limit));
      // Filtres optionnels (ignorés si recherche par ID direct)
      if (!directId) {
        if (body.genre) params.set("genre", String(body.genre));
        if (body.platform) params.set("platform", String(body.platform));
        if (body.region) params.set("regionalLimitations", String(body.region));
        if (body.price_from != null && body.price_from !== "") params.set("priceFrom", String(body.price_from));
        if (body.price_to != null && body.price_to !== "") params.set("priceTo", String(body.price_to));
        if (body.hide_unavailable) params.set("hideUnavailable", "1");
        // Tri
        const sortBy = (body.sort_by || "bestseller").toString();
        params.set("sortBy", sortBy);
        if (body.sort_type) params.set("sortType", String(body.sort_type));
      }
      const r = await kgFetch(`/esa/api/v1/products?${params.toString()}`);
      console.log("[admin-kinguin] search", { directId, q, status: r.status, count: (r.body?.results || []).length });
      if (!r.ok) return json({ error: r.body?.message || r.body?.error || `Kinguin ${r.status}` }, r.status || 502);
      let list = r.body?.results || r.body?.products || r.body?.data || [];
      let arr = Array.isArray(list) ? list : [];
      const debug: any = { directId, primary_status: r.status, primary_count: arr.length, attempts: [] };

      // Fallback : si recherche par ID directe ne retourne rien via le filtre
      // `?kinguinId=`, on tente une cascade d'endpoints (couvre Top-Up, Gift Cards,
      // abonnements et autres produits non indexés par /products?).
      if (directId && arr.length === 0) {
        const tries = [
          `/esa/api/v1/products/${encodeURIComponent(directId)}`,
          `/esa/api/v2/products/${encodeURIComponent(directId)}`,
          `/esa/api/v1/products?productId=${encodeURIComponent(directId)}&limit=5`,
          `/esa/api/v1/products?kinguinId=${encodeURIComponent(directId)}&hideUnavailable=0&limit=5`,
        ];
        for (const path of tries) {
          const d = await kgFetch(path);
          debug.attempts.push({ path, status: d.status, msg: d.body?.message || d.body?.error || null });
          console.log("[admin-kinguin] fallback", path, "→", d.status);
          if (d.ok && d.body) {
            const body = d.body;
            const items = Array.isArray(body) ? body : (body.results ?? body.data ?? [body]);
            const found = items.filter((x: any) => x && (x.kinguinId || x.productId || x.id));
            if (found.length > 0) { arr = found; break; }
          }
        }
      }

      const payload: any = {
        success: true,
        total: r.body?.item_count ?? arr.length,
        products: arr.map((p: any) => {
          const id = p.kinguinId || p.productId || p.id;
          return {
            id,
            name: p.name || p.title,
            image: pickImage(p),
            price: Number(p.price ?? p.cheapestOfferId?.price ?? 0),
            qty: p.qty ?? p.totalQty,
            platform: p.platform || p.platformName,
            regionalLimitations: p.regionalLimitations || p.region,
            genres: p.genres || [],
            releaseDate: p.releaseDate,
            url: kinguinUrl(id),
          };
        }),
      };
      if (directId && arr.length === 0) {
        payload.debug = debug;
        payload.hint = `L'ID ${directId} est introuvable via l'API ESA Kinguin (tous les endpoints ont répondu vide). Causes probables : produit hors du catalogue accessible à votre clé API (ex: offre marketplace tiers comme RPGStash), produit retiré, ou ID issu d'une URL "category/" qui ne correspond pas à un kinguinId ESA. Vérifiez l'ID directement dans le merchant panel Kinguin.`;
      }
      return json(payload);
    }

    /* ---- product detail ---- */
    if (action === "product_detail") {
      const id = (body.id || "").toString().trim();
      if (!id) return json({ error: "id requis" }, 400);
      const r = await kgFetch(`/esa/api/v1/products/${encodeURIComponent(id)}`);
      if (!r.ok) return json({ error: r.body?.message || r.body?.error || `Kinguin ${r.status}` }, r.status || 502);
      const p = r.body || {};
      const pid = p.kinguinId || p.productId || id;
      const product = {
        id: pid,
        name: p.name || p.title,
        description: p.description || p.shortDescription || "",
        image: pickImage(p),
        images: pickImages(p),
        price: Number(p.price ?? 0),
        qty: p.qty ?? p.totalQty,
        platform: p.platform || p.platformName,
        regionalLimitations: p.regionalLimitations || p.region,
        releaseDate: p.releaseDate,
        developers: p.developers,
        publishers: p.publishers,
        genres: p.genres,
        languages: p.languages,
        steam: p.steam,
        offers: p.offers || [],
        url: kinguinUrl(pid),
      };
      return json({ success: true, product });
    }

    /* ---- import product ---- */
    if (action === "import_product") {
      const productId = (body.product_id || "").toString().trim();
      const categoryId = body.category_id ?? null;
      const subcategoryId = body.subcategory_id ?? null;
      const markupPercent = Number(body.markup_percent) || 0;
      if (!productId) return json({ error: "product_id requis" }, 400);

      const r = await kgFetch(`/esa/api/v1/products/${encodeURIComponent(productId)}`);
      if (!r.ok) return json({ error: r.body?.message || r.body?.error || `Kinguin ${r.status}` }, r.status || 502);
      const p = r.body || {};

      const basePrice = Number(p.price ?? 0);
      if (!basePrice) return json({ error: "Prix Kinguin indisponible" }, 400);
      const finalPrice = Math.round(basePrice * (1 + markupPercent / 100) * 100) / 100;

      const productName = p.name || p.title || `Kinguin ${productId}`;
      const description = (p.description || p.shortDescription || "").toString().slice(0, 4000);
      const encName = await encryptAES(productName);
      const encDesc = description ? await encryptAES(description) : null;
      const image = pickImage(p);
      const allImages = pickImages(p);
      const imageList = allImages.length ? allImages : (image ? [image] : []);

      const { data: maxOrder } = await supabase
        .from("products").select("sort_order")
        .order("sort_order", { ascending: false }).limit(1).maybeSingle();

      const { data: newProd, error } = await supabase.from("products").insert({
        name: encName,
        description: encDesc,
        price: finalPrice,
        image_url: image,
        image_urls: imageList,
        image_group_ids: imageList.map(() => ""),
        video_urls: [],
        video_group_ids: [],
        product_type: "DIGITAL",
        is_pinned: false,
        stats_public: false,
        sort_order: (maxOrder?.sort_order ?? 0) + 1,
        kinguin_product_id: String(productId),
        kinguin_meta: {
          name: productName,
          base_price_eur: basePrice,
          markup_percent: markupPercent,
          platform: p.platform || p.platformName || null,
          region: p.regionalLimitations || p.region || null,
          steam_app_id: p.steam?.steamAppId || p.steamAppId || null,
          url: kinguinUrl(productId),
          snapshot_at: new Date().toISOString(),
        },
      }).select("id").single();
      if (error) return json({ error: error.message }, 500);

      if (categoryId) {
        await supabase.from("product_categories").insert({ product_id: newProd.id, category_id: categoryId });
      }
      if (subcategoryId) {
        await supabase.from("product_subcategories").insert({ product_id: newProd.id, subcategory_id: subcategoryId });
      }

      return json({ success: true, id: newProd.id, name: productName, price: finalPrice });
    }

    /* ---- list imported ---- */
    if (action === "list_imported") {
      const { data, error } = await supabase
        .from("products")
        .select("id, price, image_url, kinguin_product_id, kinguin_meta, created_at")
        .not("kinguin_product_id", "is", null)
        .order("created_at", { ascending: false });
      if (error) return json({ error: error.message }, 500);
      return json({ success: true, products: data || [] });
    }

    /* ---- sync (refresh price) ---- */
    if (action === "sync_product") {
      const id = body.id;
      if (!id) return json({ error: "id requis" }, 400);
      const { data: prod, error: pErr } = await supabase
        .from("products")
        .select("id, kinguin_product_id, kinguin_meta")
        .eq("id", id).maybeSingle();
      if (pErr || !prod?.kinguin_product_id) return json({ error: "Produit Kinguin introuvable" }, 404);

      const r = await kgFetch(`/esa/api/v1/products/${encodeURIComponent(prod.kinguin_product_id)}`);
      if (!r.ok) return json({ error: r.body?.message || `Kinguin ${r.status}` }, r.status || 502);
      const p = r.body || {};
      const meta: any = prod.kinguin_meta || {};
      const markup = Number(meta.markup_percent || 0);
      const basePrice = Number(p.price ?? 0);
      if (!basePrice) return json({ error: "Prix Kinguin indisponible" }, 400);
      const finalPrice = Math.round(basePrice * (1 + markup / 100) * 100) / 100;

      await supabase.from("products").update({
        price: finalPrice,
        kinguin_meta: {
          ...meta,
          base_price_eur: basePrice,
          snapshot_at: new Date().toISOString(),
        },
      }).eq("id", id);
      return json({ success: true, price: finalPrice });
    }

    /* ---- update markup ---- */
    if (action === "update_markup") {
      const id = body.id;
      const markupOverride = Number(body.markup_percent || 0);
      if (!id) return json({ error: "id requis" }, 400);
      const { data: prod } = await supabase
        .from("products").select("kinguin_meta").eq("id", id).maybeSingle();
      const meta: any = prod?.kinguin_meta || {};
      const basePrice = Number(meta.base_price_eur || 0);
      if (!basePrice) return json({ error: "Resync requis avant" }, 400);
      const finalPrice = Math.round(basePrice * (1 + markupOverride / 100) * 100) / 100;
      await supabase.from("products").update({
        price: finalPrice,
        kinguin_meta: { ...meta, markup_percent: markupOverride },
      }).eq("id", id);
      return json({ success: true, price: finalPrice });
    }

    /* ---- unlink ---- */
    if (action === "unlink_product") {
      const id = body.id;
      if (!id) return json({ error: "id requis" }, 400);
      await supabase.from("products").update({
        kinguin_product_id: null,
        kinguin_meta: null,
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
      const res = await fetch(`${url}/functions/v1/kinguin-fulfill`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": `Bearer ${key}` },
        body: JSON.stringify({ order_id: orderId, repost_delivered: repostDelivered }),
      });
      const data = await res.json().catch(() => ({}));
      return json(data, res.status);
    }

    /* ---- list shop products (for attach selector) ---- */
    if (action === "list_shop_products") {
      const { data: prods, error: pErr } = await supabase
        .from("products")
        .select("id, name, image_url, kinguin_product_id")
        .order("sort_order", { ascending: true });
      if (pErr) return json({ error: pErr.message }, 500);
      const { data: variants } = await supabase
        .from("product_variants")
        .select("id, product_id, group_id, label, price, kinguin_product_id, kinguin_margin_percent, kinguin_meta")
        .order("sort_order", { ascending: true });

      const variantsByProduct: Record<string, any[]> = {};
      for (const v of variants || []) {
        let lbl = v.label || "";
        try { lbl = await decryptAES(lbl); } catch {}
        const arr = variantsByProduct[v.product_id] || [];
        arr.push({
          id: v.id,
          group_id: v.group_id,
          label: lbl,
          price: Number(v.price) || 0,
          kinguin_product_id: v.kinguin_product_id || null,
          kinguin_margin_percent: v.kinguin_margin_percent != null ? Number(v.kinguin_margin_percent) : null,
          kinguin_meta: v.kinguin_meta || null,
        });
        variantsByProduct[v.product_id] = arr;
      }

      const out: any[] = [];
      for (const p of prods || []) {
        let name = p.name || "";
        try { name = await decryptAES(name); } catch {}
        out.push({
          id: p.id,
          name,
          image_url: p.image_url || null,
          standalone_kinguin_id: p.kinguin_product_id || null,
          variants: variantsByProduct[p.id] || [],
        });
      }
      return json({ success: true, products: out });
    }

    /* ---- attach Kinguin product to a variant ---- */
    if (action === "attach_to_variant") {
      const variantId = (body.variant_id || "").toString();
      const kinguinId = (body.kinguin_product_id || "").toString().trim();
      const markup = Number(body.markup_percent || 0);
      if (!variantId || !kinguinId) return json({ error: "variant_id et kinguin_product_id requis" }, 400);

      const r = await kgFetch(`/esa/api/v1/products/${encodeURIComponent(kinguinId)}`);
      if (!r.ok) return json({ error: r.body?.message || `Kinguin ${r.status}` }, r.status || 502);
      const p = r.body || {};
      const basePrice = Number(p.price ?? 0);
      if (!basePrice) return json({ error: "Prix Kinguin indisponible" }, 400);
      const finalPrice = Math.round(basePrice * (1 + markup / 100) * 100) / 100;
      const name = p.name || p.title || `Kinguin ${kinguinId}`;

      const { error: uErr } = await supabase.from("product_variants").update({
        kinguin_product_id: String(kinguinId),
        kinguin_margin_percent: markup,
        kinguin_meta: {
          name,
          base_price_eur: basePrice,
          markup_percent: markup,
          platform: p.platform || p.platformName || null,
          region: p.regionalLimitations || p.region || null,
          url: kinguinUrl(kinguinId),
          snapshot_at: new Date().toISOString(),
        },
        price: finalPrice,
      }).eq("id", variantId);
      if (uErr) return json({ error: uErr.message }, 500);
      return json({ success: true, price: finalPrice, name });
    }

    /* ---- resync attached variant (refresh price from Kinguin) ---- */
    if (action === "sync_variant") {
      const variantId = (body.variant_id || "").toString();
      if (!variantId) return json({ error: "variant_id requis" }, 400);
      const { data: v } = await supabase
        .from("product_variants")
        .select("kinguin_product_id, kinguin_meta, kinguin_margin_percent")
        .eq("id", variantId).maybeSingle();
      if (!v?.kinguin_product_id) return json({ error: "Variante non liée" }, 404);
      const r = await kgFetch(`/esa/api/v1/products/${encodeURIComponent(v.kinguin_product_id)}`);
      if (!r.ok) return json({ error: r.body?.message || `Kinguin ${r.status}` }, r.status || 502);
      const basePrice = Number(r.body?.price ?? 0);
      if (!basePrice) return json({ error: "Prix Kinguin indisponible" }, 400);
      const markup = Number(body.markup_percent ?? v.kinguin_margin_percent ?? 0);
      const finalPrice = Math.round(basePrice * (1 + markup / 100) * 100) / 100;
      const meta: any = v.kinguin_meta || {};
      await supabase.from("product_variants").update({
        price: finalPrice,
        kinguin_margin_percent: markup,
        kinguin_meta: { ...meta, base_price_eur: basePrice, markup_percent: markup, snapshot_at: new Date().toISOString() },
      }).eq("id", variantId);
      return json({ success: true, price: finalPrice });
    }

    /* ---- detach Kinguin from a variant ---- */
    if (action === "detach_variant") {
      const variantId = (body.variant_id || "").toString();
      if (!variantId) return json({ error: "variant_id requis" }, 400);
      await supabase.from("product_variants").update({
        kinguin_product_id: null,
        kinguin_margin_percent: null,
        kinguin_meta: null,
      }).eq("id", variantId);
      return json({ success: true });
    }

    /* ---- list attached variants ---- */
    if (action === "list_attached_variants") {
      const { data: variants, error: vErr } = await supabase
        .from("product_variants")
        .select("id, product_id, label, price, kinguin_product_id, kinguin_margin_percent, kinguin_meta")
        .not("kinguin_product_id", "is", null);
      if (vErr) return json({ error: vErr.message }, 500);
      const productIds = Array.from(new Set((variants || []).map((v: any) => v.product_id)));
      let prodMap: Record<string, any> = {};
      if (productIds.length) {
        const { data: ps } = await supabase
          .from("products").select("id, name, image_url").in("id", productIds);
        for (const p of ps || []) {
          let name = p.name; try { name = await decryptAES(name); } catch {}
          prodMap[p.id] = { name, image_url: p.image_url };
        }
      }
      const out: any[] = [];
      for (const v of variants || []) {
        let lbl = v.label; try { lbl = await decryptAES(lbl); } catch {}
        out.push({
          id: v.id,
          product_id: v.product_id,
          product_name: prodMap[v.product_id]?.name || "—",
          product_image: prodMap[v.product_id]?.image_url || null,
          label: lbl,
          price: Number(v.price) || 0,
          kinguin_product_id: v.kinguin_product_id,
          kinguin_margin_percent: v.kinguin_margin_percent != null ? Number(v.kinguin_margin_percent) : null,
          kinguin_meta: v.kinguin_meta || null,
        });
      }
      return json({ success: true, variants: out });
    }


    return json({ error: "Action inconnue" }, 400);
  } catch (e) {
    console.error("[admin-kinguin] error:", e);
    return json({ error: (e as Error).message || "Erreur serveur" }, 500);
  }
});
