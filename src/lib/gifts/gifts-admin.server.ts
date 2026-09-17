/**
 * Actions `gifts.*` du pont de pilotage (acteur interne, sans jeton de session).
 * Port fidèle des actions `admin_*` de `gifts.server.ts`, en service-role.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { decryptAES } from "@/lib/crypto/aes.server";

const db = () => supabaseAdmin as any;

const str = (v: unknown, d = "") => (typeof v === "string" ? v : d);
const num = (v: unknown) => Number(v);

async function safeDecrypt(v: string | null | undefined): Promise<string | null> {
  if (!v) return v ?? null;
  try {
    return await decryptAES(v);
  } catch {
    return v;
  }
}

export interface AdminGiftRow {
  id: string;
  product_id: string;
  variant_id: string | null;
  points_cost: number;
  sort_order: number;
  is_active: boolean;
  product: { id: string; name: string | null; description: string | null; price: number; image_url: string | null; is_active: boolean } | null;
  variant:
    | { id: string; label: string; price: number; promo_price: number | null; group_id: string | null; group_name: string | null }
    | null;

}

async function loadGifts(): Promise<AdminGiftRow[]> {
  const { data: items, error } = await db()
    .from("gift_items")
    .select("id, product_id, variant_id, points_cost, sort_order, is_active, created_at")
    .order("points_cost", { ascending: true });
  if (error) throw new Error(error.message);

  const list = (items || []) as any[];
  const productIds = [...new Set(list.map((g) => g.product_id))];
  const variantIds = [...new Set(list.map((g) => g.variant_id).filter(Boolean))] as string[];

  const [prodsRes, varsRes] = await Promise.all([
    productIds.length
      ? db().from("products").select("id, name, description, price, image_url, image_urls, is_active").in("id", productIds)
      : Promise.resolve({ data: [] }),
    variantIds.length
      ? db().from("product_variants").select("id, label, price, promo_price, group_id").in("id", variantIds)
      : Promise.resolve({ data: [] }),
  ]);

  const prodMap = new Map(((prodsRes as any).data || []).map((p: any) => [p.id, p]));
  const varMap = new Map(((varsRes as any).data || []).map((v: any) => [v.id, v]));

  // Déclinaisons (groupes de variantes) : le panel affiche « Déclinaison — Variante ».
  const groupIds = [...new Set(((varsRes as any).data || []).map((v: any) => v.group_id).filter(Boolean))] as string[];
  const { data: groupRows } = groupIds.length
    ? await db().from("product_variant_groups").select("id, name, sort_order").in("id", groupIds)
    : { data: [] };
  const groupMap = new Map(((groupRows || []) as any[]).map((g: any) => [g.id, g]));


  return Promise.all(
    list.map(async (g) => {
      const p: any = prodMap.get(g.product_id) || null;
      const v: any = g.variant_id ? varMap.get(g.variant_id) || null : null;
      return {
        id: g.id,
        product_id: g.product_id,
        variant_id: g.variant_id ?? null,
        points_cost: Number(g.points_cost) || 0,
        sort_order: Number(g.sort_order) || 0,
        is_active: g.is_active !== false,
        product: p
          ? {
              id: p.id,
              name: await safeDecrypt(p.name),
              description: await safeDecrypt(p.description),
              price: Number(p.price),
              image_url: p.image_url || (Array.isArray(p.image_urls) ? p.image_urls[0] : null),
              is_active: p.is_active !== false,
            }
          : null,
        variant: v
          ? {
              id: v.id,
              label: v.label,
              price: Number(v.price),
              promo_price: v.promo_price != null ? Number(v.promo_price) : null,
              group_id: v.group_id ?? null,
              group_name: (v.group_id ? (groupMap.get(v.group_id) as any)?.name : null) ?? null,
            }
          : null,

      };
    }),
  );
}

async function searchProducts(query: string) {
  const q = query.trim().toLowerCase();
  const { data: prods } = await db().from("products").select("id, name, image_url, image_urls, price").order("sort_order");
  const decrypted = await Promise.all(
    ((prods || []) as any[]).map(async (p: any) => ({
      id: p.id,
      name: (await safeDecrypt(p.name)) || "",
      image_url: p.image_url || (Array.isArray(p.image_urls) ? p.image_urls[0] : null),
      price: Number(p.price),
    })),
  );
  const filtered = q ? decrypted.filter((p) => p.name.toLowerCase().includes(q)) : decrypted;
  const limited = filtered.slice(0, 30);
  const ids = limited.map((p) => p.id);
  const { data: variants } = ids.length
    ? await db()
        .from("product_variants")
        .select("id, product_id, label, price, promo_price, sort_order, group_id")
        .in("product_id", ids)
        .order("sort_order")
    : { data: [] };
  const { data: groupRows } = ids.length
    ? await db()
        .from("product_variant_groups")
        .select("id, product_id, name, sort_order")
        .in("product_id", ids)
        .order("sort_order")
    : { data: [] };
  const groupMap = new Map(((groupRows || []) as any[]).map((g: any) => [g.id, g]));

  const byProd = new Map<string, any[]>();
  for (const v of ((variants || []) as any[])) {
    const arr = byProd.get(v.product_id) || [];
    const g: any = v.group_id ? groupMap.get(v.group_id) : null;
    arr.push({
      id: v.id,
      label: v.label,
      price: Number(v.price),
      promo_price: v.promo_price != null ? Number(v.promo_price) : null,
      sort_order: Number(v.sort_order) || 0,
      group_id: v.group_id ?? null,
      group_name: g?.name ?? null,
      group_sort_order: g ? Number(g.sort_order) || 0 : null,
    });
    byProd.set(v.product_id, arr);
  }
  // Groupes imbriqués fournis en complément : chaque variante garde aussi son groupe relationnel.
  const groupsByProd = new Map<string, any[]>();
  for (const g of ((groupRows || []) as any[])) {
    const arr = groupsByProd.get(g.product_id) || [];
    arr.push({
      id: g.id,
      name: g.name,
      sort_order: Number(g.sort_order) || 0,
      variants: (byProd.get(g.product_id) || []).filter((v: any) => v.group_id === g.id),
    });
    groupsByProd.set(g.product_id, arr);
  }
  return limited.map((p) => ({
    ...p,
    variants: byProd.get(p.id) || [],
    variant_groups: groupsByProd.get(p.id) || [],
  }));

}

async function listRedemptions(limit = 200) {
  const { data } = await db()
    .from("gift_redemptions")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(limit);
  return Promise.all(
    ((data || []) as any[]).map(async (r: any) => ({ ...r, product_name: await safeDecrypt(r.product_name) })),
  );
}

async function listRewardsConfig() {
  const { data } = await db()
    .from("points_rewards_config")
    .select("rule_key, label, points, enabled, tiers, updated_at")
    .order("rule_key");
  return ((data || []) as any[]).map((r: any) => ({
    ...r,
    points: Number(r.points) || 0,
    enabled: r.enabled !== false,
    tiers: Array.isArray(r.tiers)
      ? r.tiers.map((t: any) => ({ min_total: Number(t?.min_total) || 0, points: Number(t?.points) || 0 }))
      : [],
  }));
}

async function updateRewardsConfig(rules: any[]) {
  for (const r of rules) {
    const rule_key = str(r?.rule_key) || str(r?.ruleKey);
    const points = num(r?.points);
    const enabled = r?.enabled !== false;
    if (!rule_key || !Number.isFinite(points) || points < 0) continue;
    const tiers: { min_total: number; points: number }[] = [];
    if (Array.isArray(r?.tiers)) {
      const seen = new Set<number>();
      for (const t of r.tiers) {
        const min_total = num(t?.min_total ?? t?.minTotal);
        const pts = num(t?.points);
        if (!Number.isFinite(min_total) || min_total < 0) continue;
        if (!Number.isFinite(pts) || pts < 0) continue;
        if (seen.has(min_total)) continue;
        seen.add(min_total);
        tiers.push({ min_total, points: Math.round(pts) });
      }
      tiers.sort((a, b) => a.min_total - b.min_total);
    }
    const { error } = await db()
      .from("points_rewards_config")
      .update({ points: Math.round(points), enabled, tiers })
      .eq("rule_key", rule_key);
    if (error) throw new Error(error.message);
  }
  return { success: true as const };
}

function computeStats(gifts: AdminGiftRow[], redemptions: any[]) {
  return {
    total: gifts.length,
    active: gifts.filter((g) => g.is_active).length,
    inactive: gifts.filter((g) => !g.is_active).length,
    redemptions_total: redemptions.length,
    redemptions_pending: redemptions.filter((r) => r.status === "pending").length,
    points_spent: redemptions.reduce((s, r) => s + (Number(r.points_spent) || 0), 0),
  };
}

async function upsertGift(p: Record<string, unknown>) {
  const id = str(p["id"]) || str(p["gift_id"]) || str(p["giftId"]) || null;
  const product_id = str(p["product_id"]) || str(p["productId"]);
  const rawVariant = p["variant_id"] ?? p["variantId"] ?? null;
  const variant_id = rawVariant && str(rawVariant) !== "__none__" ? str(rawVariant) : null;
  const points_cost = num(p["points_cost"] ?? p["pointsCost"]);
  const sort_order = Number(p["sort_order"] ?? p["sortOrder"] ?? 0) || 0;
  const is_active = p["is_active"] ?? p["isActive"];
  if (!product_id || !Number.isFinite(points_cost) || points_cost < 0) throw new Error("invalid_fields");
  const payload = {
    product_id,
    variant_id,
    points_cost: Math.round(points_cost),
    sort_order,
    is_active: is_active !== false,
  };
  const { error } = id
    ? await db().from("gift_items").update(payload).eq("id", id)
    : await db().from("gift_items").insert(payload);
  if (error) throw new Error(error.message);
  return { success: true as const, id };
}

export async function handleGiftsAdminAction(params: Record<string, unknown>) {
  const action = str(params["action"]);

  if (action === "bootstrap") {
    const [gifts, redemptions, rules] = await Promise.all([loadGifts(), listRedemptions(), listRewardsConfig()]);
    return {
      success: true as const,
      gifts,
      items: gifts,
      redemptions,
      rules,
      stats: computeStats(gifts, redemptions),
    };
  }

  if (action === "list") {
    const all = await loadGifts();
    const status = (str(params["status"], "all") || "all").toLowerCase();
    const search = str(params["search"]).trim().toLowerCase();
    let rows = all;
    if (status === "active") rows = rows.filter((g) => g.is_active);
    if (status === "inactive") rows = rows.filter((g) => !g.is_active);
    if (search) rows = rows.filter((g) => (g.product?.name || "").toLowerCase().includes(search));
    return { success: true as const, gifts: rows, items: rows, total: rows.length };
  }

  if (action === "search_products") {
    const products = await searchProducts(str(params["query"]) || str(params["q"]) || str(params["search"]));
    return { success: true as const, products, items: products };
  }

  if (action === "upsert") return upsertGift(params);

  if (action === "toggle") {
    const id = str(params["id"]) || str(params["gift_id"]) || str(params["giftId"]);
    if (!id) throw new Error("missing_gift_id");
    const { data: current } = await db().from("gift_items").select("is_active").eq("id", id).maybeSingle();
    if (!current) throw new Error("gift_not_found");
    const next = params["is_active"] != null ? params["is_active"] !== false : current.is_active === false;
    const { error } = await db().from("gift_items").update({ is_active: next }).eq("id", id);
    if (error) throw new Error(error.message);
    return { success: true as const, id, is_active: next };
  }

  if (action === "delete") {
    const id = str(params["id"]) || str(params["gift_id"]) || str(params["giftId"]);
    if (!id) throw new Error("missing_gift_id");
    const { error } = await db().from("gift_items").delete().eq("id", id);
    if (error) throw new Error(error.message);
    return { success: true as const, id };
  }

  if (action === "redemptions_list" || action === "redemptions") {
    const limit = Math.min(Math.max(Number(params["limit"] ?? 200) || 200, 1), 500);
    const all = await listRedemptions(limit);
    const status = (str(params["status"], "all") || "all").toLowerCase();
    const rows = status === "all" ? all : all.filter((r) => (r.status || "") === status);
    return { success: true as const, redemptions: rows, items: rows, total: rows.length };
  }

  if (action === "redemption_update") {
    const id = str(params["id"]) || str(params["redemption_id"]) || str(params["redemptionId"]);
    const status = str(params["status"]);
    if (!id) throw new Error("missing_redemption_id");
    const patch: Record<string, unknown> = {};
    if (status) patch["status"] = status;
    if (params["admin_note"] != null || params["adminNote"] != null) {
      patch["admin_note"] = str(params["admin_note"] ?? params["adminNote"]) || null;
    }
    if (Object.keys(patch).length === 0) throw new Error("nothing_to_update");
    const { error } = await db().from("gift_redemptions").update(patch).eq("id", id);
    if (error) throw new Error(error.message);
    return { success: true as const, id };
  }

  if (action === "rewards_config_list" || action === "rewards_list") {
    const rules = await listRewardsConfig();
    return { success: true as const, rules, items: rules };
  }

  if (action === "rewards_config_update" || action === "rewards_update") {
    const rules = Array.isArray(params["rules"]) ? (params["rules"] as any[]) : null;
    if (!rules) throw new Error("missing_rules");
    return updateRewardsConfig(rules);
  }

  if (action === "stats") {
    const [gifts, redemptions] = await Promise.all([loadGifts(), listRedemptions()]);
    return { success: true as const, stats: computeStats(gifts, redemptions) };
  }

  throw new Error("unknown_action");
}
