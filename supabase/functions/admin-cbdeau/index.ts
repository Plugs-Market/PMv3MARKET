import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { hashSessionToken, legacySessionTokenHash } from "../_shared/session-crypto.ts";
import { encryptAES, decryptAES } from "../_shared/aes.ts";
import { getApiToken } from "../_shared/api-credentials.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const CBDEAU_BASE = "https://www.cbdeau.fr/gestion";
// Endpoint XML temps réel (stock + prix + images + catégories)
const XML_FEED = (key: string) => `${CBDEAU_BASE}/stock.php?api=${encodeURIComponent(key)}`;
// CSV catalogue (contient les prix Drop HT/TTC = tarif revendeur VIP GOLD)
const CSV_FEED = (key: string) => `${CBDEAU_BASE}/csv.php?API=${encodeURIComponent(key)}`;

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

/* ---------- XML parsing & cache ---------- */
type CbdProduct = {
  reference: string;
  idcbdeau: string;
  name: string;
  ean13: string;
  price: number;          // HT public
  tva: number;            // %
  price_ttc: number;      // public TTC
  drop_price_ht: number;  // VIP/revendeur HT (issu du CSV)
  drop_price_ttc: number; // VIP/revendeur TTC (issu du CSV)
  quantity: number;
  quantmini: number;
  poids: number;
  images: string[];
  categories: string[];
};

let _cache: { at: number; products: CbdProduct[] } | null = null;
const CACHE_TTL_MS = 5 * 60 * 1000;

function decodeEntities(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)));
}
function getTag(xml: string, tag: string): string {
  const m = xml.match(new RegExp(`<${tag}>([\\s\\S]*?)<\\/${tag}>`, "i"));
  return m ? decodeEntities(m[1].trim()) : "";
}
function getTagAll(xml: string, tag: string): string[] {
  const out: string[] = [];
  const re = new RegExp(`<${tag}>([\\s\\S]*?)<\\/${tag}>`, "gi");
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml)) !== null) out.push(decodeEntities(m[1].trim()));
  return out;
}

function parseFeed(xml: string): CbdProduct[] {
  const out: CbdProduct[] = [];
  const re = /<products>([\s\S]*?)<\/products>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml)) !== null) {
    const chunk = m[1];
    const price = Number(getTag(chunk, "price")) || 0;
    const tva = Number(getTag(chunk, "tva")) || 0;
    const price_ttc = Math.round(price * (1 + tva / 100) * 100) / 100;
    const imgs = getTagAll(getTag(chunk, "lesimages"), "urlimg");
    const cats = getTagAll(getTag(chunk, "lescategories"), "categorie");
    const ref = getTag(chunk, "reference");
    if (!ref) continue;
    out.push({
      reference: ref,
      idcbdeau: getTag(chunk, "idcbdeau"),
      name: getTag(chunk, "nom"),
      ean13: getTag(chunk, "ean13"),
      price, tva, price_ttc,
      drop_price_ht: price,        // fallback : remplacé par CSV si dispo
      drop_price_ttc: price_ttc,   // fallback : remplacé par CSV si dispo
      quantity: Number(getTag(chunk, "quantity")) || 0,
      quantmini: Number(getTag(chunk, "quantmini")) || 1,
      poids: Number(getTag(chunk, "poids")) || 0,
      images: imgs,
      categories: cats,
    });
  }
  return out;
}

/* ---------- CSV parsing (drop prices = tarif revendeur VIP GOLD) ---------- */
type CsvDropRow = { reference: string; drop_ht: number; drop_ttc: number };

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (inQ) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') inQ = false;
      else cur += c;
    } else {
      if (c === '"') inQ = true;
      else if (c === ",") { out.push(cur); cur = ""; }
      else cur += c;
    }
  }
  out.push(cur);
  return out;
}

async function fetchCsvDropPrices(key: string): Promise<Map<string, CsvDropRow>> {
  const map = new Map<string, CsvDropRow>();
  try {
    const res = await fetch(CSV_FEED(key));
    if (!res.ok) return map;
    const txt = await res.text();
    const lines = txt.split(/\r?\n/).filter((l) => l.trim());
    if (lines.length < 2) return map;
    const header = parseCsvLine(lines[0].replace(/^\uFEFF/, ""));
    const idxRef = header.findIndex((h) => h.toLowerCase() === "reference");
    const idxHt = header.findIndex((h) => h.toLowerCase() === "prix drop ht");
    const idxTtc = header.findIndex((h) => h.toLowerCase() === "prix drop ttc");
    if (idxRef < 0 || idxHt < 0 || idxTtc < 0) return map;
    for (let i = 1; i < lines.length; i++) {
      const cols = parseCsvLine(lines[i]);
      const ref = (cols[idxRef] || "").trim();
      if (!ref) continue;
      const ht = Number((cols[idxHt] || "").replace(",", "."));
      const ttc = Number((cols[idxTtc] || "").replace(",", "."));
      if (!ttc) continue;
      map.set(ref, { reference: ref, drop_ht: ht, drop_ttc: ttc });
    }
  } catch (e) {
    console.warn("[cbdeau] CSV fetch failed:", (e as Error).message);
  }
  return map;
}

async function fetchFeed(forceRefresh = false): Promise<CbdProduct[]> {
  if (!forceRefresh && _cache && Date.now() - _cache.at < CACHE_TTL_MS) return _cache.products;
  const key = Deno.env.get("CBDEAU_API_KEY");
  if (!key) throw new Error("CBDEAU_API_KEY non configurée");
  const res = await fetch(XML_FEED(key));
  if (!res.ok) throw new Error(`CBD'EAU HTTP ${res.status}`);
  const xml = await res.text();
  if (!xml.includes("<lestock>") && !xml.includes("<products>")) {
    throw new Error("Flux XML CBD'EAU invalide (clé API incorrecte ?)");
  }
  const products = parseFeed(xml);
  // Enrichir avec les prix drop (VIP GOLD) via le CSV
  const dropMap = await fetchCsvDropPrices(key);
  if (dropMap.size > 0) {
    for (const p of products) {
      const d = dropMap.get(p.reference);
      if (d) {
        p.drop_price_ht = d.drop_ht;
        p.drop_price_ttc = d.drop_ttc;
      }
    }
  }
  _cache = { at: Date.now(), products };
  return products;
}

function findByRef(list: CbdProduct[], ref: string): CbdProduct | null {
  return list.find((p) => p.reference === ref) || null;
}

function cbdeauProductUrl(p: CbdProduct): string {
  // Page produit publique (best-effort, basée sur idcbdeau)
  return `https://www.cbdeau.fr/produit/${p.idcbdeau}`;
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

    /* ---- debug raw ---- */
    if (action === "debug_raw") {
      const key = Deno.env.get("CBDEAU_API_KEY");
      if (!key) return json({ error: "no key" }, 500);
      const res = await fetch(XML_FEED(key));
      const xml = await res.text();
      // Return first product chunk + list of distinct top-level tags
      const m = xml.match(/<products>([\s\S]*?)<\/products>/);
      const chunk = m ? m[1] : "";
      const tags = Array.from(new Set(Array.from(chunk.matchAll(/<([a-zA-Z0-9_]+)>/g)).map(t => t[1])));
      return json({ success: true, length: xml.length, sample: chunk.slice(0, 4000), tags });
    }

    /* ---- ping ---- */
    if (action === "ping") {
      const configured = !!Deno.env.get("CBDEAU_API_KEY");
      if (!configured) return json({ success: true, configured: false });
      try {
        const list = await fetchFeed();
        return json({
          success: true,
          configured: true,
          connected: true,
          balance: { count: list.length, currency: "EUR", note: `${list.length} produits dans le flux` },
        });
      } catch (e: any) {
        return json({ success: true, configured: true, connected: false, error: e.message });
      }
    }

    /* ---- search ---- */
    if (action === "search") {
      const q = (body.q || "").toString().trim().toLowerCase();
      const limit = Math.min(Number(body.limit) || 40, 100);
      const page = Math.max(1, Number(body.page) || 1);
      const hideUnavail = body.hide_unavailable !== false;
      const category = (body.category || "").toString().trim().toLowerCase();
      const vipDiscount = Math.max(0, Math.min(95, Number(body.vip_discount_percent) || 0));
      const vipFactor = 1 - vipDiscount / 100;
      const list = await fetchFeed(body.force_refresh === true);

      let filtered = list;
      if (hideUnavail) filtered = filtered.filter((p) => p.quantity > 0);
      if (q) {
        filtered = filtered.filter((p) =>
          p.name.toLowerCase().includes(q) ||
          p.reference.toLowerCase().includes(q) ||
          p.ean13.toLowerCase().includes(q) ||
          p.idcbdeau === q
        );
      }
      if (category) {
        filtered = filtered.filter((p) => p.categories.some((c) => c.toLowerCase().includes(category)));
      }

      const total = filtered.length;
      const start = (page - 1) * limit;
      const slice = filtered.slice(start, start + limit);

      const catSet = new Set<string>();
      for (const p of list) for (const c of p.categories) catSet.add(c);
      const allCategories = Array.from(catSet).sort();

      return json({
        success: true,
        total,
        page,
        page_size: limit,
        vip_discount_percent: vipDiscount,
        products: slice.map((p) => ({
          id: p.reference,
          name: p.name,
          image: p.images[0] || null,
          price: Math.round(p.drop_price_ttc * vipFactor * 100) / 100,
          price_public: p.price_ttc,
          price_ht: Math.round(p.drop_price_ht * vipFactor * 100) / 100,
          price_ht_public: p.price,
          qty: p.quantity,
          ean13: p.ean13,
          idcbdeau: p.idcbdeau,
          reference: p.reference,
          categories: p.categories,
          url: cbdeauProductUrl(p),
        })),
        categories: allCategories,
      });
    }

    /* ---- product detail ---- */
    if (action === "product_detail") {
      const id = (body.id || "").toString().trim();
      if (!id) return json({ error: "id (reference) requis" }, 400);
      const vipDiscount = Math.max(0, Math.min(95, Number(body.vip_discount_percent) || 0));
      const vipFactor = 1 - vipDiscount / 100;
      const list = await fetchFeed();
      const p = findByRef(list, id);
      if (!p) return json({ error: "Produit introuvable dans le flux CBD'EAU" }, 404);
      return json({
        success: true,
        vip_discount_percent: vipDiscount,
        product: {
          id: p.reference,
          name: p.name,
          description: `${p.categories.join(" › ")}`,
          image: p.images[0] || null,
          images: p.images,
          price: Math.round(p.drop_price_ttc * vipFactor * 100) / 100,
          price_public: p.price_ttc,
          price_ht: Math.round(p.drop_price_ht * vipFactor * 100) / 100,
          price_ht_public: p.price,
          tva: p.tva,
          qty: p.quantity,
          ean13: p.ean13,
          idcbdeau: p.idcbdeau,
          reference: p.reference,
          poids: p.poids,
          quantmini: p.quantmini,
          categories: p.categories,
          url: cbdeauProductUrl(p),
        },
      });
    }


    /* ---- import product ---- */
    if (action === "import_product") {
      const reference = (body.product_id || body.reference || "").toString().trim();
      const categoryId = body.category_id ?? null;
      const subcategoryId = body.subcategory_id ?? null;
      const markupPercent = Number(body.markup_percent) || 0;
      const vipDiscount = Math.max(0, Math.min(95, Number(body.vip_discount_percent) || 0));
      const vipFactor = 1 - vipDiscount / 100;
      if (!reference) return json({ error: "reference requise" }, 400);

      const list = await fetchFeed();
      const p = findByRef(list, reference);
      if (!p) return json({ error: "Produit introuvable dans le flux CBD'EAU" }, 404);

      const publicPrice = p.drop_price_ttc;
      if (!publicPrice) return json({ error: "Prix CBD'EAU indisponible" }, 400);
      const basePrice = Math.round(publicPrice * vipFactor * 100) / 100;
      const finalPrice = Math.round(basePrice * (1 + markupPercent / 100) * 100) / 100;

      const productName = p.name || `CBD'EAU ${reference}`;
      const description = p.categories.length ? `Catégories : ${p.categories.join(" • ")}` : "";
      const encName = await encryptAES(productName);
      const encDesc = description ? await encryptAES(description) : null;
      const image = p.images[0] || null;
      const imageList = p.images.length ? p.images : (image ? [image] : []);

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
        product_type: "ENVOIE POSTAL",
        is_pinned: false,
        stats_public: false,
        sort_order: (maxOrder?.sort_order ?? 0) + 1,
        cbdeau_product_id: p.idcbdeau,
        cbdeau_reference: reference,
        cbdeau_meta: {
          name: productName,
          base_price_ttc: basePrice,
          public_price_ttc: p.price_ttc,
          base_price_ht: Math.round(p.drop_price_ht * vipFactor * 100) / 100,
          public_price_ht: p.price,
          vip_discount_percent: vipDiscount,
          tva: p.tva,
          markup_percent: markupPercent,
          ean13: p.ean13,
          idcbdeau: p.idcbdeau,
          reference,
          poids: p.poids,
          quantmini: p.quantmini,
          categories: p.categories,
          stock: p.quantity,
          url: cbdeauProductUrl(p),
          snapshot_at: new Date().toISOString(),
        },
      } as any).select("id").single();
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
        .select("id, price, image_url, cbdeau_product_id, cbdeau_reference, cbdeau_meta, created_at")
        .not("cbdeau_reference", "is", null)
        .order("created_at", { ascending: false });
      if (error) return json({ error: error.message }, 500);
      return json({ success: true, products: data || [] });
    }

    /* ---- sync (refresh price & stock) ---- */
    if (action === "sync_product") {
      const id = body.id;
      if (!id) return json({ error: "id requis" }, 400);
      const { data: prod, error: pErr } = await supabase
        .from("products")
        .select("id, cbdeau_reference, cbdeau_meta")
        .eq("id", id).maybeSingle();
      if (pErr || !prod?.cbdeau_reference) return json({ error: "Produit CBD'EAU introuvable" }, 404);

      const list = await fetchFeed(true);
      const p = findByRef(list, prod.cbdeau_reference);
      if (!p) return json({ error: "Référence absente du flux" }, 404);

      const meta: any = prod.cbdeau_meta || {};
      const markup = Number(meta.markup_percent || 0);
      const vipDiscount = Math.max(0, Math.min(95, Number(body.vip_discount_percent ?? meta.vip_discount_percent ?? 0)));
      const vipFactor = 1 - vipDiscount / 100;
      const publicPrice = p.drop_price_ttc;
      const basePrice = Math.round(publicPrice * vipFactor * 100) / 100;
      const finalPrice = Math.round(basePrice * (1 + markup / 100) * 100) / 100;

      await supabase.from("products").update({
        price: finalPrice,
        cbdeau_meta: {
          ...meta,
          base_price_ttc: basePrice,
          public_price_ttc: p.price_ttc,
          base_price_ht: Math.round(p.drop_price_ht * vipFactor * 100) / 100,
          public_price_ht: p.price,
          vip_discount_percent: vipDiscount,
          tva: p.tva,
          stock: p.quantity,
          snapshot_at: new Date().toISOString(),
        },
      } as any).eq("id", id);
      return json({ success: true, price: finalPrice, stock: p.quantity });
    }

    /* ---- update markup ---- */
    if (action === "update_markup") {
      const id = body.id;
      const markupOverride = Number(body.markup_percent || 0);
      if (!id) return json({ error: "id requis" }, 400);
      const { data: prod } = await supabase
        .from("products").select("cbdeau_meta").eq("id", id).maybeSingle() as any;
      const meta: any = prod?.cbdeau_meta || {};
      const basePrice = Number(meta.base_price_ttc || 0);
      if (!basePrice) return json({ error: "Resync requis avant" }, 400);
      const finalPrice = Math.round(basePrice * (1 + markupOverride / 100) * 100) / 100;
      await supabase.from("products").update({
        price: finalPrice,
        cbdeau_meta: { ...meta, markup_percent: markupOverride },
      } as any).eq("id", id);
      return json({ success: true, price: finalPrice });
    }

    /* ---- unlink ---- */
    if (action === "unlink_product") {
      const id = body.id;
      if (!id) return json({ error: "id requis" }, 400);
      await supabase.from("products").update({
        cbdeau_product_id: null,
        cbdeau_reference: null,
        cbdeau_meta: null,
      } as any).eq("id", id);
      return json({ success: true });
    }

    /* ---- list shop products (for attach selector) ---- */
    if (action === "list_shop_products") {
      const { data: prods, error: pErr } = await supabase
        .from("products")
        .select("id, name, image_url, cbdeau_reference")
        .order("sort_order", { ascending: true });
      if (pErr) return json({ error: pErr.message }, 500);
      const { data: variants } = await supabase
        .from("product_variants")
        .select("id, product_id, group_id, label, price, cbdeau_reference, cbdeau_margin_percent, cbdeau_meta")
        .order("sort_order", { ascending: true }) as any;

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
          cbdeau_reference: v.cbdeau_reference || null,
          cbdeau_margin_percent: v.cbdeau_margin_percent != null ? Number(v.cbdeau_margin_percent) : null,
          cbdeau_meta: v.cbdeau_meta || null,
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
          standalone_cbdeau_reference: (p as any).cbdeau_reference || null,
          variants: variantsByProduct[p.id] || [],
        });
      }
      return json({ success: true, products: out });
    }

    /* ---- attach CBD'EAU product to a variant ---- */
    if (action === "attach_to_variant") {
      const variantId = (body.variant_id || "").toString();
      const reference = (body.reference || body.cbdeau_reference || "").toString().trim();
      const markup = Number(body.markup_percent || 0);
      const vipDiscount = Math.max(0, Math.min(95, Number(body.vip_discount_percent) || 0));
      const vipFactor = 1 - vipDiscount / 100;
      if (!variantId || !reference) return json({ error: "variant_id et reference requis" }, 400);

      const list = await fetchFeed();
      const p = findByRef(list, reference);
      if (!p) return json({ error: "Référence introuvable dans le flux" }, 404);
      const publicPrice = p.drop_price_ttc;
      if (!publicPrice) return json({ error: "Prix CBD'EAU indisponible" }, 400);
      const basePrice = Math.round(publicPrice * vipFactor * 100) / 100;
      const finalPrice = Math.round(basePrice * (1 + markup / 100) * 100) / 100;

      const { error: uErr } = await supabase.from("product_variants").update({
        cbdeau_product_id: p.idcbdeau,
        cbdeau_reference: reference,
        cbdeau_margin_percent: markup,
        cbdeau_meta: {
          name: p.name,
          base_price_ttc: basePrice,
          public_price_ttc: p.price_ttc,
          base_price_ht: Math.round(p.drop_price_ht * vipFactor * 100) / 100,
          public_price_ht: p.price,
          vip_discount_percent: vipDiscount,
          tva: p.tva,
          markup_percent: markup,
          ean13: p.ean13,
          idcbdeau: p.idcbdeau,
          stock: p.quantity,
          url: cbdeauProductUrl(p),
          snapshot_at: new Date().toISOString(),
        },
        price: finalPrice,
      } as any).eq("id", variantId);
      if (uErr) return json({ error: uErr.message }, 500);
      return json({ success: true, price: finalPrice, name: p.name });
    }

    /* ---- sync attached variant ---- */
    if (action === "sync_variant") {
      const variantId = (body.variant_id || "").toString();
      if (!variantId) return json({ error: "variant_id requis" }, 400);
      const { data: v } = await supabase
        .from("product_variants")
        .select("cbdeau_reference, cbdeau_meta, cbdeau_margin_percent")
        .eq("id", variantId).maybeSingle() as any;
      if (!v?.cbdeau_reference) return json({ error: "Variante non liée" }, 404);
      const list = await fetchFeed(true);
      const p = findByRef(list, v.cbdeau_reference);
      if (!p) return json({ error: "Référence absente du flux" }, 404);
      const publicPrice = p.drop_price_ttc;
      if (!publicPrice) return json({ error: "Prix CBD'EAU indisponible" }, 400);
      const meta: any = v.cbdeau_meta || {};
      const markup = Number(body.markup_percent ?? v.cbdeau_margin_percent ?? 0);
      const vipDiscount = Math.max(0, Math.min(95, Number(body.vip_discount_percent ?? meta.vip_discount_percent ?? 0)));
      const vipFactor = 1 - vipDiscount / 100;
      const basePrice = Math.round(publicPrice * vipFactor * 100) / 100;
      const finalPrice = Math.round(basePrice * (1 + markup / 100) * 100) / 100;
      await supabase.from("product_variants").update({
        price: finalPrice,
        cbdeau_margin_percent: markup,
        cbdeau_meta: { ...meta, base_price_ttc: basePrice, public_price_ttc: p.price_ttc, base_price_ht: Math.round(p.drop_price_ht * vipFactor * 100) / 100, public_price_ht: p.price, vip_discount_percent: vipDiscount, tva: p.tva, markup_percent: markup, stock: p.quantity, snapshot_at: new Date().toISOString() },
      } as any).eq("id", variantId);
      return json({ success: true, price: finalPrice, stock: p.quantity });
    }

    /* ---- detach variant ---- */
    if (action === "detach_variant") {
      const variantId = (body.variant_id || "").toString();
      if (!variantId) return json({ error: "variant_id requis" }, 400);
      await supabase.from("product_variants").update({
        cbdeau_product_id: null,
        cbdeau_reference: null,
        cbdeau_margin_percent: null,
        cbdeau_meta: null,
      } as any).eq("id", variantId);
      return json({ success: true });
    }

    /* ---- list attached variants ---- */
    if (action === "list_attached_variants") {
      const { data: variants, error: vErr } = await supabase
        .from("product_variants")
        .select("id, product_id, label, price, cbdeau_reference, cbdeau_margin_percent, cbdeau_meta")
        .not("cbdeau_reference", "is", null) as any;
      if (vErr) return json({ error: vErr.message }, 500);
      const productIds = Array.from(new Set((variants || []).map((v: any) => v.product_id)));
      const prodMap: Record<string, any> = {};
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
          cbdeau_reference: v.cbdeau_reference,
          cbdeau_margin_percent: v.cbdeau_margin_percent != null ? Number(v.cbdeau_margin_percent) : null,
          cbdeau_meta: v.cbdeau_meta || null,
        });
      }
      return json({ success: true, variants: out });
    }

    return json({ error: "Action inconnue" }, 400);
  } catch (e) {
    console.error("[admin-cbdeau] error:", e);
    return json({ error: (e as Error).message || "Erreur serveur" }, 500);
  }
});
