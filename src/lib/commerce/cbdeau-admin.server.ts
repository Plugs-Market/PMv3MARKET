/**
 * Portage de l'edge function `admin-cbdeau` vers TanStack Start.
 * Flux XML (stock/prix) + CSV (prix drop VIP GOLD), import produits & variantes.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { requireAdmin } from "@/lib/server/session.server";
import { encryptAES, decryptAES } from "@/lib/crypto/aes.server";
import { getApiToken } from "@/lib/server/api-credentials.server";

const CBDEAU_BASE = "https://www.cbdeau.fr/gestion";
const XML_FEED = (key: string) => `${CBDEAU_BASE}/stock.php?api=${encodeURIComponent(key)}`;
const CSV_FEED = (key: string) => `${CBDEAU_BASE}/csv.php?API=${encodeURIComponent(key)}`;

const db = () => supabaseAdmin as any;

type CbdProduct = {
  reference: string;
  idcbdeau: string;
  name: string;
  ean13: string;
  price: number;
  tva: number;
  price_ttc: number;
  drop_price_ht: number;
  drop_price_ttc: number;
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
      price,
      tva,
      price_ttc,
      drop_price_ht: price,
      drop_price_ttc: price_ttc,
      quantity: Number(getTag(chunk, "quantity")) || 0,
      quantmini: Number(getTag(chunk, "quantmini")) || 1,
      poids: Number(getTag(chunk, "poids")) || 0,
      images: imgs,
      categories: cats,
    });
  }
  return out;
}

type CsvDropRow = { reference: string; drop_ht: number; drop_ttc: number };

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (inQ) {
      if (c === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (c === '"') inQ = false;
      else cur += c;
    } else {
      if (c === '"') inQ = true;
      else if (c === ",") {
        out.push(cur);
        cur = "";
      } else cur += c;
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
  const key = await getApiToken("cbdeau");
  if (!key) throw new Error("CBDEAU_API_KEY non configurée");
  const res = await fetch(XML_FEED(key));
  if (!res.ok) throw new Error(`CBD'EAU HTTP ${res.status}`);
  const xml = await res.text();
  if (!xml.includes("<lestock>") && !xml.includes("<products>")) {
    throw new Error("Flux XML CBD'EAU invalide (clé API incorrecte ?)");
  }
  const products = parseFeed(xml);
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
  return `https://www.cbdeau.fr/produit/${p.idcbdeau}`;
}

const clampVip = (v: unknown) => Math.max(0, Math.min(95, Number(v) || 0));

export async function handleAdminCbdeau(body: Record<string, any>): Promise<any> {
  try {
    await requireAdmin(body?.session_token ?? body?.token);
  } catch {
    return { error: "Accès refusé" };
  }

  const supabase = db();
  const action = String(body?.action || "");

  try {
    if (action === "debug_raw") {
      const key = await getApiToken("cbdeau");
      if (!key) return { error: "no key" };
      const res = await fetch(XML_FEED(key));
      const xml = await res.text();
      const m = xml.match(/<products>([\s\S]*?)<\/products>/);
      const chunk = m ? m[1] : "";
      const tags = Array.from(new Set(Array.from(chunk.matchAll(/<([a-zA-Z0-9_]+)>/g)).map((t) => t[1])));
      return { success: true, length: xml.length, sample: chunk.slice(0, 4000), tags };
    }

    if (action === "ping") {
      const configured = !!(await getApiToken("cbdeau"));
      if (!configured) return { success: true, configured: false };
      try {
        const list = await fetchFeed();
        return {
          success: true,
          configured: true,
          connected: true,
          balance: { count: list.length, currency: "EUR", note: `${list.length} produits dans le flux` },
        };
      } catch (e: any) {
        return { success: true, configured: true, connected: false, error: e?.message };
      }
    }

    if (action === "search") {
      const q = String(body.q || "").trim().toLowerCase();
      const limit = Math.min(Number(body.limit) || 40, 100);
      const page = Math.max(1, Number(body.page) || 1);
      const hideUnavail = body.hide_unavailable !== false;
      const category = String(body.category || "").trim().toLowerCase();
      const vipDiscount = clampVip(body.vip_discount_percent);
      const vipFactor = 1 - vipDiscount / 100;
      const list = await fetchFeed(body.force_refresh === true);

      let filtered = list;
      if (hideUnavail) filtered = filtered.filter((p) => p.quantity > 0);
      if (q) {
        filtered = filtered.filter(
          (p) =>
            p.name.toLowerCase().includes(q) ||
            p.reference.toLowerCase().includes(q) ||
            p.ean13.toLowerCase().includes(q) ||
            p.idcbdeau === q,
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

      return {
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
        categories: Array.from(catSet).sort(),
      };
    }

    if (action === "product_detail") {
      const id = String(body.id || "").trim();
      if (!id) return { error: "id (reference) requis" };
      const vipDiscount = clampVip(body.vip_discount_percent);
      const vipFactor = 1 - vipDiscount / 100;
      const p = findByRef(await fetchFeed(), id);
      if (!p) return { error: "Produit introuvable dans le flux CBD'EAU" };
      return {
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
      };
    }

    if (action === "import_product") {
      const reference = String(body.product_id || body.reference || "").trim();
      const categoryId = body.category_id ?? null;
      const subcategoryId = body.subcategory_id ?? null;
      const markupPercent = Number(body.markup_percent) || 0;
      const vipDiscount = clampVip(body.vip_discount_percent);
      const vipFactor = 1 - vipDiscount / 100;
      if (!reference) return { error: "reference requise" };

      const p = findByRef(await fetchFeed(), reference);
      if (!p) return { error: "Produit introuvable dans le flux CBD'EAU" };

      const publicPrice = p.drop_price_ttc;
      if (!publicPrice) return { error: "Prix CBD'EAU indisponible" };
      const basePrice = Math.round(publicPrice * vipFactor * 100) / 100;
      const finalPrice = Math.round(basePrice * (1 + markupPercent / 100) * 100) / 100;

      const productName = p.name || `CBD'EAU ${reference}`;
      const description = p.categories.length ? `Catégories : ${p.categories.join(" • ")}` : "";
      const encName = await encryptAES(productName);
      const encDesc = description ? await encryptAES(description) : null;
      const image = p.images[0] || null;
      const imageList = p.images.length ? p.images : image ? [image] : [];

      const { data: maxOrder } = await supabase
        .from("products")
        .select("sort_order")
        .order("sort_order", { ascending: false })
        .limit(1)
        .maybeSingle();

      const { data: newProd, error } = await supabase
        .from("products")
        .insert({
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
        })
        .select("id")
        .single();
      if (error) return { error: error.message };

      if (categoryId) {
        await supabase.from("product_categories").insert({ product_id: newProd.id, category_id: categoryId });
      }
      if (subcategoryId) {
        await supabase.from("product_subcategories").insert({ product_id: newProd.id, subcategory_id: subcategoryId });
      }

      return { success: true, id: newProd.id, name: productName, price: finalPrice };
    }

    if (action === "list_imported") {
      const { data, error } = await supabase
        .from("products")
        .select("id, price, image_url, cbdeau_product_id, cbdeau_reference, cbdeau_meta, created_at")
        .not("cbdeau_reference", "is", null)
        .order("created_at", { ascending: false });
      if (error) return { error: error.message };
      return { success: true, products: data || [] };
    }

    if (action === "sync_product") {
      const id = body.id;
      if (!id) return { error: "id requis" };
      const { data: prod, error: pErr } = await supabase
        .from("products")
        .select("id, cbdeau_reference, cbdeau_meta")
        .eq("id", id)
        .maybeSingle();
      if (pErr || !prod?.cbdeau_reference) return { error: "Produit CBD'EAU introuvable" };

      const p = findByRef(await fetchFeed(true), prod.cbdeau_reference);
      if (!p) return { error: "Référence absente du flux" };

      const meta: any = prod.cbdeau_meta || {};
      const markup = Number(meta.markup_percent || 0);
      const vipDiscount = clampVip(body.vip_discount_percent ?? meta.vip_discount_percent ?? 0);
      const vipFactor = 1 - vipDiscount / 100;
      const basePrice = Math.round(p.drop_price_ttc * vipFactor * 100) / 100;
      const finalPrice = Math.round(basePrice * (1 + markup / 100) * 100) / 100;

      await supabase
        .from("products")
        .update({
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
        })
        .eq("id", id);
      return { success: true, price: finalPrice, stock: p.quantity };
    }

    if (action === "update_markup") {
      const id = body.id;
      const markupOverride = Number(body.markup_percent || 0);
      if (!id) return { error: "id requis" };
      const { data: prod } = await supabase.from("products").select("cbdeau_meta").eq("id", id).maybeSingle();
      const meta: any = prod?.cbdeau_meta || {};
      const basePrice = Number(meta.base_price_ttc || 0);
      if (!basePrice) return { error: "Resync requis avant" };
      const finalPrice = Math.round(basePrice * (1 + markupOverride / 100) * 100) / 100;
      await supabase
        .from("products")
        .update({ price: finalPrice, cbdeau_meta: { ...meta, markup_percent: markupOverride } })
        .eq("id", id);
      return { success: true, price: finalPrice };
    }

    if (action === "unlink_product") {
      const id = body.id;
      if (!id) return { error: "id requis" };
      await supabase
        .from("products")
        .update({ cbdeau_product_id: null, cbdeau_reference: null, cbdeau_meta: null })
        .eq("id", id);
      return { success: true };
    }

    if (action === "list_shop_products") {
      const { data: prods, error: pErr } = await supabase
        .from("products")
        .select("id, name, image_url, cbdeau_reference")
        .order("sort_order", { ascending: true });
      if (pErr) return { error: pErr.message };
      const { data: variants } = await supabase
        .from("product_variants")
        .select("id, product_id, group_id, label, price, cbdeau_reference, cbdeau_margin_percent, cbdeau_meta")
        .order("sort_order", { ascending: true });

      const variantsByProduct: Record<string, any[]> = {};
      for (const v of variants || []) {
        let lbl = v.label || "";
        try {
          lbl = await decryptAES(lbl);
        } catch {
          /* clair */
        }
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
        try {
          name = await decryptAES(name);
        } catch {
          /* clair */
        }
        out.push({
          id: p.id,
          name,
          image_url: p.image_url || null,
          standalone_cbdeau_reference: p.cbdeau_reference || null,
          variants: variantsByProduct[p.id] || [],
        });
      }
      return { success: true, products: out };
    }

    if (action === "attach_to_variant") {
      const variantId = String(body.variant_id || "");
      const reference = String(body.reference || body.cbdeau_reference || "").trim();
      const markup = Number(body.markup_percent || 0);
      const vipDiscount = clampVip(body.vip_discount_percent);
      const vipFactor = 1 - vipDiscount / 100;
      if (!variantId || !reference) return { error: "variant_id et reference requis" };

      const p = findByRef(await fetchFeed(), reference);
      if (!p) return { error: "Référence introuvable dans le flux" };
      if (!p.drop_price_ttc) return { error: "Prix CBD'EAU indisponible" };
      const basePrice = Math.round(p.drop_price_ttc * vipFactor * 100) / 100;
      const finalPrice = Math.round(basePrice * (1 + markup / 100) * 100) / 100;

      const { error: uErr } = await supabase
        .from("product_variants")
        .update({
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
        })
        .eq("id", variantId);
      if (uErr) return { error: uErr.message };
      return { success: true, price: finalPrice, name: p.name };
    }

    if (action === "sync_variant") {
      const variantId = String(body.variant_id || "");
      if (!variantId) return { error: "variant_id requis" };
      const { data: v } = await supabase
        .from("product_variants")
        .select("cbdeau_reference, cbdeau_meta, cbdeau_margin_percent")
        .eq("id", variantId)
        .maybeSingle();
      if (!v?.cbdeau_reference) return { error: "Variante non liée" };
      const p = findByRef(await fetchFeed(true), v.cbdeau_reference);
      if (!p) return { error: "Référence absente du flux" };
      if (!p.drop_price_ttc) return { error: "Prix CBD'EAU indisponible" };
      const meta: any = v.cbdeau_meta || {};
      const markup = Number(body.markup_percent ?? v.cbdeau_margin_percent ?? 0);
      const vipDiscount = clampVip(body.vip_discount_percent ?? meta.vip_discount_percent ?? 0);
      const vipFactor = 1 - vipDiscount / 100;
      const basePrice = Math.round(p.drop_price_ttc * vipFactor * 100) / 100;
      const finalPrice = Math.round(basePrice * (1 + markup / 100) * 100) / 100;
      await supabase
        .from("product_variants")
        .update({
          price: finalPrice,
          cbdeau_margin_percent: markup,
          cbdeau_meta: {
            ...meta,
            base_price_ttc: basePrice,
            public_price_ttc: p.price_ttc,
            base_price_ht: Math.round(p.drop_price_ht * vipFactor * 100) / 100,
            public_price_ht: p.price,
            vip_discount_percent: vipDiscount,
            tva: p.tva,
            markup_percent: markup,
            stock: p.quantity,
            snapshot_at: new Date().toISOString(),
          },
        })
        .eq("id", variantId);
      return { success: true, price: finalPrice, stock: p.quantity };
    }

    if (action === "detach_variant") {
      const variantId = String(body.variant_id || "");
      if (!variantId) return { error: "variant_id requis" };
      await supabase
        .from("product_variants")
        .update({
          cbdeau_product_id: null,
          cbdeau_reference: null,
          cbdeau_margin_percent: null,
          cbdeau_meta: null,
        })
        .eq("id", variantId);
      return { success: true };
    }

    if (action === "list_attached_variants") {
      const { data: variants, error: vErr } = await supabase
        .from("product_variants")
        .select("id, product_id, label, price, cbdeau_reference, cbdeau_margin_percent, cbdeau_meta")
        .not("cbdeau_reference", "is", null);
      if (vErr) return { error: vErr.message };
      const productIds = Array.from(new Set((variants || []).map((v: any) => v.product_id)));
      const prodMap: Record<string, any> = {};
      if (productIds.length) {
        const { data: ps } = await supabase.from("products").select("id, name, image_url").in("id", productIds);
        for (const p of ps || []) {
          let name = p.name;
          try {
            name = await decryptAES(name);
          } catch {
            /* clair */
          }
          prodMap[p.id] = { name, image_url: p.image_url };
        }
      }
      const out: any[] = [];
      for (const v of variants || []) {
        let lbl = v.label;
        try {
          lbl = await decryptAES(lbl);
        } catch {
          /* clair */
        }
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
      return { success: true, variants: out };
    }

    return { error: "Action inconnue" };
  } catch (e: any) {
    console.error("[admin-cbdeau] error:", e);
    return { error: e?.message || "Erreur serveur" };
  }
}
