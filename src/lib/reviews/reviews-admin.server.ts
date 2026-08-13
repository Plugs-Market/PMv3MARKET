import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { invalidateCache } from "@/lib/server-cache.server";
import { decryptAES, storagePublicUrl } from "@/lib/server/session.server";

const db = () => supabaseAdmin as any;

const ADMIN_COLUMNS =
  "id, product_id, user_id, rating, comment, is_anonymous, created_at, source, status, telegram_chat_id, telegram_username, telegram_first_name, images";

export interface AdminReviewRow {
  id: string;
  rating: number;
  comment: string;
  is_anonymous: boolean;
  username: string;
  source: "app" | "telegram";
  status: "approved" | "pending" | "rejected";
  telegram_chat_id: string | null;
  telegram_username: string | null;
  created_at: string;
  product_id: string;
  product_name: string;
  product_image: string | null;
  images: string[];
}

function imagesFromRow(row: any): string[] {
  const arr = Array.isArray(row?.images) ? row.images : [];
  return arr
    .map((value: unknown) => (typeof value === "string" ? value : ""))
    .filter((value: string) => value.length > 0)
    .map((value: string) => (value.startsWith("http") ? value : storagePublicUrl(value)));
}

async function loadReviews(): Promise<AdminReviewRow[]> {
  const { data, error } = await db()
    .from("product_reviews")
    .select(ADMIN_COLUMNS)
    .order("status", { ascending: true })
    .order("created_at", { ascending: false });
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

  const userIds = [...new Set(reviews.filter((r: any) => r.user_id).map((r: any) => r.user_id))];
  const usernameMap: Record<string, string> = {};
  if (userIds.length > 0) {
    const { data: users } = await db().from("app_users").select("id, username").in("id", userIds);
    for (const user of users ?? []) usernameMap[user.id] = user.username;
  }

  return reviews.map((r: any) => {
    let username = "Inconnu";
    if (r.source === "telegram") {
      username = r.telegram_username ? `@${r.telegram_username}` : r.telegram_first_name || "Utilisateur Telegram";
    } else if (r.user_id) {
      username = usernameMap[r.user_id] || "Inconnu";
    }
    return {
      id: r.id,
      rating: r.rating,
      comment: r.comment ?? "",
      is_anonymous: !!r.is_anonymous,
      username,
      source: (r.source ?? "app") as "app" | "telegram",
      status: (r.status ?? "pending") as AdminReviewRow["status"],
      telegram_chat_id: r.telegram_chat_id ? String(r.telegram_chat_id) : null,
      telegram_username: r.telegram_username ?? null,
      created_at: r.created_at,
      product_id: r.product_id,
      product_name: productMap[r.product_id]?.name || "Produit",
      product_image: productMap[r.product_id]?.image_url || null,
      images: imagesFromRow(r),
    };
  });
}

function computeStats(rows: AdminReviewRow[]) {
  const approved = rows.filter((r) => r.status === "approved");
  const average = approved.length
    ? Math.round((approved.reduce((s, r) => s + (r.rating || 0), 0) / approved.length) * 10) / 10
    : 0;
  return {
    total: rows.length,
    pending: rows.filter((r) => r.status === "pending").length,
    approved: approved.length,
    rejected: rows.filter((r) => r.status === "rejected").length,
    average_rating: average,
  };
}

const str = (v: unknown, d = "") => (typeof v === "string" ? v : d);

async function setStatus(ids: string[], status: "approved" | "rejected") {
  if (ids.length === 0) throw new Error("review_id requis");
  invalidateCache("reviews");
  const { error } = await db().from("product_reviews").update({ status }).in("id", ids);
  if (error) throw new Error(error.message);
  return { success: true as const, updated: ids.length };
}

async function removeReviews(ids: string[]) {
  if (ids.length === 0) throw new Error("review_id requis");
  invalidateCache("reviews");
  const { error } = await db().from("product_reviews").delete().in("id", ids);
  if (error) throw new Error(error.message);
  return { success: true as const, deleted: ids.length };
}

function idsFrom(p: Record<string, unknown>): string[] {
  const single = str(p["review_id"]) || str(p["reviewId"]) || str(p["id"]);
  const many = Array.isArray(p["ids"]) ? (p["ids"] as unknown[]).map((v) => str(v)).filter(Boolean) : [];
  return [...new Set([...(single ? [single] : []), ...many])];
}

/** Actions `reviews.*` du pont de pilotage (acteur interne, sans jeton de session). */
export async function handleReviewsAction(params: Record<string, unknown>) {
  const action = str(params["action"]);

  if (action === "bootstrap") {
    const reviews = await loadReviews();
    return { success: true as const, reviews, items: reviews, stats: computeStats(reviews) };
  }

  if (action === "list") {
    const all = await loadReviews();
    const status = (str(params["status"], "all") || "all").toLowerCase();
    const source = (str(params["source"], "all") || "all").toLowerCase();
    const productId = str(params["product_id"]) || str(params["productId"]);
    const search = str(params["search"]).trim().toLowerCase();

    let rows = all;
    if (status !== "all") rows = rows.filter((r) => r.status === status);
    if (source !== "all") rows = rows.filter((r) => r.source === source);
    if (productId) rows = rows.filter((r) => r.product_id === productId);
    if (search) {
      rows = rows.filter(
        (r) =>
          r.comment.toLowerCase().includes(search) ||
          r.product_name.toLowerCase().includes(search) ||
          r.username.toLowerCase().includes(search),
      );
    }

    const total = rows.length;
    const pageSize = Math.min(Math.max(Number(params["page_size"] ?? params["pageSize"] ?? 100) || 100, 1), 500);
    const page = Math.max(Number(params["page"] ?? 1) || 1, 1);
    const paged = rows.slice((page - 1) * pageSize, page * pageSize);

    return {
      success: true as const,
      reviews: paged,
      items: paged,
      total,
      page,
      page_size: pageSize,
      stats: computeStats(all),
    };
  }

  if (action === "approve") return setStatus(idsFrom(params), "approved");
  if (action === "reject") return setStatus(idsFrom(params), "rejected");
  if (action === "delete") return removeReviews(idsFrom(params));

  if (action === "bulk") {
    const ids = idsFrom(params);
    const op = str(params["op"]) || str(params["bulk_action"]) || str(params["mode"]);
    if (op === "approve") return setStatus(ids, "approved");
    if (op === "reject") return setStatus(ids, "rejected");
    if (op === "delete") return removeReviews(ids);
    throw new Error("unknown_bulk_action");
  }

  if (action === "stats") {
    return { success: true as const, stats: computeStats(await loadReviews()) };
  }

  throw new Error("unknown_action");
}
