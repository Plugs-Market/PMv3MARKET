import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { decryptAES, resolveSessionUser, storagePublicUrl } from "@/lib/server/session.server";

const db = () => supabaseAdmin as any;

const REVIEW_COLUMNS =
  "id, product_id, user_id, rating, comment, is_anonymous, created_at, source, telegram_username, telegram_first_name, images";

function imagesFromRow(row: any): string[] {
  const arr = Array.isArray(row?.images) ? row.images : [];
  return arr
    .map((value: unknown) => (typeof value === "string" ? value : ""))
    .filter((value: string) => value.length > 0)
    .map((value: string) => (value.startsWith("http") ? value : storagePublicUrl(value)));
}

function displayName(row: any, usernameMap: Record<string, string>): string | null {
  if (row.is_anonymous) return null;
  if (row.source === "telegram") {
    const tag = row.telegram_username ? `@${row.telegram_username}` : row.telegram_first_name || "Utilisateur Telegram";
    return `${tag} (Telegram)`;
  }
  return usernameMap[row.user_id] || "Utilisateur";
}

async function usernamesFor(reviews: any[]) {
  const userIds = [...new Set(reviews.filter((r) => !r.is_anonymous && r.user_id).map((r) => r.user_id))];
  const map: Record<string, string> = {};
  if (userIds.length > 0) {
    const { data: users } = await db().from("app_users").select("id, username").in("id", userIds);
    for (const user of users ?? []) map[user.id] = user.username;
  }
  return map;
}

export async function listAllReviews() {
  const { data, error } = await db()
    .from("product_reviews")
    .select(REVIEW_COLUMNS)
    .eq("status", "approved")
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) throw new Error(error.message);
  const reviews = data ?? [];

  const productIds = [...new Set(reviews.map((r: any) => r.product_id))];
  const productMap: Record<string, { name: string; image_url: string | null }> = {};
  if (productIds.length > 0) {
    const { data: products } = await db().from("products").select("id, name, image_url").in("id", productIds);
    for (const product of products ?? []) {
      productMap[product.id] = { name: await decryptAES(product.name), image_url: product.image_url };
    }
  }

  const usernameMap = await usernamesFor(reviews);
  const formatted = reviews.map((r: any) => ({
    id: r.id,
    rating: r.rating,
    comment: r.comment,
    is_anonymous: r.is_anonymous,
    username: displayName(r, usernameMap),
    source: r.source,
    created_at: r.created_at,
    product_id: r.product_id,
    product_name: productMap[r.product_id]?.name || "Produit",
    product_image: productMap[r.product_id]?.image_url || null,
    images: imagesFromRow(r),
  }));
  return { success: true as const, reviews: formatted };
}

export async function listProductReviews(productId: string, sessionToken?: string | null) {
  if (!productId) throw new Error("product_id requis");
  const viewer = await resolveSessionUser(sessionToken);
  const currentUserId = viewer?.id ?? null;

  const { data, error } = await db()
    .from("product_reviews")
    .select(REVIEW_COLUMNS)
    .eq("product_id", productId)
    .eq("status", "approved")
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  const reviews = data ?? [];
  const usernameMap = await usernamesFor(reviews);

  const formatted = reviews.map((r: any) => ({
    id: r.id,
    rating: r.rating,
    comment: r.comment,
    is_anonymous: r.is_anonymous,
    username: displayName(r, usernameMap),
    source: r.source,
    created_at: r.created_at,
    is_mine: !!(currentUserId && r.user_id && r.user_id === currentUserId),
    images: imagesFromRow(r),
  }));

  return { success: true as const, reviews: formatted, can_review: !!currentUserId };
}
