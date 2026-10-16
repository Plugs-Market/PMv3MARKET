import { publicReadClient as supabaseAdmin } from "@/lib/server/admin-client.server";
import { decryptAES } from "@/lib/crypto/aes.server";
import { cached } from "@/lib/server-cache.server";

type Row = Record<string, any>;

function num(v: unknown): number | null {
  return v !== null && v !== undefined ? Number(v) : null;
}

export async function loadPublicShopData() {
  return cached("shop:public", 120_000, loadPublicShopDataUncached);
}

async function loadPublicShopDataUncached() {
  const [catsRes, subsRes, farmsRes, prodsRes, pcRes, psRes, pvRes, pvgRes, csmRes, stocksRes] =
    await Promise.all([
      supabaseAdmin.from("categories").select("id,name,sort_order,image_url,icon,description").order("sort_order"),
      supabaseAdmin.from("subcategories").select("id,category_id,name,sort_order").order("sort_order"),
      supabaseAdmin.from("farms").select("id,name,sort_order").order("sort_order"),
      supabaseAdmin
        .from("products")
        .select(
          "id,name,description,price,image_url,image_urls,video_url,video_urls,image_group_ids,video_group_ids,sort_order,product_type,is_pinned,stats_public,stock_unit,stock_tracking_enabled,is_active,referral_cashback_enabled,referral_cashback_percent,created_at",
        )
        .order("is_pinned", { ascending: false })
        .order("sort_order"),
      supabaseAdmin.from("product_categories").select("product_id,category_id"),
      supabaseAdmin.from("product_subcategories").select("product_id,subcategory_id"),
      supabaseAdmin
        .from("product_variants")
        .select(
          "id,product_id,group_id,label,price,promo_price,sort_order,stock_unit,stock_deduction,kinguin_product_id,kinguin_margin_percent,kinguin_meta",
        )
        .order("sort_order"),
      supabaseAdmin
        .from("product_variant_groups")
        .select("id,product_id,name,sort_order,stock_unit")
        .order("sort_order"),
      supabaseAdmin.from("category_shipping_methods").select("category_id,shipping_method_id"),
      supabaseAdmin.from("product_stocks").select("product_id,variant_group_id,quantity"),
    ]);

  const push = <T>(map: Map<string, T[]>, key: string, value: T) => {
    const arr = map.get(key) || [];
    arr.push(value);
    map.set(key, arr);
  };

  const pcMap = new Map<string, string[]>();
  for (const pc of (pcRes.data as Row[]) || []) push(pcMap, pc.product_id, pc.category_id);

  const psMap = new Map<string, string[]>();
  for (const ps of (psRes.data as Row[]) || []) push(psMap, ps.product_id, ps.subcategory_id);

  const pvMap = new Map<string, Row[]>();
  for (const pv of (pvRes.data as Row[]) || []) {
    push(pvMap, pv.product_id, {
      id: pv.id,
      group_id: pv.group_id || null,
      label: pv.label,
      price: Number(pv.price),
      promo_price: num(pv.promo_price),
      sort_order: pv.sort_order,
      stock_unit: pv.stock_unit || null,
      stock_deduction: num(pv.stock_deduction),
      kinguin_product_id: pv.kinguin_product_id ?? null,
      kinguin_margin_percent: num(pv.kinguin_margin_percent),
      kinguin_meta: pv.kinguin_meta ?? null,
    });
  }

  const pvgMap = new Map<string, Row[]>();
  for (const g of (pvgRes.data as Row[]) || []) {
    push(pvgMap, g.product_id, {
      id: g.id,
      name: g.name || "",
      sort_order: g.sort_order,
      stock_unit: g.stock_unit || null,
    });
  }

  const csmMap = new Map<string, string[]>();
  for (const csm of (csmRes.data as Row[]) || []) push(csmMap, csm.category_id, csm.shipping_method_id);

  const stocksMap = new Map<string, { total: number; byGroup: Record<string, number> }>();
  for (const s of (stocksRes.data as Row[]) || []) {
    const cur = stocksMap.get(s.product_id) || { total: 0, byGroup: {} };
    const q = Number(s.quantity) || 0;
    cur.total += q;
    const k = s.variant_group_id || "_none_";
    cur.byGroup[k] = (cur.byGroup[k] || 0) + q;
    stocksMap.set(s.product_id, cur);
  }

  const [categories, subcategories, farms, products] = await Promise.all([
    Promise.all(
      ((catsRes.data as Row[]) || []).map(async (c) => ({
        ...c,
        name: await decryptAES(c.name),
        shipping_method_ids: csmMap.get(c.id) || [],
      })),
    ),
    Promise.all(((subsRes.data as Row[]) || []).map(async (s) => ({ ...s, name: await decryptAES(s.name) }))),
    Promise.all(((farmsRes.data as Row[]) || []).map(async (f) => ({ ...f, name: await decryptAES(f.name) }))),
    Promise.all(
      ((prodsRes.data as Row[]) || []).map(async (p) => ({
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
      })),
    ),
  ]);

  return { success: true as const, categories, subcategories, farms, products };
}
