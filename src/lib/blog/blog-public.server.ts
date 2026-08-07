import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { cached, invalidateCache } from "@/lib/server-cache.server";


const encoder = new TextEncoder();
let hmacKey: CryptoKey | null = null;

function getSecret() {
  const secret = process.env["AES_ENCRYPTION_KEY"];
  if (!secret) throw new Error("Configuration backend incomplète");
  return secret;
}

async function getHmacKey() {
  if (hmacKey) return hmacKey;
  hmacKey = await crypto.subtle.importKey(
    "raw",
    encoder.encode(getSecret()),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return hmacKey;
}

function toHex(buffer: ArrayBuffer) {
  return Array.from(new Uint8Array(buffer), (value) => value.toString(16).padStart(2, "0")).join("");
}

async function hashSessionToken(token: string) {
  return toHex(await crypto.subtle.sign("HMAC", await getHmacKey(), encoder.encode(token)));
}

async function legacySessionTokenHash(token: string) {
  return toHex(await crypto.subtle.digest("SHA-256", encoder.encode(token)));
}

/** Résout l'utilisateur courant à partir d'un session_token (jamais exposé au client). */
async function resolveUser(token: unknown): Promise<{ id: string; grade: string | null } | null> {
  if (!token || typeof token !== "string") return null;
  const { data: session } = await supabaseAdmin
    .from("session_tokens")
    .select("user_id, expires_at")
    .in("token_hash", [await hashSessionToken(token), await legacySessionTokenHash(token)])
    .maybeSingle();
  if (!session || new Date(session.expires_at as string) < new Date()) return null;
  const { data: user } = await supabaseAdmin
    .from("app_users")
    .select("id, grade")
    .eq("id", session.user_id)
    .maybeSingle();
  return (user as { id: string; grade: string | null } | null) ?? null;
}

export async function listBlogCategories() {
  return cached("blog:categories", 5 * 60_000, async () => {
    const { data, error } = await supabaseAdmin
      .from("blog_categories")
      .select("id, parent_id, name, slug, description, sort_order")
      .order("sort_order")
      .order("name");
    if (error) throw new Error(error.message);
    return { success: true as const, items: data ?? [] };
  });
}

export async function listBlogPosts(input: {
  categoryId?: string | null;
  categoryIds?: string[] | null;
  limit?: number;
  offset?: number;
}) {
  const limit = Math.min(Math.max(input.limit ?? 30, 1), 200);
  const offset = Math.max(input.offset ?? 0, 0);
  const cacheKey = `blog:posts:${limit}:${offset}:${input.categoryId ?? ""}:${(input.categoryIds ?? []).join(",")}`;
  return cached(cacheKey, 60_000, async () => {
    let query = supabaseAdmin
      .from("blog_posts")
      .select("id, category_id, title, slug, excerpt, cover_image_url, author_name, published_at, views_count")
      .eq("is_published", true)
      .order("published_at", { ascending: false })
      .range(offset, offset + limit - 1);
    if (Array.isArray(input.categoryIds) && input.categoryIds.length > 0) {
      query = query.in("category_id", input.categoryIds);
    } else if (input.categoryId) {
      query = query.eq("category_id", input.categoryId);
    }
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    return { success: true as const, items: data ?? [] };
  });
}


export async function getBlogCategoryBySlug(slug: string) {
  const { data, error } = await supabaseAdmin
    .from("blog_categories")
    .select("id, parent_id, name, slug, description")
    .eq("slug", slug)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return { success: true as const, item: (data as any) ?? null };
}

export async function getBlogPostBySlug(input: {
  slug: string;
  visitorId?: string | null;
  sessionToken?: string | null;
}) {
  const { data, error } = await supabaseAdmin
    .from("blog_posts")
    .select("*")
    .eq("slug", input.slug)
    .eq("is_published", true)
    .maybeSingle();
  if (error) throw new Error(error.message);
  const post = data as Record<string, unknown> | null;
  if (post) {
    const sessUser = await resolveUser(input.sessionToken);
    const userId: string | null = sessUser?.id ?? null;
    const visitorId =
      !userId && typeof input.visitorId === "string" && input.visitorId.length > 0 && input.visitorId.length <= 128
        ? input.visitorId
        : null;

    if (userId || visitorId) {
      const { error: insErr } = await supabaseAdmin
        .from("blog_post_views")
        .insert({ post_id: post.id as string, user_id: userId, visitor_id: visitorId });
      if (!insErr) {
        const next = ((post.views_count as number | null) ?? 0) + 1;
        await supabaseAdmin.from("blog_posts").update({ views_count: next }).eq("id", post.id as string);
        post.views_count = next;
      }
    }
  }
  return { success: true as const, item: (post as any) ?? null };
}

export async function listBlogComments(input: { postId: string; sessionToken?: string | null }) {
  if (!input.postId) throw new Error("post_id requis");
  const viewer = await resolveUser(input.sessionToken);
  const { data, error } = await supabaseAdmin
    .from("blog_comments")
    .select("id, post_id, author_name, content, created_at, user_id")
    .eq("post_id", input.postId)
    .eq("is_hidden", false)
    .order("created_at", { ascending: true })
    .limit(500);
  if (error) throw new Error(error.message);
  const isAdmin = viewer?.grade === "Admin";
  // On n'expose jamais user_id publiquement : seul un drapeau d'autorisation est renvoyé.
  const items = ((data ?? []) as Record<string, unknown>[]).map((comment) => {
    const { user_id, ...rest } = comment;
    return { ...rest, can_delete: isAdmin || (!!viewer && user_id === viewer.id) };
  });
  return { success: true as const, items: items as any[] };
}

/** Ajoute un commentaire (rate limit 5 / 60s), retourne l'item créé. */
export async function addBlogComment(input: { postId: string; content: string; sessionToken?: string | null }) {
  const { resolveSessionUser } = await import("@/lib/server/session.server");
  const db = supabaseAdmin as any;
  const session = await resolveSessionUser(input.sessionToken ?? null);
  if (!session) throw new Error("Connexion requise");

  const content = (input.content ?? "").trim();
  if (!input.postId || !content) throw new Error("Contenu requis");
  if (content.length > 4000) throw new Error("Trop long");

  const since = new Date(Date.now() - 60_000).toISOString();
  const { count } = await db
    .from("blog_comments")
    .select("id", { count: "exact", head: true })
    .eq("user_id", session.id)
    .gte("created_at", since);
  if ((count ?? 0) >= 5) throw new Error("Trop de commentaires, ralentissez.");

  const { data: profile } = await db.from("app_users").select("username").eq("id", session.id).maybeSingle();
  const { data, error } = await db
    .from("blog_comments")
    .insert({
      post_id: input.postId,
      user_id: session.id,
      author_name: profile?.username || "Utilisateur",
      content,
    })
    .select()
    .maybeSingle();
  if (error) throw new Error(error.message);
  return { success: true as const, item: data };
}

/** Supprime un commentaire (auteur ou administrateur uniquement). */
export async function deleteBlogComment(input: { id: string; sessionToken?: string | null }) {
  const { resolveSessionUser } = await import("@/lib/server/session.server");
  const db = supabaseAdmin as any;
  const session = await resolveSessionUser(input.sessionToken ?? null);
  if (!session) throw new Error("Connexion requise");
  if (!input.id) throw new Error("id requis");

  const { data: existing } = await db.from("blog_comments").select("user_id").eq("id", input.id).maybeSingle();
  if (!existing) throw new Error("Introuvable");
  if (existing.user_id !== session.id && session.grade !== "Admin") throw new Error("Non autorisé");

  const { error } = await db.from("blog_comments").delete().eq("id", input.id);
  if (error) throw new Error(error.message);
  return { success: true as const };
}
