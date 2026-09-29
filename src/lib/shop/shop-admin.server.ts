/**
 * Portage TanStack Start de l'edge function `admin-shop`.
 * Gestion boutique : produits, catégories, commandes, livraisons, coupons,
 * moyens de paiement, stocks et transactions de rechargement.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { hashSessionToken, legacySessionTokenHash } from "@/lib/server/session.server";
import { siteBaseUrl } from "@/lib/server/notify-admin.server";
import { notifyUser } from "@/lib/server/notify-telegram.server";
import { autoForwardPaidOrder, notifySuppliersOrderStatus } from "@/lib/server/reseller-forward.server";
import { encryptAES, decryptAES, getAESKey } from "@/lib/crypto/aes.server";
import { invalidateCache } from "@/lib/server-cache.server";

type Supa = any;

// --- Auth helpers ---
async function hashTokenSHA256(value: string): Promise<string> {
  return await hashSessionToken(value);
}

async function validateAdmin(supabase: Supa, token: string | null) {
  if (!token) return null;
  // Pont de pilotage à distance : requête déjà authentifiée par signature HMAC.
  const { isBridgeActor, bridgeAdminId } = await import("@/lib/server/bridge-actor.server");
  if (isBridgeActor(token)) return { id: (await bridgeAdminId()) ?? "bridge", grade: "Admin" };
  const tokenHash = await hashTokenSHA256(token);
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

async function validateSession(supabase: Supa, token: string | null) {
  if (!token) return null;
  const { isBridgeActor, bridgeAdminId } = await import("@/lib/server/bridge-actor.server");
  if (isBridgeActor(token)) return { user_id: (await bridgeAdminId()) ?? "bridge", expires_at: new Date(Date.now() + 60000).toISOString() };
  const tokenHash = await hashTokenSHA256(token);
  const { data: session } = await supabase
    .from("session_tokens")
    .select("user_id, expires_at")
    .in("token_hash", [tokenHash, await legacySessionTokenHash(token)])
    .maybeSingle();
  if (!session || new Date(session.expires_at) < new Date()) return null;
  return session;
}

async function loadShopData(supabase: Supa) {
  await getAESKey();
  const [catsRes, subsRes, farmsRes, prodsRes, pcRes, psRes, pvRes, pvgRes, csmRes, stocksRes] = await Promise.all([
    supabase.from("categories").select("id,name,sort_order,image_url,icon,description").order("sort_order"),
    supabase.from("subcategories").select("id,category_id,name,sort_order").order("sort_order"),
    supabase.from("farms").select("id,name,sort_order").order("sort_order"),
    supabase.from("products").select("id,name,description,price,image_url,image_urls,video_url,video_urls,image_group_ids,video_group_ids,sort_order,product_type,is_pinned,stats_public,stock_unit,stock_tracking_enabled,is_active,referral_cashback_enabled,referral_cashback_percent,created_at").order("is_pinned", { ascending: false }).order("sort_order"),
    supabase.from("product_categories").select("product_id,category_id"),
    supabase.from("product_subcategories").select("product_id,subcategory_id"),
    supabase.from("product_variants").select("id,product_id,group_id,label,price,promo_price,sort_order,stock_unit,stock_deduction,kinguin_product_id,kinguin_margin_percent,kinguin_meta").order("sort_order"),
    supabase.from("product_variant_groups").select("id,product_id,name,sort_order,stock_unit").order("sort_order"),
    supabase.from("category_shipping_methods").select("category_id,shipping_method_id"),
    supabase.from("product_stocks").select("product_id,variant_group_id,quantity"),
  ]);

  const pcMap = new Map<string, string[]>();
  for (const pc of pcRes.data || []) {
    const arr = pcMap.get(pc.product_id) || [];
    arr.push(pc.category_id);
    pcMap.set(pc.product_id, arr);
  }
  const psMap = new Map<string, string[]>();
  for (const ps of psRes.data || []) {
    const arr = psMap.get(ps.product_id) || [];
    arr.push(ps.subcategory_id);
    psMap.set(ps.product_id, arr);
  }
  const pvMap = new Map<string, any[]>();
  for (const pv of pvRes.data || []) {
    const arr = pvMap.get(pv.product_id) || [];
    arr.push({ id: pv.id, group_id: pv.group_id || null, label: pv.label, price: Number(pv.price), promo_price: pv.promo_price !== null && pv.promo_price !== undefined ? Number(pv.promo_price) : null, sort_order: pv.sort_order, stock_unit: pv.stock_unit || null, stock_deduction: pv.stock_deduction !== null && pv.stock_deduction !== undefined ? Number(pv.stock_deduction) : null, kinguin_product_id: pv.kinguin_product_id ?? null, kinguin_margin_percent: pv.kinguin_margin_percent !== null && pv.kinguin_margin_percent !== undefined ? Number(pv.kinguin_margin_percent) : null, kinguin_meta: pv.kinguin_meta ?? null });
    pvMap.set(pv.product_id, arr);
  }
  const pvgMap = new Map<string, any[]>();
  for (const g of pvgRes.data || []) {
    const arr = pvgMap.get(g.product_id) || [];
    arr.push({ id: g.id, name: g.name || "", sort_order: g.sort_order });
    pvgMap.set(g.product_id, arr);
  }

  const csmMap = new Map<string, string[]>();
  for (const csm of csmRes.data || []) {
    const arr = csmMap.get(csm.category_id) || [];
    arr.push(csm.shipping_method_id);
    csmMap.set(csm.category_id, arr);
  }

  // Stocks map: product_id -> { total, byGroup: { [groupId|"_none_"]: qty } }
  const stocksMap = new Map<string, { total: number; byGroup: Record<string, number> }>();
  for (const s of (stocksRes?.data || []) as any[]) {
    const cur = stocksMap.get(s.product_id) || { total: 0, byGroup: {} };
    const q = Number(s.quantity) || 0;
    cur.total += q;
    const k = s.variant_group_id || "_none_";
    cur.byGroup[k] = (cur.byGroup[k] || 0) + q;
    stocksMap.set(s.product_id, cur);
  }

  const [categories, subcategories, farms, products] = await Promise.all([
    Promise.all((catsRes.data || []).map(async (c: any) => ({ ...c, name: await decryptAES(c.name), shipping_method_ids: csmMap.get(c.id) || [] }))),
    Promise.all((subsRes.data || []).map(async (s: any) => ({ ...s, name: await decryptAES(s.name) }))),
    Promise.all((farmsRes.data || []).map(async (f: any) => ({ ...f, name: await decryptAES(f.name) }))),
    Promise.all((prodsRes.data || []).map(async (p: any) => ({
      ...p,
      name: await decryptAES(p.name),
      description: p.description ? await decryptAES(p.description) : null,
      product_type: p.product_type || "MEET-UP",
      stock_tracking_enabled: !!p.stock_tracking_enabled,
      
      is_active: p.is_active !== false,
      referral_cashback_enabled: !!p.referral_cashback_enabled,
      referral_cashback_percent: Number(p.referral_cashback_percent ?? 0),
      image_group_ids: Array.isArray(p.image_group_ids) ? p.image_group_ids : [],
      video_group_ids: Array.isArray(p.video_group_ids) ? p.video_group_ids : [],
      category_ids: pcMap.get(p.id) || [],
      subcategory_ids: psMap.get(p.id) || [],
      variants: pvMap.get(p.id) || [],
      variant_groups: pvgMap.get(p.id) || [],
      stocks: stocksMap.get(p.id) || { total: 0, byGroup: {} },
    }))),
  ]);

  return { categories, subcategories, farms, products };
}

async function saveVariantGroups(
  supabase: Supa,
  productId: string,
  variantsRaw: any,
  groupsRaw: any,
) {
  const isUuid = (s: unknown): s is string =>
    typeof s === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);

  const groups = Array.isArray(groupsRaw) ? groupsRaw : [];
  const ungroupedVariants = Array.isArray(variantsRaw) ? variantsRaw : [];

  // 1) Snapshot existing groups + variants (preserve stock_unit + stock_deduction)
  const [existingGroupsRes, existingVariantsRes] = await Promise.all([
    supabase.from("product_variant_groups").select("id,name,sort_order,stock_unit").eq("product_id", productId),
    supabase.from("product_variants").select("id,group_id,label,stock_deduction,stock_unit,kinguin_product_id,kinguin_margin_percent,kinguin_meta").eq("product_id", productId),
  ]);
  const existingGroups = (existingGroupsRes.data || []) as Array<{ id: string; name: string | null; sort_order: number; stock_unit: string | null }>;
  const existingVariants = (existingVariantsRes.data || []) as Array<{ id: string; group_id: string | null; label: string; stock_deduction: number | null; stock_unit: string | null; kinguin_product_id: number | null; kinguin_margin_percent: number | null; kinguin_meta: any }>;

  // Map (groupId|label) -> stock_deduction (and stock_unit + kinguin link) for restoration
  const variantMetaByKey = new Map<string, { stock_deduction: number | null; stock_unit: string | null; kinguin_product_id: number | null; kinguin_margin_percent: number | null; kinguin_meta: any }>();
  for (const v of existingVariants) {
    const key = `${v.group_id || ""}|${(v.label || "").trim().toLowerCase()}`;
    variantMetaByKey.set(key, {
      stock_deduction: v.stock_deduction,
      stock_unit: v.stock_unit,
      kinguin_product_id: v.kinguin_product_id,
      kinguin_margin_percent: v.kinguin_margin_percent,
      kinguin_meta: v.kinguin_meta,
    });
  }

  // Snapshot gifts attached to the current variants so a price edit (which
  // recreates variant rows) does not silently drop them via FK cascade.
  const variantKeyById = new Map<string, string>();
  for (const v of existingVariants) {
    variantKeyById.set(v.id, `${v.group_id || ""}|${(v.label || "").trim().toLowerCase()}`);
  }
  const giftsByVariantKey = new Map<string, { points_cost: number; is_active: boolean }>();
  if (existingVariants.length > 0) {
    const giftsRes = await supabase
      .from("gift_items")
      .select("variant_id,points_cost,is_active")
      .in("variant_id", existingVariants.map((v) => v.id));
    for (const g of (giftsRes.data || []) as Array<{ variant_id: string | null; points_cost: number; is_active: boolean }>) {
      const key = g.variant_id ? variantKeyById.get(g.variant_id) : null;
      if (key) giftsByVariantKey.set(key, { points_cost: g.points_cost, is_active: g.is_active });
    }
  }

  // 2) Diff groups
  const clientToDbId = new Map<string, string>();
  const incomingExistingIds = new Set<string>();

  for (let i = 0; i < groups.length; i++) {
    const g = groups[i];
    const cid = String(g.client_id ?? g.id ?? i);
    if (isUuid(cid) && existingGroups.some((eg) => eg.id === cid)) {
      // Existing group → UPDATE (preserve id and stock_unit)
      const { error } = await supabase
        .from("product_variant_groups")
        .update({
          name: typeof g.name === "string" && g.name.trim() ? g.name.trim() : null,
          sort_order: i,
        })
        .eq("id", cid);
      if (error) throw error;
      clientToDbId.set(cid, cid);
      incomingExistingIds.add(cid);
    } else {
      // New group → INSERT
      const { data, error } = await supabase
        .from("product_variant_groups")
        .insert({
          product_id: productId,
          name: typeof g.name === "string" && g.name.trim() ? g.name.trim() : null,
          sort_order: i,
        })
        .select("id")
        .single();
      if (error) throw error;
      clientToDbId.set(cid, (data as any).id);
    }
  }

  // Delete groups not in payload anymore (cascades cleanly via separate stocks deletion)
  const toDeleteGroupIds = existingGroups.map((g) => g.id).filter((id) => !incomingExistingIds.has(id));
  if (toDeleteGroupIds.length > 0) {
    await supabase.from("product_stocks").delete().in("variant_group_id", toDeleteGroupIds);
    await supabase.from("stock_movements").update({ variant_group_id: null }).in("variant_group_id", toDeleteGroupIds);
    await supabase.from("product_variant_groups").delete().in("id", toDeleteGroupIds);
  }

  // 3) Variants: delete & reinsert, restoring stock_deduction by (groupId|label)
  await supabase.from("product_variants").delete().eq("product_id", productId);

  const variantRows: any[] = [];
  groups.forEach((g: any, gi: number) => {
    const cid = String(g.client_id ?? g.id ?? gi);
    const dbId = clientToDbId.get(cid);
    if (!dbId) return;
    const vars = Array.isArray(g.variants) ? g.variants : [];
    vars.forEach((v: any, i: number) => {
      const label = typeof v.label === "string" ? v.label.trim() : "";
      if (!label) return;
      const promo = v.promo_price !== undefined && v.promo_price !== null && v.promo_price !== "" ? Number(v.promo_price) : null;
      const meta = variantMetaByKey.get(`${dbId}|${label.toLowerCase()}`);
      variantRows.push({
        product_id: productId,
        group_id: dbId,
        label,
        price: Number(v.price) || 0,
        promo_price: promo !== null && !isNaN(promo) && promo > 0 ? promo : null,
        sort_order: i,
        stock_deduction: meta?.stock_deduction ?? null,
        stock_unit: meta?.stock_unit ?? null,
        kinguin_product_id: meta?.kinguin_product_id ?? null,
        kinguin_margin_percent: meta?.kinguin_margin_percent ?? null,
        kinguin_meta: meta?.kinguin_meta ?? null,
      });
    });
  });
  ungroupedVariants.forEach((v: any, i: number) => {
    const label = typeof v.label === "string" ? v.label.trim() : "";
    if (!label) return;
    const promo = v.promo_price !== undefined && v.promo_price !== null && v.promo_price !== "" ? Number(v.promo_price) : null;
    const meta = variantMetaByKey.get(`|${label.toLowerCase()}`);
    variantRows.push({
      product_id: productId,
      group_id: null,
      label,
      price: Number(v.price) || 0,
      promo_price: promo !== null && !isNaN(promo) && promo > 0 ? promo : null,
      sort_order: i,
      stock_deduction: meta?.stock_deduction ?? null,
      stock_unit: meta?.stock_unit ?? null,
      kinguin_product_id: meta?.kinguin_product_id ?? null,
      kinguin_margin_percent: meta?.kinguin_margin_percent ?? null,
      kinguin_meta: meta?.kinguin_meta ?? null,
    });
  });

  if (variantRows.length > 0) {
    const ins = await supabase.from("product_variants").insert(variantRows);
    if (ins.error) throw ins.error;
  }

  // Re-attach the gifts to the recreated variants (same group + label).
  // Variants that were really removed stay without gift → gift definitively deleted.
  if (giftsByVariantKey.size > 0) {
    const newVarsRes = await supabase
      .from("product_variants")
      .select("id,group_id,label")
      .eq("product_id", productId);
    const rows: any[] = [];
    for (const v of (newVarsRes.data || []) as Array<{ id: string; group_id: string | null; label: string }>) {
      const key = `${v.group_id || ""}|${(v.label || "").trim().toLowerCase()}`;
      const gift = giftsByVariantKey.get(key);
      if (gift) {
        rows.push({
          product_id: productId,
          variant_id: v.id,
          points_cost: gift.points_cost,
          is_active: gift.is_active,
        });
      }
    }
    if (rows.length > 0) {
      await supabase.from("gift_items").insert(rows);
    }
  }

  return clientToDbId;
}

// Translate a parallel array of group keys (client_id or db_id of a deleted/recreated group)
// to the new db ids. Unknown / empty keys become "" (= "all types / unassigned").
function translateGroupKeys(keys: unknown, map: Map<string, string>, length: number): string[] {
  const arr = Array.isArray(keys) ? keys : [];
  const out: string[] = [];
  for (let i = 0; i < length; i++) {
    const raw = arr[i];
    if (typeof raw === "string" && raw && map.has(raw)) {
      out.push(map.get(raw)!);
    } else {
      out.push("");
    }
  }
  return out;
}

export async function handleShopAction(body: Record<string, any>): Promise<any> {
  try {
    const supabase = supabaseAdmin as Supa;
    const { action, session_token } = body ?? {};

    // --- READ (public, requires valid session) ---
    if (action === "get_shop_data") {
      const session = await validateSession(supabase, session_token || null);
      if (!session) {
        return ({ error: "Session invalide" });
      }

      // Pre-warm the AES key
      await getAESKey();

      const shopData = await loadShopData(supabase);
      return ({ success: true, ...shopData });
    }

    // --- PUBLIC READ (no auth, for storefront) ---
    if (action === "get_public_shop_data") {
      const shopData = await loadShopData(supabase);
      return ({ success: true, ...shopData });
    }

    // --- PRODUCT SALES STATS (admin always; public if stats_public=true) ---
    if (action === "get_product_stats") {
      const { product_id } = body;
      if (!product_id) return errResponse("product_id manquant");

      const { data: prod, error: prodErr } = await supabase
        .from("products")
        .select("id,stats_public")
        .eq("id", product_id)
        .maybeSingle();
      if (prodErr) throw prodErr;
      if (!prod) return errResponse("Produit introuvable");

      let isAdmin = false;
      if (session_token) {
        const session = await validateSession(supabase, session_token);
        if (session) {
          const { data: u } = await supabase.from("app_users").select("grade").eq("id", session.user_id).maybeSingle();
          if (u?.grade === "Admin") isAdmin = true;
        }
      }
      if (!isAdmin && !prod.stats_public) {
        return ({ error: "Statistiques privées" });
      }

      // Pull all order_items for this product, joined with parent order status/date
      const { data: items, error: itErr } = await supabase
        .from("order_items")
        .select("quantity, price, variant_label, created_at, order_id, orders!inner(status, created_at)")
        .eq("product_id", product_id);
      if (itErr) throw itErr;

      const VALID = new Set(["payee", "livree", "annulee", "completed"]);
      const valid = (items || []).filter((it: any) => VALID.has((it.orders?.status || "").toLowerCase()));

      let totalQty = 0;
      let totalRevenue = 0;
      const orderIds = new Set<string>();
      const byVariant: Record<string, { qty: number; revenue: number }> = {};
      let lastOrderAt: string | null = null;

      for (const it of valid) {
        const q = Number(it.quantity || 0);
        const p = Number(it.price || 0);
        totalQty += q;
        totalRevenue += q * p;
        if (it.order_id) orderIds.add(it.order_id);
        const lbl = it.variant_label || "Standard";
        const cur = byVariant[lbl] || { qty: 0, revenue: 0 };
        cur.qty += q;
        cur.revenue += q * p;
        byVariant[lbl] = cur;
        const dt = it.orders?.created_at || it.created_at;
        if (dt && (!lastOrderAt || dt > lastOrderAt)) lastOrderAt = dt;
      }

      const now = new Date();
      const monthly: { month: string; qty: number; revenue: number }[] = [];
      for (let i = 5; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        const dEnd = new Date(now.getFullYear(), now.getMonth() - i + 1, 1);
        const label = d.toLocaleDateString("fr-FR", { month: "short", year: "2-digit" });
        let q = 0, r = 0;
        for (const it of valid) {
          const dt = new Date(it.orders?.created_at || it.created_at);
          if (dt >= d && dt < dEnd) {
            const qq = Number(it.quantity || 0);
            const pp = Number(it.price || 0);
            q += qq;
            r += qq * pp;
          }
        }
        monthly.push({ month: label, qty: q, revenue: Math.round(r * 100) / 100 });
      }

      const d30 = new Date(now.getTime() - 30 * 86400000);
      let qty30 = 0, rev30 = 0;
      for (const it of valid) {
        const dt = new Date(it.orders?.created_at || it.created_at);
        if (dt >= d30) {
          const qq = Number(it.quantity || 0);
          const pp = Number(it.price || 0);
          qty30 += qq;
          rev30 += qq * pp;
        }
      }

      const variants = Object.entries(byVariant)
        .map(([label, v]) => ({ label, qty: v.qty, revenue: Math.round(v.revenue * 100) / 100 }))
        .sort((a, b) => b.qty - a.qty);

      return ({
        success: true,
        stats_public: !!prod.stats_public,
        is_admin: isAdmin,
        stats: {
          totalQty,
          totalRevenue: Math.round(totalRevenue * 100) / 100,
          ordersCount: orderIds.size,
          avgOrderValue: orderIds.size > 0 ? Math.round((totalRevenue / orderIds.size) * 100) / 100 : 0,
          last30d: { qty: qty30, revenue: Math.round(rev30 * 100) / 100 },
          lastOrderAt,
          monthly,
          variants,
        },
      });
    }

    // --- PUBLIC: enabled payment methods (for client UI) ---
    if (action === "get_enabled_payment_methods") {
      const { data, error } = await supabase
        .from("payment_methods")
        .select("code, label, is_enabled, sort_order")
        .eq("is_enabled", true)
        .order("sort_order", { ascending: true });
      if (error) throw error;
      return ({ success: true, methods: data || [] });
    }

    // --- ADMIN ACTIONS (require admin) ---
    const admin = await validateAdmin(supabase, session_token || null);
    if (!admin) {
      return ({ error: "Accès refusé" });
    }

    // Toute action admin peut modifier le catalogue : on vide le cache serveur public.
    invalidateCache("shop");

    // --- ADD PRODUCT ---
    if (action === "add_product") {
      const { name, description, price, image_url, image_urls, video_url, video_urls, image_group_ids, video_group_ids, product_type, category_ids, subcategory_ids, variants, variant_groups, is_pinned, stats_public, is_active, referral_cashback_enabled, referral_cashback_percent } = body;
      if (!name?.trim()) return errResponse("Nom requis");
      const encName = await encryptAES(name.trim());
      const encDesc = description ? await encryptAES(description) : null;
      const { data: maxOrder } = await supabase.from("products").select("sort_order").order("sort_order", { ascending: false }).limit(1).maybeSingle();
      const vids = Array.isArray(video_urls) ? video_urls.filter((u: unknown) => typeof u === "string" && u) : [];
      const imgs = Array.isArray(image_urls) ? image_urls.filter((u: unknown) => typeof u === "string" && u) : [];
      const primaryImg = image_url || imgs[0] || null;
      const { data: newProd, error } = await supabase.from("products").insert({
        name: encName,
        description: encDesc,
        price: price || 0,
        image_url: primaryImg,
        image_urls: imgs,
        video_url: video_url || vids[0] || null,
        video_urls: vids,
        image_group_ids: new Array(imgs.length).fill(""),
        video_group_ids: new Array(vids.length).fill(""),
        product_type: product_type || "MEET-UP",
        is_pinned: !!is_pinned,
        stats_public: !!stats_public,
        
        is_active: is_active !== false,
        referral_cashback_enabled: !!referral_cashback_enabled,
        referral_cashback_percent: Math.max(0, Math.min(100, Number(referral_cashback_percent) || 0)),
        sort_order: (maxOrder?.sort_order ?? 0) + 1,
      }).select("id").single();
      if (error) throw error;
      const prodId = newProd.id;
      if (Array.isArray(category_ids) && category_ids.length > 0) {
        await supabase.from("product_categories").insert(category_ids.map((cid: string) => ({ product_id: prodId, category_id: cid })));
      }
      if (Array.isArray(subcategory_ids) && subcategory_ids.length > 0) {
        await supabase.from("product_subcategories").insert(subcategory_ids.map((sid: string) => ({ product_id: prodId, subcategory_id: sid })));
      }
      const groupMap = await saveVariantGroups(supabase, prodId, variants, variant_groups);
      // Translate group keys (client_ids) to new db ids and persist on the product row
      const imgGroups = translateGroupKeys(image_group_ids, groupMap, imgs.length);
      const vidGroups = translateGroupKeys(video_group_ids, groupMap, vids.length);
      await supabase.from("products").update({
        image_group_ids: imgGroups,
        video_group_ids: vidGroups,
      }).eq("id", prodId);
      return ({ success: true, id: prodId });
    }

    // --- UPDATE PRODUCT ---
    if (action === "update_product") {
      const { id, name, description, price, image_url, image_urls, video_url, video_urls, image_group_ids, video_group_ids, product_type, category_ids, subcategory_ids, variants, variant_groups, is_pinned, stats_public, is_active, referral_cashback_enabled, referral_cashback_percent } = body;
      if (!id) return errResponse("ID manquant");
      const updates: Record<string, unknown> = {};
      let finalImgs: string[] | null = null;
      let finalVids: string[] | null = null;
      if (name !== undefined) updates.name = await encryptAES(name.trim());
      if (description !== undefined) updates.description = description ? await encryptAES(description) : null;
      if (price !== undefined) updates.price = price;
      if (image_urls !== undefined) {
        const imgs = Array.isArray(image_urls) ? image_urls.filter((u: unknown) => typeof u === "string" && u) : [];
        updates.image_urls = imgs;
        finalImgs = imgs;
        if (image_url === undefined) updates.image_url = imgs[0] || null;
      }
      if (image_url !== undefined) updates.image_url = image_url || null;
      if (video_url !== undefined) updates.video_url = video_url || null;
      if (video_urls !== undefined) {
        const vids = Array.isArray(video_urls) ? video_urls.filter((u: unknown) => typeof u === "string" && u) : [];
        updates.video_urls = vids;
        finalVids = vids;
        if (video_url === undefined) updates.video_url = vids[0] || null;
      }
      if (product_type !== undefined) updates.product_type = product_type;
      if (is_pinned !== undefined) updates.is_pinned = !!is_pinned;
      if (stats_public !== undefined) updates.stats_public = !!stats_public;
      
      if (is_active !== undefined) updates.is_active = !!is_active;
      if (referral_cashback_enabled !== undefined) updates.referral_cashback_enabled = !!referral_cashback_enabled;
      if (referral_cashback_percent !== undefined) updates.referral_cashback_percent = Math.max(0, Math.min(100, Number(referral_cashback_percent) || 0));
      if (Object.keys(updates).length > 0) {
        const { error } = await supabase.from("products").update(updates).eq("id", id);
        if (error) throw error;
      }
      if (Array.isArray(category_ids)) {
        await supabase.from("product_categories").delete().eq("product_id", id);
        if (category_ids.length > 0) {
          await supabase.from("product_categories").insert(category_ids.map((cid: string) => ({ product_id: id, category_id: cid })));
        }
      }
      if (Array.isArray(subcategory_ids)) {
        await supabase.from("product_subcategories").delete().eq("product_id", id);
        if (subcategory_ids.length > 0) {
          await supabase.from("product_subcategories").insert(subcategory_ids.map((sid: string) => ({ product_id: id, subcategory_id: sid })));
        }
      }
      if (Array.isArray(variants) || Array.isArray(variant_groups)) {
        const groupMap = await saveVariantGroups(supabase, id, variants, variant_groups);
        // Update the parallel media→group arrays on the product row
        const groupUpdates: Record<string, unknown> = {};
        if (Array.isArray(image_group_ids) || finalImgs !== null) {
          const len = finalImgs !== null ? finalImgs.length : (Array.isArray(image_group_ids) ? image_group_ids.length : 0);
          groupUpdates.image_group_ids = translateGroupKeys(image_group_ids, groupMap, len);
        }
        if (Array.isArray(video_group_ids) || finalVids !== null) {
          const len = finalVids !== null ? finalVids.length : (Array.isArray(video_group_ids) ? video_group_ids.length : 0);
          groupUpdates.video_group_ids = translateGroupKeys(video_group_ids, groupMap, len);
        }
        if (Object.keys(groupUpdates).length > 0) {
          await supabase.from("products").update(groupUpdates).eq("id", id);
        }
      } else if (Array.isArray(image_group_ids) || Array.isArray(video_group_ids)) {
        // Variant groups untouched: just persist the assignments as-is (db ids)
        const groupUpdates: Record<string, unknown> = {};
        if (Array.isArray(image_group_ids)) {
          const len = finalImgs !== null ? finalImgs.length : image_group_ids.length;
          groupUpdates.image_group_ids = (image_group_ids as unknown[]).slice(0, len).map((v) => typeof v === "string" ? v : "");
          // pad if necessary
          while ((groupUpdates.image_group_ids as string[]).length < len) (groupUpdates.image_group_ids as string[]).push("");
        }
        if (Array.isArray(video_group_ids)) {
          const len = finalVids !== null ? finalVids.length : video_group_ids.length;
          groupUpdates.video_group_ids = (video_group_ids as unknown[]).slice(0, len).map((v) => typeof v === "string" ? v : "");
          while ((groupUpdates.video_group_ids as string[]).length < len) (groupUpdates.video_group_ids as string[]).push("");
        }
        if (Object.keys(groupUpdates).length > 0) {
          await supabase.from("products").update(groupUpdates).eq("id", id);
        }
      }
      return okResponse();
    }

    // --- DELETE PRODUCT ---
    if (action === "delete_product") {
      const { id } = body;
      if (!id) return errResponse("ID manquant");
      const { error } = await supabase.from("products").delete().eq("id", id);
      if (error) throw error;
      return okResponse();
    }

    // --- CATEGORY MANAGEMENT ---
    if (action === "add_category") {
      const { name } = body;
      if (!name?.trim()) return errResponse("Nom requis");
      const encName = await encryptAES(name.trim());
      const { data: maxOrder } = await supabase.from("categories").select("sort_order").order("sort_order", { ascending: false }).limit(1).maybeSingle();
      const { data: created, error } = await supabase
        .from("categories")
        .insert({ name: encName, sort_order: (maxOrder?.sort_order ?? 0) + 1 })
        .select("id, sort_order")
        .single();
      if (error) throw error;

      // Le nouveau menu est immédiatement utilisable par tous les moyens de contact existants.
      let contactsUpdated = 0;
      try {
        const { data: contacts, error: listErr } = await supabase
          .from("telegram_contact_links")
          .select("id, category_ids");
        if (listErr) throw listErr;
        for (const c of (contacts || []) as any[]) {
          const current: string[] = Array.isArray(c.category_ids) ? c.category_ids.filter((x: unknown) => typeof x === "string") : [];
          if (current.includes(created.id)) continue;
          const next = [...new Set([...current, created.id])];
          const { error: upErr } = await supabase
            .from("telegram_contact_links")
            .update({ category_ids: next })
            .eq("id", c.id);
          if (upErr) throw upErr;
          contactsUpdated++;
        }
      } catch (e: any) {
        // Annulation complète : pas de succès partiel.
        await supabase.from("categories").delete().eq("id", created.id);
        return errResponse(
          `Le menu n'a pas pu être associé aux moyens de contact : ${e?.message || "erreur inconnue"}. Aucune modification n'a été conservée.`,
        );
      }

      return { success: true, category: { id: created.id, name: name.trim(), sort_order: created.sort_order }, contacts_updated: contactsUpdated };
    }


    if (action === "rename_category" || action === "update_category") {
      const { id, name, image_url, icon, description } = body;
      if (!id) return errResponse("ID manquant");
      const updates: Record<string, unknown> = {};
      if (typeof name === "string" && name.trim()) {
        updates.name = await encryptAES(name.trim());
      }
      if (image_url !== undefined) updates.image_url = image_url || null;
      if (icon !== undefined) updates.icon = icon || null;
      if (description !== undefined) updates.description = description || null;
      if (Object.keys(updates).length === 0) return errResponse("Aucun champ à mettre à jour");
      const { error } = await supabase.from("categories").update(updates).eq("id", id);
      if (error) throw error;
      return okResponse();
    }

    if (action === "get_category_settings") {
      const { id } = body;
      if (!id) return errResponse("ID manquant");
      const { data, error } = await supabase
        .from("categories")
        .select("id, exclusive_cart, reseller_hidden")
        .eq("id", id)
        .maybeSingle();
      if (error) throw error;
      if (!data) return errResponse("Menu introuvable");
      return ({ success: true, settings: data });
    }

    if (action === "update_category_settings") {
      const { id, exclusive_cart, reseller_hidden } = body;
      if (!id) return errResponse("ID manquant");
      const updates: Record<string, unknown> = {};
      if (exclusive_cart !== undefined) updates.exclusive_cart = !!exclusive_cart;
      if (reseller_hidden !== undefined) updates.reseller_hidden = !!reseller_hidden;
      if (Object.keys(updates).length === 0) return errResponse("Aucun champ à mettre à jour");
      const { error } = await supabase.from("categories").update(updates).eq("id", id);
      if (error) throw error;
      return okResponse();
    }

    if (action === "delete_category") {
      const { id } = body;
      if (!id) return errResponse("ID manquant");
      const { error } = await supabase.from("categories").delete().eq("id", id);
      if (error) throw error;
      return okResponse();
    }

    // --- SUBCATEGORY MANAGEMENT ---
    if (action === "add_subcategory") {
      const { category_id, name } = body;
      if (!category_id || !name?.trim()) return errResponse("Paramètres manquants");
      const encName = await encryptAES(name.trim());
      const { data: maxOrder } = await supabase.from("subcategories").select("sort_order").order("sort_order", { ascending: false }).limit(1).maybeSingle();
      const { error } = await supabase.from("subcategories").insert({ category_id, name: encName, sort_order: (maxOrder?.sort_order ?? 0) + 1 });
      if (error) throw error;
      return okResponse();
    }

    if (action === "delete_subcategory") {
      const { id } = body;
      if (!id) return errResponse("ID manquant");
      const { error } = await supabase.from("subcategories").delete().eq("id", id);
      if (error) throw error;
      return okResponse();
    }

    if (action === "upload_product_image") {
      const { image_base64, file_name, content_type } = body;
      if (!image_base64 || !file_name) return errResponse("Image requise");
      const binary = atob(image_base64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      const path = `${crypto.randomUUID()}-${file_name}`;
      const { error } = await supabase.storage.from("product-images").upload(path, bytes, { contentType: content_type || "image/jpeg", cacheControl: "31536000, immutable" });
      if (error) throw error;
      const { data: urlData } = supabase.storage.from("product-images").getPublicUrl(path);
      return ({ success: true, url: urlData.publicUrl });
    }

    if (action === "upload_product_video") {
      const { video_base64, file_name, content_type } = body;
      if (!video_base64 || !file_name) return errResponse("Vidéo requise");
      const binary = atob(video_base64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      const path = `videos/${crypto.randomUUID()}-${file_name}`;
      const { error } = await supabase.storage.from("product-images").upload(path, bytes, { contentType: content_type || "video/mp4", cacheControl: "31536000, immutable" });
      if (error) throw error;
      const { data: urlData } = supabase.storage.from("product-images").getPublicUrl(path);
      return ({ success: true, url: urlData.publicUrl });
    }

    // Génère une URL signée pour upload direct (jusqu'à 1 Go) au storage,
    // contournant la limite de payload des Edge Functions.
    if (action === "create_product_video_upload_url") {
      const { file_name } = body;
      if (!file_name) return errResponse("file_name requis");
      const safeName = String(file_name).replace(/[^a-zA-Z0-9._-]/g, "_").slice(-120);
      const path = `videos/${crypto.randomUUID()}-${safeName}`;
      const { data: signed, error } = await supabase.storage
        .from("product-images")
        .createSignedUploadUrl(path);
      if (error || !signed) return errResponse(error?.message || "Impossible de créer l'URL d'upload");
      const { data: urlData } = supabase.storage.from("product-images").getPublicUrl(path);
      return ({
          success: true,
          path,
          token: (signed as any).token,
          signedUrl: (signed as any).signedUrl,
          // Upload direct (PUT sur l'URL signée) — jamais utilisable en lecture.
          upload_url: (signed as any).signedUrl,
          method: "PUT",
          headers: { "x-upsert": "true" },
          // URL de lecture publique et durable (bucket public).
          public_url: urlData.publicUrl,
          url: urlData.publicUrl,
        });
    }

    if (action === "create_product_image_upload_url") {
      const { file_name } = body;
      if (!file_name) return errResponse("file_name requis");
      const safeName = String(file_name).replace(/[^a-zA-Z0-9._-]/g, "_").slice(-120);
      const path = `images/${crypto.randomUUID()}-${safeName}`;
      const { data: signed, error } = await supabase.storage
        .from("product-images")
        .createSignedUploadUrl(path);
      if (error || !signed) return errResponse(error?.message || "Impossible de créer l'URL d'upload");
      const { data: urlData } = supabase.storage.from("product-images").getPublicUrl(path);
      return ({
          success: true,
          path,
          token: (signed as any).token,
          signedUrl: (signed as any).signedUrl,
          // Upload direct (PUT sur l'URL signée) — jamais utilisable en lecture.
          upload_url: (signed as any).signedUrl,
          method: "PUT",
          headers: { "x-upsert": "true" },
          // URL de lecture publique et durable (bucket public).
          public_url: urlData.publicUrl,
          url: urlData.publicUrl,
        });
    }

    // --- CATEGORY SHIPPING METHODS ---
    if (action === "set_category_shipping") {
      const { category_id, shipping_method_ids } = body;
      if (!category_id) return errResponse("category_id requis");
      await supabase.from("category_shipping_methods").delete().eq("category_id", category_id);
      if (Array.isArray(shipping_method_ids) && shipping_method_ids.length > 0) {
        const { error } = await supabase.from("category_shipping_methods").insert(
          shipping_method_ids.map((smId: string) => ({ category_id, shipping_method_id: smId }))
        );
        if (error) throw error;
      }
      return okResponse();
    }

    // LIST ORDERS (admin)
    if (action === "user_order_history") {
      const target_user_id = body.target_user_id;
      if (!target_user_id) {
        return ({ success: false, error: "target_user_id requis" });
      }
      const { data: orders, error: ordErr } = await supabase
        .from("orders")
        .select("id, total, status, created_at, payment_method, archived_at")
        .eq("user_id", target_user_id)
        .order("created_at", { ascending: false })
        .limit(500);
      if (ordErr) throw ordErr;

      const paid = (orders || []).filter((o: any) => o.status === "payee" || o.status === "livree");
      const totalSpent = paid.reduce((s: number, o: any) => s + Number(o.total || 0), 0);

      // items per order
      const orderIds = (orders || []).map((o: any) => o.id);
      const itemsMap: Record<string, any[]> = {};
      if (orderIds.length > 0) {
        const { data: allItems } = await supabase
          .from("order_items")
          .select("id, order_id, product_name, variant_label, quantity, price")
          .in("order_id", orderIds);
        for (const it of allItems || []) {
          if (!itemsMap[it.order_id]) itemsMap[it.order_id] = [];
          itemsMap[it.order_id].push(it);
        }
      }
      const enriched = (orders || []).map((o: any) => ({ ...o, items: itemsMap[o.id] || [] }));

      // points balance + referral counts (app + telegram via linked chat_id)
      const { data: uRow } = await supabase
        .from("app_users")
        .select("points_balance, telegram_id")
        .eq("id", target_user_id)
        .maybeSingle();
      const points_balance = Number((uRow as any)?.points_balance || 0);
      const linkedTg = (uRow as any)?.telegram_id ? Number((uRow as any).telegram_id) : null;

      // Referrals tracked in telegram_interactions (both by user_id and by linked chat_id)
      const { count: byUser } = await supabase
        .from("telegram_interactions")
        .select("chat_id", { count: "exact", head: true })
        .eq("referred_by_user_id", target_user_id);
      let byChat = 0;
      if (linkedTg) {
        const { count } = await supabase
          .from("telegram_interactions")
          .select("chat_id", { count: "exact", head: true })
          .eq("referred_by_chat_id", linkedTg)
          .or(`referred_by_user_id.is.null,referred_by_user_id.neq.${target_user_id}`);
        byChat = Number(count || 0);
      }
      const referral_count = Number(byUser || 0) + byChat;


      return ({
        success: true,
        total_spent: totalSpent,
        order_count: paid.length,
        total_orders: (orders || []).length,
        points_balance,
        referral_count,
        orders: enriched,
      });
    }


    if (action === "list_orders") {
      const archivedOnly = !!body.archived;
      let q = supabase
        .from("orders")
        .select("id, user_id, total, status, created_at, archived_at, payment_method")
        .order("created_at", { ascending: false })
        .limit(200);
      if (archivedOnly) q = q.not("archived_at", "is", null);
      else q = q.is("archived_at", null);
      const { data: orders, error: ordErr } = await q;

      if (ordErr) throw ordErr;

      // Get usernames + verified status
      const userIds = [...new Set((orders || []).map((o: any) => o.user_id))];
      let usersMap: Record<string, { username: string; is_verified: boolean }> = {};
      if (userIds.length > 0) {
        const { data: users } = await supabase
          .from("app_users")
          .select("id, username, is_verified")
          .in("id", userIds);
        for (const u of users || []) {
          usersMap[u.id] = {
            username: u.username,
            is_verified: !!u.is_verified,
          };
        }
      }

      // Get order items
      const orderIds = (orders || []).map((o: any) => o.id);
      let itemsMap: Record<string, any[]> = {};
      if (orderIds.length > 0) {
        const { data: allItems } = await supabase
          .from("order_items")
          .select("id, order_id, product_id, product_name, variant_label, quantity, price")
          .in("order_id", orderIds);
        for (const item of allItems || []) {
          if (!itemsMap[item.order_id]) itemsMap[item.order_id] = [];
          itemsMap[item.order_id].push(item);
        }
      }

      // Resolve product types for MEET-UP detection + reseller origin labels
      const productIds = [...new Set((Object.values(itemsMap).flat() as any[]).map((i) => i.product_id).filter(Boolean))];
      let productTypeMap: Record<string, string> = {};
      let productResellerMap: Record<string, string> = {};
      if (productIds.length > 0) {
        const { data: products } = await supabase
          .from("products")
          .select("id, product_type, reseller_source_id, reseller_meta")
          .in("id", productIds);
        const srcIds = [...new Set((products || []).map((p: any) => p.reseller_source_id).filter(Boolean))];
        let srcLabels: Record<string, string> = {};
        if (srcIds.length > 0) {
          const { data: srcs } = await supabase
            .from("reseller_sources")
            .select("id, label")
            .in("id", srcIds);
          for (const s of srcs || []) srcLabels[s.id] = s.label;
        }
        for (const p of products || []) {
          productTypeMap[p.id] = p.product_type || "";
          const meta = (p.reseller_meta || {}) as any;
          const label = (p.reseller_source_id ? srcLabels[p.reseller_source_id] : null)
            || meta.supplier_label || meta.source_label || null;
          if (label) productResellerMap[p.id] = String(label);
        }
      }


      // Get tickets for orders
      let ticketsMap: Record<string, { id: string; status: string; message_count: number }> = {};
      if (orderIds.length > 0) {
        const { data: tickets } = await supabase
          .from("support_tickets")
          .select("id, order_id, status")
          .in("order_id", orderIds);

        // Count messages per ticket
        const ticketIds = (tickets || []).map((t: any) => t.id);
        let msgCountMap: Record<string, number> = {};
        if (ticketIds.length > 0) {
          const { data: msgs } = await supabase
            .from("ticket_messages")
            .select("ticket_id")
            .in("ticket_id", ticketIds);
          for (const m of msgs || []) {
            msgCountMap[m.ticket_id] = (msgCountMap[m.ticket_id] || 0) + 1;
          }
        }

        for (const t of tickets || []) {
          ticketsMap[t.order_id] = {
            id: t.id,
            status: t.status,
            message_count: msgCountMap[t.id] || 0,
          };
        }
      }

      const enriched = (orders || []).map((o: any) => {
        const orderItems = (itemsMap[o.id] || []).map((item: any) => ({
          ...item,
          reseller_label: productResellerMap[item.product_id] || null,
        }));
        const hasMeetup = orderItems.some((item: any) => {
          const pt = productTypeMap[item.product_id] || "";
          return pt === "MEET-UP" || pt === "LIVRAISON"
            || pt.split(",").map((s: string) => s.trim()).some((t: string) => t === "MEET-UP" || t === "LIVRAISON");
        });

        const resellerLabels = [...new Set(
          orderItems.map((item: any) => item.reseller_label).filter(Boolean),
        )];

        return {
          ...o,
          username: usersMap[o.user_id]?.username || "Inconnu",
          is_verified: usersMap[o.user_id]?.is_verified || false,
          has_meetup: hasMeetup,
          reseller_labels: resellerLabels,
          items: orderItems,
          ticket: ticketsMap[o.id] || null,
        };
      });


      return ({ success: true, orders: enriched });
    }

    // UPDATE ORDER STATUS (admin)
    if (action === "update_order_status") {
      const { order_id, status } = body;
      if (!order_id || !status) return errResponse("Paramètres manquants");
      const validStatuses = ["en_attente", "payee", "livree", "annulee"];
      if (!validStatuses.includes(status)) return errResponse("Statut invalide");
      const { error } = await supabase
        .from("orders")
        .update({ status })
        .eq("id", order_id);
      if (error) throw error;

      // Le paiement du fournisseur revendeur est désormais 100% manuel
      // (bouton "Payer le revendeur" dans Reseller → Achats).
      // En revanche, la commande est transmise automatiquement au revendeur
      // dès qu'elle passe en payée / livrée (le bouton manuel reste dispo).
      if (status === "payee" || status === "livree") {
        await autoForwardPaidOrder(supabase, order_id);
      }
      // Informe les fournisseurs revendeurs de l'état final : ils ne peuvent
      // plus modifier le suivi une fois la commande livrée ou annulée.
      if (status === "livree" || status === "annulee") {
        await notifySuppliersOrderStatus(supabase, order_id, status === "livree" ? "livrée" : "annulée");
      }





      // Notify user via Telegram (fire-and-forget)
      const { data: orderData } = await supabase.from("orders").select("user_id").eq("id", order_id).maybeSingle();
      if (orderData?.user_id) {
        const statusLabels: Record<string, string> = { en_attente: "En attente", payee: "Payée", livree: "Livrée", annulee: "Annulée" };
        notifyUser(orderData.user_id, "order_status_changed", {
          order_id_short: order_id.slice(0, 8),
          new_status: statusLabels[status] || status,
        }, {
          text: "📦 Voir ma commande",
          url: `${siteBaseUrl()}/?tab=contact&orders=1`,
        });
      }

      return okResponse();
    }

    // ARCHIVE / UNARCHIVE ORDER
    if (action === "archive_order" || action === "unarchive_order") {
      const { order_id } = body;
      if (!order_id) return errResponse("order_id requis");
      const archived_at = action === "archive_order" ? new Date().toISOString() : null;
      const { error } = await supabase
        .from("orders")
        .update({ archived_at })
        .eq("id", order_id);
      if (error) throw error;
      return okResponse();
    }

    if (action === "reorder_products") {
      const { product_ids } = body;
      if (!Array.isArray(product_ids) || product_ids.length === 0) {
        return errResponse("product_ids requis");
      }
      for (let i = 0; i < product_ids.length; i++) {
        await supabase
          .from("products")
          .update({ sort_order: i })
          .eq("id", product_ids[i]);
      }
      return okResponse();
    }

    // REORDER CATEGORIES
    if (action === "reorder_categories") {
      const { category_ids } = body;
      if (!Array.isArray(category_ids) || category_ids.length === 0) {
        return errResponse("category_ids requis");
      }
      for (let i = 0; i < category_ids.length; i++) {
        await supabase.from("categories").update({ sort_order: i }).eq("id", category_ids[i]);
      }
      return okResponse();
    }

    // REORDER SUBCATEGORIES
    if (action === "reorder_subcategories") {
      const { subcategory_ids } = body;
      if (!Array.isArray(subcategory_ids) || subcategory_ids.length === 0) {
        return errResponse("subcategory_ids requis");
      }
      for (let i = 0; i < subcategory_ids.length; i++) {
        await supabase.from("subcategories").update({ sort_order: i }).eq("id", subcategory_ids[i]);
      }
      return okResponse();
    }

    // --- SHIPPING METHODS ---
    if (action === "list_shipping") {
      const { data, error } = await supabase.from("shipping_methods").select("*").order("sort_order");
      if (error) throw error;
      return ({ success: true, shipping_methods: data });
    }

    if (action === "add_shipping") {
      const { title, description, price, delivery_time, form_fields } = body;
      if (!title?.trim()) return errResponse("Titre requis");
      const { data: maxOrder } = await supabase.from("shipping_methods").select("sort_order").order("sort_order", { ascending: false }).limit(1).maybeSingle();
      const { error } = await supabase.from("shipping_methods").insert({
        title: title.trim(),
        description: (description || "").trim(),
        price: price || 0,
        delivery_time: (delivery_time || "").trim(),
        sort_order: (maxOrder?.sort_order ?? 0) + 1,
        form_fields: Array.isArray(form_fields) ? form_fields : [],
      });
      if (error) throw error;
      return okResponse();
    }

    if (action === "update_shipping") {
      const { id, title, description, price, delivery_time, is_active, form_fields } = body;
      if (!id) return errResponse("ID manquant");
      const updates: Record<string, unknown> = {};
      if (title !== undefined) updates.title = title.trim();
      if (description !== undefined) updates.description = description.trim();
      if (price !== undefined) updates.price = price;
      if (delivery_time !== undefined) updates.delivery_time = delivery_time.trim();
      if (is_active !== undefined) updates.is_active = is_active;
      if (form_fields !== undefined) updates.form_fields = Array.isArray(form_fields) ? form_fields : [];
      if (Object.keys(updates).length > 0) {
        const { error } = await supabase.from("shipping_methods").update(updates).eq("id", id);
        if (error) throw error;
      }
      return okResponse();
    }

    if (action === "delete_shipping") {
      const { id } = body;
      if (!id) return errResponse("ID manquant");
      const { error } = await supabase.from("shipping_methods").delete().eq("id", id);
      if (error) throw error;
      return okResponse();
    }

    if (action === "reorder_shipping") {
      const { shipping_ids } = body;
      if (!Array.isArray(shipping_ids) || shipping_ids.length === 0) return errResponse("shipping_ids requis");
      for (let i = 0; i < shipping_ids.length; i++) {
        await supabase.from("shipping_methods").update({ sort_order: i }).eq("id", shipping_ids[i]);
      }
      return okResponse();
    }

    // ==================== COUPONS ====================

    if (action === "list_coupons") {
      const { data, error } = await supabase
        .from("coupons")
        .select("*")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return ({ success: true, coupons: data || [] });
    }

    // --- API SOURCES PER PRODUCT (admin only) ---
    if (action === "list_product_api_sources") {
      const [prodsRes, srcRes] = await Promise.all([
        supabase
          .from("products")
          .select("id,kinguin_product_id,bitrefill_product_id,cbdeau_product_id,reseller_source_id,reseller_meta"),
        supabase.from("reseller_sources").select("id,label"),
      ]);
      if (prodsRes.error) throw prodsRes.error;
      const srcMap = new Map<string, string>((srcRes.data || []).map((s: any) => [s.id, s.label]));
      const sources: Record<string, { kind: string; label: string; markup_percent?: number; cost_price?: number; variant_costs?: Record<string, number> }> = {};
      for (const p of (prodsRes.data || []) as any[]) {
        if (p.reseller_source_id || p.reseller_meta) {
          const meta = p.reseller_meta || {};
          sources[p.id] = {
            kind: "reseller",
            label: srcMap.get(p.reseller_source_id) || meta.supplier_label || "API Revendeur",
            markup_percent: meta.markup_percent != null ? Number(meta.markup_percent) : undefined,
            cost_price: meta.reseller_price != null ? Number(meta.reseller_price) : undefined,
            variant_costs: meta.variant_costs && typeof meta.variant_costs === "object" ? meta.variant_costs : undefined,
          };
        } else if (p.kinguin_product_id) {
          sources[p.id] = { kind: "kinguin", label: "Kinguin" };
        } else if (p.bitrefill_product_id) {
          sources[p.id] = { kind: "bitrefill", label: "Bitrefill" };
        } else if (p.cbdeau_product_id) {
          sources[p.id] = { kind: "cbdeau", label: "CBD Eau" };
        }
      }
      // Kinguin peut n'être lié qu'au niveau des variantes
      const { data: vars } = await supabase
        .from("product_variants")
        .select("product_id,kinguin_product_id")
        .not("kinguin_product_id", "is", null);
      for (const v of (vars || []) as any[]) {
        if (!sources[v.product_id]) sources[v.product_id] = { kind: "kinguin", label: "Kinguin" };
      }
      return ({ success: true, sources });
    }


    if (action === "list_products_simple") {
      const { data, error } = await supabase
        .from("products")
        .select("id, name")
        .order("sort_order", { ascending: true });
      if (error) throw error;
      const decrypted = await Promise.all(
        (data || []).map(async (p: any) => {
          try { return { id: p.id, name: await decryptAES(p.name) }; }
          catch { return { id: p.id, name: p.name }; }
        })
      );
      return ({ success: true, products: decrypted });
    }

    if (action === "create_coupon") {
      const { code, discount_type, discount_value, usage_limit, scope, product_ids, is_active } = body;
      if (!code || !discount_type || !discount_value) return errResponse("Données manquantes");
      const { error } = await supabase.from("coupons").insert({
        code: code.trim().toUpperCase(),
        discount_type,
        discount_value: Number(discount_value),
        usage_limit: usage_limit || "unlimited",
        scope: scope || "cart",
        product_ids: product_ids || [],
        is_active: is_active !== false,
      });
      if (error) {
        if (error.code === "23505") return errResponse("Ce code existe déjà");
        throw error;
      }
      return okResponse();
    }

    if (action === "update_coupon") {
      const { coupon_id, code, discount_type, discount_value, usage_limit, scope, product_ids, is_active } = body;
      if (!coupon_id) return errResponse("ID manquant");
      const { error } = await supabase.from("coupons").update({
        code: code?.trim().toUpperCase(),
        discount_type,
        discount_value: Number(discount_value),
        usage_limit,
        scope,
        product_ids: product_ids || [],
        is_active,
      }).eq("id", coupon_id);
      if (error) {
        if (error.code === "23505") return errResponse("Ce code existe déjà");
        throw error;
      }
      return okResponse();
    }

    if (action === "delete_coupon") {
      const { coupon_id } = body;
      if (!coupon_id) return errResponse("ID manquant");
      const { error } = await supabase.from("coupons").delete().eq("id", coupon_id);
      if (error) throw error;
      return okResponse();
    }

    // ==================== COUPONS DE RECHARGEMENT ====================

    if (action === "list_recharge_coupons") {
      const { data, error } = await supabase
        .from("recharge_coupons")
        .select("id, code, amount_eur, coupon_type, batch_id, is_active, expires_at, created_at, redeemed_by, redeemed_at, assigned_to, assigned_at")
        .order("created_at", { ascending: false })
        .limit(2000);
      if (error) throw error;
      const rows = (data || []) as any[];
      const userIds = Array.from(new Set(rows.flatMap((r) => [r.redeemed_by, r.assigned_to]).filter(Boolean)));
      const names = new Map<string, string>();
      if (userIds.length > 0) {
        const { data: users } = await supabase.from("app_users").select("id, username").in("id", userIds);
        for (const u of (users || []) as any[]) names.set(u.id, u.username || "—");
      }
      return ({
        success: true,
        coupons: rows.map((r) => ({
          ...r,
          redeemed_username: r.redeemed_by ? names.get(r.redeemed_by) || "—" : null,
          assigned_username: r.assigned_to ? names.get(r.assigned_to) || "—" : null,
        })),
      });

    }

    if (action === "generate_recharge_coupons") {
      const count = Math.floor(Number(body.count ?? 1));
      const amount = Number(body.amount_eur);
      const prefixRaw = typeof body.prefix === "string" ? body.prefix.trim().toUpperCase() : "";
      const prefix = prefixRaw.replace(/[^A-Z0-9-]/g, "").slice(0, 12);
      const expiresAt = body.expires_at ? new Date(body.expires_at).toISOString() : null;
      const allowedTypes = ["wallet_recharge", "member_welcome"];
      const couponType = allowedTypes.includes(String(body.coupon_type || "")) ? String(body.coupon_type) : "wallet_recharge";
      if (!Number.isFinite(count) || count < 1 || count > 500) return errResponse("Quantité invalide (1-500)");
      if (!Number.isFinite(amount) || amount <= 0 || amount > 100000) return errResponse("Montant invalide");

      const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
      const randomCode = () => {
        const bytes = crypto.getRandomValues(new Uint8Array(16));
        let out = "";
        for (let i = 0; i < 16; i++) {
          out += ALPHABET[bytes[i]! % ALPHABET.length];
          if (i === 3 || i === 7 || i === 11) out += "-";
        }
        return prefix ? `${prefix}-${out}` : out;
      };

      const batchId = crypto.randomUUID();
      const rows = Array.from({ length: count }, () => ({
        code: randomCode(),
        amount_eur: Math.round(amount * 100) / 100,
        coupon_type: couponType,
        batch_id: batchId,
        expires_at: expiresAt,
        created_by: admin?.id && admin.id !== "bridge" ? admin.id : null,
      }));

      const { data, error } = await supabase
        .from("recharge_coupons")
        .insert(rows)
        .select("id, code, amount_eur, coupon_type");
      if (error) throw error;
      return ({ success: true, batch_id: batchId, coupons: data || [] });
    }

    if (action === "update_recharge_coupon") {
      const { coupon_id, is_active, expires_at } = body;
      if (!coupon_id) return errResponse("ID manquant");
      const patch: Record<string, unknown> = {};
      if (typeof is_active === "boolean") patch["is_active"] = is_active;
      if (expires_at !== undefined) patch["expires_at"] = expires_at ? new Date(expires_at).toISOString() : null;
      if (Object.keys(patch).length === 0) return errResponse("Rien à modifier");
      const { error } = await supabase
        .from("recharge_coupons")
        .update(patch)
        .eq("id", coupon_id)
        .is("redeemed_at", null);
      if (error) throw error;
      return okResponse();
    }

    if (action === "delete_recharge_coupon") {
      const { coupon_id, batch_id } = body;
      if (!coupon_id && !batch_id) return errResponse("ID manquant");
      let q = supabase.from("recharge_coupons").delete().is("redeemed_at", null);
      q = coupon_id ? q.eq("id", coupon_id) : q.eq("batch_id", batch_id);
      const { error } = await q;
      if (error) throw error;
      return okResponse();
    }



    if (action === "list_payment_methods") {
      let { data, error } = await supabase
        .from("payment_methods")
        .select("id, code, label, is_enabled, sort_order")
        .order("sort_order", { ascending: true });
      if (error) throw error;
      // Auto-seed defaults on fresh remixes where the seed migration didn't populate the catalog.
      if (!data || data.length === 0) {
        const defaults = [
          { code: "btc", label: "Bitcoin (BTC)", is_enabled: true, sort_order: 1 },
          { code: "ltc", label: "Litecoin (LTC)", is_enabled: true, sort_order: 2 },
          { code: "eth", label: "Ethereum (ETH)", is_enabled: true, sort_order: 3 },
          { code: "ton", label: "TON (Toncoin)", is_enabled: false, sort_order: 4 },
          { code: "pcs", label: "Coupon PCS", is_enabled: true, sort_order: 5 },
          { code: "paypal_ff", label: "PayPal Friends & Family", is_enabled: false, sort_order: 6 },
        ];
        await supabase.from("payment_methods").upsert(defaults, { onConflict: "code", ignoreDuplicates: true });
        const reread = await supabase
          .from("payment_methods")
          .select("id, code, label, is_enabled, sort_order")
          .order("sort_order", { ascending: true });
        data = reread.data || [];
      }
      return ({ success: true, methods: data || [] });
    }

    if (action === "update_payment_method") {
      const { code, is_enabled } = body;
      if (!code || typeof is_enabled !== "boolean") return errResponse("Paramètres invalides");
      const { error } = await supabase
        .from("payment_methods")
        .update({ is_enabled, updated_at: new Date().toISOString() })
        .eq("code", code);
      if (error) throw error;
      return okResponse();
    }

    if (action === "get_paypal_ff_settings") {
      const { data, error } = await supabase
        .from("paypal_ff_settings")
        .select("paypal_email, instructions, is_active, min_amount, max_amount, sandbox, ipn_only, updated_at")
        .eq("id", 1)
        .maybeSingle();
      if (error) throw error;
      const { siteBaseUrl } = await import("@/lib/server/notify-admin.server");
      const ipn_url = `${siteBaseUrl()}/api/public/paypal-ipn`;
      return ({ success: true, settings: data || null, ipn_url });
    }

    if (action === "update_paypal_ff_settings") {
      const { paypal_email, instructions, is_active, min_amount, max_amount, sandbox, ipn_only } = body || {};
      const update: Record<string, any> = { updated_at: new Date().toISOString() };
      if (paypal_email !== undefined) update.paypal_email = String(paypal_email || "").trim() || null;
      if (instructions !== undefined) update.instructions = String(instructions || "").trim() || null;
      if (is_active !== undefined) update.is_active = !!is_active;
      if (sandbox !== undefined) update.sandbox = !!sandbox;
      if (ipn_only !== undefined) update.ipn_only = !!ipn_only;
      if (min_amount !== undefined) update.min_amount = Math.max(1, Number(min_amount) || 5);
      if (max_amount !== undefined) update.max_amount = Math.max(update.min_amount || 1, Number(max_amount) || 10000);
      // Ensure row exists then update.
      await supabase.from("paypal_ff_settings").upsert({ id: 1, ...update }, { onConflict: "id" });
      // If turning on, ensure payment method enabled visibility:
      if (is_active !== undefined) {
        await supabase.from("payment_methods")
          .update({ is_enabled: !!is_active, updated_at: new Date().toISOString() })
          .eq("code", "paypal_ff");
      }
      return okResponse();
    }

    if (action === "get_min_order_settings") {
      const { data, error } = await supabase
        .from("site_settings")
        .select("min_order_enabled, min_order_amount")
        .eq("id", 1)
        .maybeSingle();
      if (error) throw error;
      return ({
          success: true,
          min_order_enabled: !!data?.min_order_enabled,
          min_order_amount: Number(data?.min_order_amount) || 0,
        });
    }

    if (action === "update_min_order_settings") {
      const { min_order_enabled, min_order_amount } = body || {};
      const update: Record<string, any> = { updated_at: new Date().toISOString() };
      if (min_order_enabled !== undefined) update.min_order_enabled = !!min_order_enabled;
      if (min_order_amount !== undefined) {
        const n = Math.max(0, Number(min_order_amount) || 0);
        update.min_order_amount = Math.round(n * 100) / 100;
      }
      const { error } = await supabase.from("site_settings").update(update).eq("id", 1);
      if (error) throw error;
      return okResponse();
    }

    if (action === "list_paypal_ipn_logs") {
      const limit = Math.min(Number(body.limit) || 100, 500);
      const { data, error } = await supabase
        .from("paypal_ipn_logs")
        .select("id, txn_id, payer_email, receiver_email, mc_gross, mc_currency, payment_status, memo, custom, matched_order_id, verification_result, reason, created_at")
        .order("created_at", { ascending: false })
        .limit(limit);
      if (error) throw error;
      return ({ success: true, logs: data || [] });
    }

    if (action === "list_paypal_ff_attempts") {
      const limit = Math.min(Number(body.limit) || 200, 500);
      const { data, error } = await supabase
        .from("paypal_ff_payment_attempts")
        .select("id, order_id, user_id, transaction_id, normalized_transaction_id, payer_email, payer_name, amount_eur, status, reason, created_at")
        .order("created_at", { ascending: false })
        .limit(limit);
      if (error) throw error;
      const userIds = Array.from(new Set((data || []).map((r: any) => r.user_id).filter(Boolean)));
      let usersMap: Record<string, string> = {};
      if (userIds.length > 0) {
        const { data: users } = await supabase.from("app_users").select("id, username").in("id", userIds);
        (users || []).forEach((u: any) => { usersMap[u.id] = u.username; });
      }
      const enriched = (data || []).map((r: any) => ({ ...r, username: usersMap[r.user_id] || "—" }));
      return ({ success: true, attempts: enriched });
    }

    if (action === "list_recharge_transactions") {
      const limit = Math.min(Number(body.limit) || 200, 500);

      // Fetch crypto invoices in parallel
      const [btcRes, ltcRes, ethRes, tonRes, pcsOrdersRes, ppffOrdersRes] = await Promise.all([
        supabase.from("invoices")
          .select("id, user_id, amount_eur, btc_amount, status, txid, confirmed_at, created_at, pending_order_id")
          .order("created_at", { ascending: false }).limit(limit),
        supabase.from("ltc_invoices")
          .select("id, user_id, amount_eur, ltc_amount, status, txid, confirmed_at, created_at, pending_order_id")
          .order("created_at", { ascending: false }).limit(limit),
        supabase.from("eth_invoices")
          .select("id, user_id, amount_eur, eth_amount, status, txid, confirmed_at, created_at, pending_order_id")
          .order("created_at", { ascending: false }).limit(limit),
        supabase.from("ton_invoices")
          .select("id, user_id, amount_eur, ton_amount, status, txid, confirmed_at, created_at, pending_order_id")
          .order("created_at", { ascending: false }).limit(limit),
        supabase.from("order_items")
          .select("id, order_id, product_name, price, created_at, orders!inner(id, user_id, status, created_at)")
          .ilike("product_name", "Rechargement PCS%")
          .order("created_at", { ascending: false }).limit(limit),
        supabase.from("orders")
          .select("id, user_id, total, status, payment_method, paypal_ff_transaction_id, paypal_ff_payer_email, paypal_ff_payer_name, paypal_ff_verified_at, created_at")
          .eq("payment_method", "paypal_ff")
          .order("created_at", { ascending: false }).limit(limit),
      ]);

      const txs: any[] = [];
      const userIds = new Set<string>();
      const pushCrypto = (method: "btc" | "ltc" | "eth" | "ton", r: any, cryptoAmount: any) => {
        userIds.add(r.user_id);
        const isOrder = !!r.pending_order_id;
        txs.push({
          id: r.id, method, user_id: r.user_id,
          amount_eur: Number(r.amount_eur), crypto_amount: cryptoAmount,
          status: r.status, txid: r.txid,
          created_at: r.created_at, confirmed_at: r.confirmed_at,
          kind: isOrder ? "order" : "wallet",
          kind_label: isOrder ? "Paiement commande" : "Rechargement wallet",
          order_id: r.pending_order_id || null,
        });
      };
      (btcRes.data || []).forEach((r: any) => pushCrypto("btc", r, r.btc_amount));
      (ltcRes.data || []).forEach((r: any) => pushCrypto("ltc", r, r.ltc_amount));
      (ethRes.data || []).forEach((r: any) => pushCrypto("eth", r, r.eth_amount));
      (tonRes.data || []).forEach((r: any) => pushCrypto("ton", r, r.ton_amount));
      (pcsOrdersRes.data || []).forEach((r: any) => {
        const o = r.orders;
        if (!o) return;
        userIds.add(o.user_id);
        txs.push({
          id: r.order_id, method: "pcs", user_id: o.user_id,
          amount_eur: Number(r.price), crypto_amount: null,
          status: o.status, txid: null,
          created_at: r.created_at, confirmed_at: o.status === "completed" ? o.created_at : null,
          kind: "wallet",
          kind_label: "Rechargement wallet (coupon PCS)",
          order_id: r.order_id,
        });
      });
      (ppffOrdersRes.data || []).forEach((o: any) => {
        userIds.add(o.user_id);
        const isRecharge = false; // unknown without order_items; we'll classify by total context below in UI
        txs.push({
          id: o.id, method: "paypal_ff", user_id: o.user_id,
          amount_eur: Number(o.total), crypto_amount: null,
          status: o.status, txid: o.paypal_ff_transaction_id || null,
          created_at: o.created_at, confirmed_at: o.paypal_ff_verified_at,
          kind: isRecharge ? "wallet" : "order",
          kind_label: "PayPal F&F",
          order_id: o.id,
          payer_email: o.paypal_ff_payer_email || null,
          payer_name: o.paypal_ff_payer_name || null,
        });
      });


      // Resolve usernames
      let usersMap: Record<string, string> = {};
      if (userIds.size > 0) {
        const { data: users } = await supabase
          .from("app_users")
          .select("id, username")
          .in("id", Array.from(userIds));
        (users || []).forEach((u: any) => { usersMap[u.id] = u.username; });
      }
      txs.forEach((t) => { t.username = usersMap[t.user_id] || "—"; });

      txs.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

      return ({ success: true, transactions: txs.slice(0, limit) });
    }

    if (action === "update_recharge_status") {
      const { method, id, status } = body;
      if (!method || !id || !status) return errResponse("Paramètres invalides");

      const cryptoStatuses = ["pending", "confirmed", "expired", "cancelled"];
      const pcsStatuses = ["open", "completed", "cancelled"];
      const orderStatuses = ["en_attente", "payee", "livree", "annulee", "remboursee"];

      let table: string | null = null;
      if (method === "btc") table = "invoices";
      else if (method === "ltc") table = "ltc_invoices";
      else if (method === "eth") table = "eth_invoices";
      else if (method === "ton") table = "ton_invoices";
      else if (method === "pcs") table = "orders";
      else if (method === "paypal_ff") table = "orders";
      if (!table) return errResponse("Méthode inconnue");

      const allowed = method === "pcs" ? pcsStatuses : (method === "paypal_ff" ? orderStatuses : cryptoStatuses);
      if (!allowed.includes(status)) return errResponse("Statut non autorisé");

      const update: Record<string, any> = { status };
      if (method !== "pcs" && (status === "confirmed")) {
        update.confirmed_at = new Date().toISOString();
      }

      // 4.101.0 — recharge crypto confirmée : crédit atomique et unique (credited_at).
      if (["invoices", "ltc_invoices", "eth_invoices", "ton_invoices"].includes(table) && status === "confirmed") {
        const { data: inv } = await supabase.from(table).select("status, pending_order_id").eq("id", id).maybeSingle();
        if (inv && !inv.pending_order_id && inv.status !== "confirmed") {
          const { data: credit, error: cErr } = await (supabase as any).rpc("credit_recharge_invoice", { _table: table, p_invoice_id: id });
          if (cErr) throw cErr;
          return { success: true, credit };
        }
      }

      const { error } = await supabase.from(table).update(update).eq("id", id);
      if (error) throw error;
      return okResponse();
    }

    // --- STOCKS (admin) ---
    const normalizeUnit = (u: unknown) => (u === "g" || u === "gram" || u === "grams" ? "g" : "unit");
    const normalizeQty = (q: unknown, unit: string) => {
      const n = Number(q);
      if (!isFinite(n)) return 0;
      if (n < 0) return 0;
      return unit === "g" ? Math.round(n * 100) / 100 : Math.floor(n);
    };

    async function logMovement(opts: {
      product_id: string;
      variant_group_id: string | null;
      movement_type: "add" | "remove" | "adjust";
      delta: number;
      total_price: number | null;
      unit: string;
      note?: string | null;
      admin_id: string;
      admin_username: string;
    }) {
      await supabase.from("stock_movements").insert({
        product_id: opts.product_id,
        variant_group_id: opts.variant_group_id,
        variant_id: null,
        movement_type: opts.movement_type,
        delta: opts.delta,
        total_price: opts.total_price,
        unit: opts.unit,
        note: opts.note || null,
        admin_user_id: opts.admin_id,
        admin_username: opts.admin_username,
      });
    }

    async function applyStockDelta(product_id: string, variant_group_id: string | null, delta: number) {
      const q = supabase.from("product_stocks").select("id,quantity").eq("product_id", product_id);
      const ex = variant_group_id ? await q.eq("variant_group_id", variant_group_id).maybeSingle() : await q.is("variant_group_id", null).is("variant_id", null).maybeSingle();
      if (ex.error) throw ex.error;
      if (ex.data?.id) {
        const next = Math.max(0, Number(ex.data.quantity || 0) + delta);
        const { error } = await supabase.from("product_stocks").update({ quantity: next }).eq("id", ex.data.id);
        if (error) throw error;
        return next;
      } else {
        const next = Math.max(0, delta);
        const { error } = await supabase.from("product_stocks").insert({ product_id, variant_group_id, variant_id: null, quantity: next });
        if (error) throw error;
        return next;
      }
    }

    async function setStockAbsolute(product_id: string, variant_group_id: string | null, qty: number) {
      const q = supabase.from("product_stocks").select("id,quantity").eq("product_id", product_id);
      const ex = variant_group_id ? await q.eq("variant_group_id", variant_group_id).maybeSingle() : await q.is("variant_group_id", null).is("variant_id", null).maybeSingle();
      if (ex.error) throw ex.error;
      const before = Number(ex.data?.quantity || 0);
      if (ex.data?.id) {
        const { error } = await supabase.from("product_stocks").update({ quantity: qty }).eq("id", ex.data.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from("product_stocks").insert({ product_id, variant_group_id, variant_id: null, quantity: qty });
        if (error) throw error;
      }
      return { before, after: qty, delta: qty - before };
    }

    if (action === "list_stocks") {
      const admin = await validateAdmin(supabase, session_token || null);
      if (!admin) return errResponse("Non autorisé", 401);
      const { data, error } = await supabase
        .from("product_stocks")
        .select("id, product_id, variant_group_id, quantity, updated_at");
      if (error) throw error;
      const stocks = (data || []).map((s: any) => ({ ...s, quantity: Number(s.quantity) || 0 }));
      return ({ success: true, stocks });
    }

    if (action === "set_stock") {
      const admin = await validateAdmin(supabase, session_token || null);
      if (!admin) return errResponse("Non autorisé", 401);
      const { product_id, variant_group_id, quantity, unit } = body;
      if (!product_id || typeof product_id !== "string") return errResponse("product_id requis");
      const u = normalizeUnit(unit);
      const qty = normalizeQty(quantity, u);
      const gId = variant_group_id && typeof variant_group_id === "string" ? variant_group_id : null;
      const adminUser = await supabase.from("app_users").select("username").eq("id", (admin as any).id).maybeSingle();
      const { delta } = await setStockAbsolute(product_id, gId, qty);
      if (delta !== 0) {
        await logMovement({
          product_id, variant_group_id: gId,
          movement_type: "adjust",
          delta,
          total_price: null,
          unit: u,
          note: "Ajustement manuel",
          admin_id: (admin as any).id,
          admin_username: adminUser.data?.username || "admin",
        });
      }
      return okResponse();
    }

    if (action === "set_stocks_bulk") {
      const admin = await validateAdmin(supabase, session_token || null);
      if (!admin) return errResponse("Non autorisé", 401);
      const { product_id, items, unit } = body;
      if (!product_id || !Array.isArray(items)) return errResponse("Paramètres invalides");
      const u = normalizeUnit(unit);
      const adminUser = await supabase.from("app_users").select("username").eq("id", (admin as any).id).maybeSingle();
      for (const it of items) {
        const itemUnit = normalizeUnit(it?.unit || u);
        const qty = normalizeQty(it?.quantity, itemUnit);
        const gId = it?.variant_group_id && typeof it.variant_group_id === "string" ? it.variant_group_id : null;
        const { delta } = await setStockAbsolute(product_id, gId, qty);
        if (delta !== 0) {
          await logMovement({
            product_id, variant_group_id: gId,
            movement_type: "adjust",
            delta,
            total_price: null,
            unit: itemUnit,
            note: "Ajustement manuel",
            admin_id: (admin as any).id,
            admin_username: adminUser.data?.username || "admin",
          });
        }
      }
      return okResponse();
    }

    if (action === "add_stock_movement") {
      const admin = await validateAdmin(supabase, session_token || null);
      if (!admin) return errResponse("Non autorisé", 401);
      const { product_id, variant_group_id, movement_type, quantity, total_price, unit, note } = body;
      if (!product_id || typeof product_id !== "string") return errResponse("product_id requis");
      if (movement_type !== "add" && movement_type !== "remove") return errResponse("movement_type invalide");
      const u = normalizeUnit(unit);
      const qty = normalizeQty(quantity, u);
      if (qty <= 0) return errResponse("Quantité invalide");
      const price = total_price === null || total_price === undefined || total_price === "" ? null : Number(total_price);
      if (price !== null && (!isFinite(price) || price < 0)) return errResponse("Prix invalide");
      const gId = variant_group_id && typeof variant_group_id === "string" ? variant_group_id : null;
      const signedDelta = movement_type === "add" ? qty : -qty;
      await applyStockDelta(product_id, gId, signedDelta);
      const adminUser = await supabase.from("app_users").select("username").eq("id", (admin as any).id).maybeSingle();
      await logMovement({
        product_id, variant_group_id: gId,
        movement_type,
        delta: signedDelta,
        total_price: price,
        unit: u,
        note: typeof note === "string" ? note.slice(0, 500) : null,
        admin_id: (admin as any).id,
        admin_username: adminUser.data?.username || "admin",
      });
      return okResponse();
    }

    if (action === "list_stock_movements") {
      const admin = await validateAdmin(supabase, session_token || null);
      if (!admin) return errResponse("Non autorisé", 401);
      const { product_id, variant_group_id, limit } = body;
      let q = supabase
        .from("stock_movements")
        .select("id, product_id, variant_group_id, variant_id, movement_type, delta, total_price, unit, note, admin_username, created_at")
        .order("created_at", { ascending: false })
        .limit(Math.min(Math.max(Number(limit) || 200, 1), 1000));
      if (product_id && typeof product_id === "string") q = q.eq("product_id", product_id);
      if (variant_group_id && typeof variant_group_id === "string") q = q.eq("variant_group_id", variant_group_id);
      const { data, error } = await q;
      if (error) throw error;
      const movements = (data || []).map((m: any) => ({
        ...m,
        delta: Number(m.delta) || 0,
        total_price: m.total_price !== null && m.total_price !== undefined ? Number(m.total_price) : null,
      }));
      return ({ success: true, movements });
    }

    if (action === "reset_product_stock_pnl") {
      const admin = await validateAdmin(supabase, session_token || null);
      if (!admin) return errResponse("Non autorisé", 401);
      const { product_id } = body;
      if (!product_id || typeof product_id !== "string") return errResponse("product_id requis");
      const { error } = await supabase
        .from("stock_movements")
        .update({ total_price: null })
        .eq("product_id", product_id);
      if (error) throw error;
      return okResponse();
    }

    if (action === "set_product_unit") {
      const admin = await validateAdmin(supabase, session_token || null);
      if (!admin) return errResponse("Non autorisé", 401);
      const { product_id, unit } = body;
      if (!product_id || typeof product_id !== "string") return errResponse("product_id requis");
      const u = normalizeUnit(unit);
      const { error } = await supabase.from("products").update({ stock_unit: u }).eq("id", product_id);
      if (error) throw error;
      return okResponse();
    }

    if (action === "set_variant_group_unit") {
      const admin = await validateAdmin(supabase, session_token || null);
      if (!admin) return errResponse("Non autorisé", 401);
      const { variant_group_id, unit } = body;
      if (!variant_group_id || typeof variant_group_id !== "string") return errResponse("variant_group_id requis");
      const u = unit === null || unit === "" ? null : normalizeUnit(unit);
      const { error } = await supabase.from("product_variant_groups").update({ stock_unit: u }).eq("id", variant_group_id);
      if (error) throw error;
      return okResponse();
    }

    if (action === "set_variant_stock_deduction") {
      const admin = await validateAdmin(supabase, session_token || null);
      if (!admin) return errResponse("Non autorisé", 401);
      const { variant_id, deduction } = body;
      if (!variant_id || typeof variant_id !== "string") return errResponse("variant_id requis");
      let value: number | null = null;
      if (deduction !== null && deduction !== undefined && deduction !== "") {
        const n = Number(deduction);
        if (!isFinite(n) || n < 0) return errResponse("Déduction invalide");
        value = n;
      }
      const { error } = await supabase.from("product_variants").update({ stock_deduction: value }).eq("id", variant_id);
      if (error) throw error;
      return okResponse();
    }

    if (action === "set_stock_tracking") {
      const admin = await validateAdmin(supabase, session_token || null);
      if (!admin) return errResponse("Non autorisé", 401);
      const { product_id, enabled } = body;
      if (!product_id || typeof product_id !== "string") return errResponse("product_id requis");
      const { error } = await supabase
        .from("products")
        .update({ stock_tracking_enabled: !!enabled })
        .eq("id", product_id);
      if (error) throw error;
      return okResponse();
    }

    return errResponse("Action inconnue", 400);
  } catch (error) {
    console.error("Admin shop error:", error);
    return { error: "Erreur serveur" };
  }
}

function okResponse() {
  return { success: true };
}

function errResponse(msg: string, _status = 400) {
  return { error: msg };
}
