/**
 * Lectures publiques commerce (TanStack Start) : moyens de paiement actifs
 * et catalogue des cadeaux échangeables contre des points.
 * Reproduit le comportement des edge functions `admin-shop` / `gifts`.
 */
import { publicReadClient as supabaseAdmin } from "@/lib/server/admin-client.server";
import { decryptAES } from "@/lib/server/session.server";

export type PublicPaymentMethod = {
  code: string;
  label: string;
  is_enabled: boolean;
  sort_order: number | null;
};

export async function listEnabledPaymentMethods(): Promise<PublicPaymentMethod[]> {
  const db = supabaseAdmin as any;
  const { data, error } = await db
    .from("payment_methods")
    .select("code, label, is_enabled, sort_order")
    .eq("is_enabled", true)
    .order("sort_order", { ascending: true });
  if (error) throw error;
  const { isRetiredPaymentMethod } = await import("@/lib/shop/retired-payment-methods");
  return ((data ?? []) as PublicPaymentMethod[]).filter((m) => !isRetiredPaymentMethod(m.code));
}

async function safeDecrypt(value: string | null | undefined) {
  if (!value) return value ?? null;
  try {
    return await decryptAES(value);
  } catch {
    return value;
  }
}

export async function listPublicGifts() {
  const db = supabaseAdmin as any;
  const { data: items } = await db
    .from("gift_items")
    .select("id, product_id, variant_id, points_cost, sort_order, is_active, created_at")
    .order("points_cost", { ascending: true });

  const list = (items ?? []) as any[];
  const productIds = [...new Set(list.map((g) => g.product_id))];
  const variantIds = [...new Set(list.map((g) => g.variant_id).filter(Boolean))] as string[];

  const [prodsRes, varsRes] = await Promise.all([
    productIds.length
      ? db.from("products").select("id, name, description, price, image_url, image_urls, is_active").in("id", productIds)
      : Promise.resolve({ data: [] }),
    variantIds.length
      ? db.from("product_variants").select("id, label, price, promo_price").in("id", variantIds)
      : Promise.resolve({ data: [] }),
  ]);

  const prodMap = new Map(((prodsRes as any).data ?? []).map((p: any) => [p.id, p]));
  const varMap = new Map(((varsRes as any).data ?? []).map((v: any) => [v.id, v]));

  const gifts = await Promise.all(
    list.map(async (g) => {
      const p: any = prodMap.get(g.product_id) ?? null;
      const v: any = g.variant_id ? varMap.get(g.variant_id) ?? null : null;
      return {
        id: g.id,
        product_id: g.product_id,
        variant_id: g.variant_id,
        points_cost: g.points_cost,
        sort_order: g.sort_order,
        is_active: g.is_active,
        product: p
          ? {
              id: p.id,
              name: await safeDecrypt(p.name),
              description: await safeDecrypt(p.description),
              price: Number(p.price),
              image_url: p.image_url || (Array.isArray(p.image_urls) ? p.image_urls[0] : null),
              is_active: p.is_active,
            }
          : null,
        variant: v
          ? {
              id: v.id,
              label: v.label,
              price: Number(v.price),
              promo_price: v.promo_price != null ? Number(v.promo_price) : null,
            }
          : null,
      };
    }),
  );

  return gifts.filter((g) => g.is_active && g.product && g.product.is_active);
}
