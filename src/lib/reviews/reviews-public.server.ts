import { publicReadClient as supabaseAdmin } from "@/lib/server/admin-client.server";
import { cached, invalidateCache } from "@/lib/server-cache.server";

import { decryptAES, requireAdmin, resolveSessionUser, storagePublicUrl } from "@/lib/server/session.server";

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
  return cached("reviews:all", 60_000, listAllReviewsUncached);
}

async function listAllReviewsUncached() {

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
  const [productsRes, usernameMap] = await Promise.all([
    productIds.length > 0
      ? db().from("products").select("id, name, image_url").in("id", productIds)
      : Promise.resolve({ data: [] }),
    usernamesFor(reviews),
  ]);
  const products = (productsRes as any)?.data ?? [];
  const names = await Promise.all(products.map((p: any) => decryptAES(p.name)));
  products.forEach((p: any, i: number) => { productMap[p.id] = { name: names[i], image_url: p.image_url }; });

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

function normalizeImagePaths(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  return input
    .filter((v): v is string => typeof v === "string")
    .map((v) => v.trim())
    .filter((v) => v.length > 0 && !/^https?:/i.test(v))
    .slice(0, 5);
}

/** Ajoute un avis (compte application). L'avis part en modération. */
export async function addProductReview(input: {
  productId: string;
  rating: number;
  comment: string;
  isAnonymous?: boolean;
  images?: unknown;
  sessionToken?: string | null;
}) {
  invalidateCache("reviews");
  const session = await resolveSessionUser(input.sessionToken);
  if (!session) throw new Error("Session invalide");
  if (!input.productId) throw new Error("product_id requis");
  const rating = Math.round(Number(input.rating));
  if (!rating || rating < 1 || rating > 5) throw new Error("Note entre 1 et 5");
  const comment = typeof input.comment === "string" ? input.comment.trim() : "";
  if (!comment) throw new Error("Commentaire requis");
  if (comment.length > 1000) throw new Error("Commentaire trop long (max 1000)");

  const { data: existing } = await db()
    .from("product_reviews")
    .select("id")
    .eq("product_id", input.productId)
    .eq("user_id", session.id)
    .maybeSingle();
  if (existing) throw new Error("Vous avez déjà laissé un avis sur ce produit");

  const { error } = await db().from("product_reviews").insert({
    product_id: input.productId,
    user_id: session.id,
    rating,
    comment,
    is_anonymous: !!input.isAnonymous,
    source: "app",
    status: "pending",
    images: normalizeImagePaths(input.images),
  });
  if (error) throw new Error(error.message);

  try {
    const { notifyAdmin, siteBaseUrl } = await import("@/lib/server/notify-admin.server");
    const { data: prod } = await db().from("products").select("name").eq("id", input.productId).maybeSingle();
    const { data: u } = await db().from("app_users").select("username").eq("id", session.id).maybeSingle();
    await notifyAdmin(
      "review_created",
      {
        username: input.isAnonymous ? "Anonyme" : u?.username || "Utilisateur",
        product_name: prod?.name ? await decryptAES(prod.name) : "Produit",
        product_id: input.productId,
        rating,
        message_preview: comment.slice(0, 200),
      },
      { text: "⭐ Voir les avis", url: `${siteBaseUrl()}/?admin=reviews&product=${input.productId}` },
    );
  } catch {}

  return { success: true as const };
}

/** Supprime son propre avis. */
export async function deleteOwnReview(input: { reviewId: string; sessionToken?: string | null }) {
  invalidateCache("reviews");
  const session = await resolveSessionUser(input.sessionToken);
  if (!session) throw new Error("Session invalide");
  if (!input.reviewId) throw new Error("review_id requis");
  const { error } = await db()
    .from("product_reviews")
    .delete()
    .eq("id", input.reviewId)
    .eq("user_id", session.id);
  if (error) throw new Error(error.message);
  return { success: true as const };
}

/* ------------------------------------------------------------------ */
/* Uploads d'images d'avis (URLs signées)                              */
/* ------------------------------------------------------------------ */

const ALLOWED_REVIEW_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];
const MAX_REVIEW_IMAGE_SIZE = 8 * 1024 * 1024;
const MAX_REVIEW_IMAGES = 6;

export async function prepareReviewUploads(input: {
  files: Array<{ type: string; size: number }>;
  sessionToken?: string | null;
  initData?: string | null;
}) {
  let owner: string | null = null;
  const session = await resolveSessionUser(input.sessionToken);
  if (session) owner = session.id;
  if (!owner && input.initData) {
    const { verifyInitData } = await import("@/lib/server/telegram-verify.server");
    const tgUser = await verifyInitData(input.initData);
    if (tgUser) owner = `tg${tgUser.id}`;
  }
  if (!owner) throw new Error("Non authentifié");

  const files = Array.isArray(input.files) ? input.files : [];
  if (files.length === 0) throw new Error("files requis");
  if (files.length > MAX_REVIEW_IMAGES) throw new Error(`Maximum ${MAX_REVIEW_IMAGES} images`);

  const uploads: { path: string; token: string; url: string }[] = [];
  for (const file of files) {
    if (typeof file?.type !== "string" || !ALLOWED_REVIEW_IMAGE_TYPES.includes(file.type)) {
      throw new Error("Format image non supporté");
    }
    if (typeof file?.size !== "number" || file.size <= 0 || file.size > MAX_REVIEW_IMAGE_SIZE) {
      throw new Error("Image trop volumineuse (max 8 Mo)");
    }
    const ext =
      file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : file.type === "image/gif" ? "gif" : "jpg";
    const path = `reviews/${crypto.randomUUID()}.${ext}`;
    const { data, error } = await (db().storage.from("chat-images") as any).createSignedUploadUrl(path);
    if (error || !data?.token) throw new Error("Préparation upload échouée");
    uploads.push({ path, token: data.token, url: storagePublicUrl(path) });
  }
  return { success: true as const, uploads };
}

/* ------------------------------------------------------------------ */
/* Avis via Telegram Mini App                                          */
/* ------------------------------------------------------------------ */

export async function addTelegramReview(input: {
  productId: string;
  rating: number;
  comment: string;
  isAnonymous?: boolean;
  images?: unknown;
  initData: string;
}) {
  invalidateCache("reviews");
  if (!input.initData) throw new Error("init_data Telegram requis");
  if (!input.productId) throw new Error("product_id requis");
  const rating = Math.round(Number(input.rating));
  if (!rating || rating < 1 || rating > 5) throw new Error("Note entre 1 et 5");
  const comment = typeof input.comment === "string" ? input.comment.trim() : "";
  if (!comment) throw new Error("Commentaire requis");
  if (comment.length > 1000) throw new Error("Commentaire trop long (max 1000)");

  const { verifyInitData } = await import("@/lib/server/telegram-verify.server");
  const tgUser = await verifyInitData(input.initData);
  if (!tgUser) throw new Error("Signature Telegram invalide");

  const { data: existing } = await db()
    .from("product_reviews")
    .select("id")
    .eq("product_id", input.productId)
    .eq("telegram_chat_id", tgUser.id)
    .maybeSingle();
  if (existing) throw new Error("Vous avez déjà laissé un avis sur ce produit");

  const { error } = await db().from("product_reviews").insert({
    product_id: input.productId,
    user_id: null,
    rating,
    comment,
    is_anonymous: !!input.isAnonymous,
    source: "telegram",
    status: "pending",
    telegram_chat_id: tgUser.id,
    telegram_username: tgUser.username ?? null,
    telegram_first_name: tgUser.first_name ?? null,
    images: normalizeImagePaths(input.images),
  });
  if (error) throw new Error(error.message);

  try {
    const { notifyAdmin, siteBaseUrl } = await import("@/lib/server/notify-admin.server");
    const { data: prod } = await db().from("products").select("name").eq("id", input.productId).maybeSingle();
    const display = input.isAnonymous
      ? "Anonyme"
      : tgUser.username
        ? `@${tgUser.username}`
        : tgUser.first_name || "Utilisateur Telegram";
    await notifyAdmin(
      "review_created",
      {
        username: `${display} (Telegram)`,
        product_name: prod?.name ? await decryptAES(prod.name) : "Produit",
        product_id: input.productId,
        rating,
        message_preview: comment.slice(0, 200),
      },
      { text: "⭐ Voir les avis", url: `${siteBaseUrl()}/?admin=reviews&product=${input.productId}` },
    );
  } catch {}

  return { success: true as const };
}

/* ------------------------------------------------------------------ */
/* Modération admin                                                    */
/* ------------------------------------------------------------------ */

export async function adminListReviews(sessionToken: unknown) {
  await requireAdmin(sessionToken);
  const { data, error } = await db()
    .from("product_reviews")
    .select(
      "id, product_id, user_id, rating, comment, is_anonymous, created_at, source, status, telegram_chat_id, telegram_username, telegram_first_name, images",
    )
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

  const formatted = reviews.map((r: any) => {
    let username = "Inconnu";
    if (r.source === "telegram") {
      username = r.telegram_username ? `@${r.telegram_username}` : r.telegram_first_name || "Utilisateur Telegram";
    } else if (r.user_id) {
      username = usernameMap[r.user_id] || "Inconnu";
    }
    return {
      id: r.id,
      rating: r.rating,
      comment: r.comment,
      is_anonymous: r.is_anonymous,
      username,
      source: r.source,
      status: r.status,
      telegram_chat_id: r.telegram_chat_id ? String(r.telegram_chat_id) : null,
      telegram_username: r.telegram_username,
      created_at: r.created_at,
      product_name: productMap[r.product_id]?.name || "Produit",
      product_image: productMap[r.product_id]?.image_url || null,
      images: imagesFromRow(r),
    };
  });

  return { success: true as const, reviews: formatted };
}

export async function adminApproveReview(input: { reviewId: string; sessionToken?: string | null }) {
  invalidateCache("reviews");
  await requireAdmin(input.sessionToken);
  if (!input.reviewId) throw new Error("review_id requis");
  const { error } = await db().from("product_reviews").update({ status: "approved" }).eq("id", input.reviewId);
  if (error) throw new Error(error.message);
  return { success: true as const };
}

export async function adminDeleteReview(input: { reviewId: string; sessionToken?: string | null }) {
  invalidateCache("reviews");
  await requireAdmin(input.sessionToken);
  if (!input.reviewId) throw new Error("review_id requis");
  const { error } = await db().from("product_reviews").delete().eq("id", input.reviewId);
  if (error) throw new Error(error.message);
  return { success: true as const };
}
