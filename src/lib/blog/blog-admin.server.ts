/**
 * Gestion admin du blog (catégories, articles, commentaires).
 * Portage fidèle de l'edge function `admin-blog` vers TanStack Start.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { requireAdmin } from "@/lib/server/session.server";
import { invalidateCache } from "@/lib/server-cache.server";


function db() {
  return supabaseAdmin as any;
}

function slugify(s: string): string {
  return (
    s
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 80) || "item-" + Math.random().toString(36).slice(2, 8)
  );
}

type Body = Record<string, any>;

export async function handleAdminBlog(body: Body) {
  const action = body.action as string;
  const admin = await requireAdmin(body.session_token);
  const supabase = db();

  // Toute écriture admin doit purger le cache serveur des lectures publiques.
  if (!action?.startsWith("list_") && !action?.startsWith("get_")) invalidateCache("blog");


  // ===== COVER UPLOAD =====
  if (action === "create_blog_cover_upload_url") {
    const fileName = body.file_name;
    if (!fileName) return { error: "file_name requis" };
    const safeName = String(fileName).replace(/[^a-zA-Z0-9._-]/g, "_").slice(-120);
    const path = `blog/${crypto.randomUUID()}-${safeName}`;
    const { data: signed, error } = await supabase.storage.from("product-images").createSignedUploadUrl(path);
    if (error || !signed) return { error: error?.message || "Impossible de préparer l'upload" };
    const { data: urlData } = supabase.storage.from("product-images").getPublicUrl(path);
    return {
      success: true,
      path,
      token: signed.token,
      signedUrl: signed.signedUrl,
      public_url: urlData.publicUrl,
    };
  }

  // ===== CATEGORIES =====
  if (action === "list_categories") {
    const { data, error } = await supabase
      .from("blog_categories")
      .select("id, parent_id, name, slug, description, sort_order")
      .order("sort_order")
      .order("name");
    if (error) return { error: error.message };
    return { success: true, items: data };
  }

  if (action === "create_category") {
    const { name, parent_id, description } = body;
    if (!name?.trim()) return { error: "Nom requis" };
    let slug = slugify(name);
    const { data: exists } = await supabase.from("blog_categories").select("id").eq("slug", slug).maybeSingle();
    if (exists) slug = slug + "-" + Math.random().toString(36).slice(2, 6);
    const { data, error } = await supabase
      .from("blog_categories")
      .insert({
        name: name.trim(),
        slug,
        parent_id: parent_id || null,
        description: description?.trim() || null,
      })
      .select()
      .maybeSingle();
    if (error) return { error: error.message };
    return { success: true, item: data };
  }

  if (action === "update_category") {
    const { id, name, parent_id, description, sort_order } = body;
    if (!id) return { error: "id requis" };
    if (parent_id && parent_id === id) return { error: "Catégorie ne peut être son propre parent" };
    const patch: Record<string, unknown> = {};
    if (typeof name === "string") patch.name = name.trim();
    if (parent_id !== undefined) patch.parent_id = parent_id || null;
    if (description !== undefined) patch.description = description?.trim() || null;
    if (typeof sort_order === "number") patch.sort_order = sort_order;
    const { error } = await supabase.from("blog_categories").update(patch).eq("id", id);
    if (error) return { error: error.message };
    return { success: true };
  }

  if (action === "delete_category") {
    const { id } = body;
    if (!id) return { error: "id requis" };
    const { error } = await supabase.from("blog_categories").delete().eq("id", id);
    if (error) return { error: error.message };
    return { success: true };
  }

  if (action === "reorder_categories") {
    const items = body.items as string[] | undefined;
    if (!Array.isArray(items)) return { error: "items requis" };
    for (let i = 0; i < items.length; i++) {
      await supabase.from("blog_categories").update({ sort_order: i }).eq("id", items[i]);
    }
    return { success: true };
  }

  // ===== POSTS =====
  if (action === "list_posts") {
    const { data, error } = await supabase
      .from("blog_posts")
      .select(
        "id, category_id, title, slug, excerpt, cover_image_url, author_name, is_published, published_at, views_count, created_at, updated_at",
      )
      .order("created_at", { ascending: false });
    if (error) return { error: error.message };
    return { success: true, items: data };
  }

  if (action === "get_post") {
    const { data, error } = await supabase.from("blog_posts").select("*").eq("id", body.id).maybeSingle();
    if (error) return { error: error.message };
    return { success: true, item: data };
  }

  if (action === "create_post") {
    const { title, content, excerpt, category_id, cover_image_url, author_name, is_published } = body;
    if (!title?.trim()) return { error: "Titre requis" };
    let slug = slugify(title);
    const { data: exists } = await supabase.from("blog_posts").select("id").eq("slug", slug).maybeSingle();
    if (exists) slug = slug + "-" + Math.random().toString(36).slice(2, 6);
    let fallbackAuthor = "Admin";
    if (!author_name?.trim()) {
      const { data: me } = await supabase.from("app_users").select("username").eq("id", admin.id).maybeSingle();
      fallbackAuthor = me?.username || "Admin";
    }
    const { data, error } = await supabase
      .from("blog_posts")
      .insert({
        title: title.trim(),
        slug,
        content: content || "",
        excerpt: excerpt?.trim() || null,
        category_id: category_id || null,
        cover_image_url: cover_image_url?.trim() || null,
        author_name: author_name?.trim() || fallbackAuthor,
        is_published: !!is_published,
        published_at: is_published ? new Date().toISOString() : null,
      })
      .select()
      .maybeSingle();
    if (error) return { error: error.message };
    return { success: true, item: data };
  }

  if (action === "update_post") {
    const { id, title, content, excerpt, category_id, cover_image_url, author_name, is_published } = body;
    if (!id) return { error: "id requis" };
    const patch: Record<string, unknown> = {};
    if (typeof title === "string") patch.title = title.trim();
    if (typeof content === "string") patch.content = content;
    if (excerpt !== undefined) patch.excerpt = excerpt?.trim() || null;
    if (category_id !== undefined) patch.category_id = category_id || null;
    if (cover_image_url !== undefined) patch.cover_image_url = cover_image_url?.trim() || null;
    if (typeof author_name === "string") patch.author_name = author_name.trim() || "Admin";
    if (typeof is_published === "boolean") {
      patch.is_published = is_published;
      if (is_published) {
        const { data: cur } = await supabase.from("blog_posts").select("published_at").eq("id", id).maybeSingle();
        if (!cur?.published_at) patch.published_at = new Date().toISOString();
      }
    }
    const { error } = await supabase.from("blog_posts").update(patch).eq("id", id);
    if (error) return { error: error.message };
    return { success: true };
  }

  if (action === "delete_post") {
    const { error } = await supabase.from("blog_posts").delete().eq("id", body.id);
    if (error) return { error: error.message };
    return { success: true };
  }

  // ===== COMMENTS MODERATION =====
  if (action === "list_comments") {
    let q = supabase.from("blog_comments").select("*").order("created_at", { ascending: false }).limit(200);
    if (body.post_id) q = q.eq("post_id", body.post_id);
    const { data, error } = await q;
    if (error) return { error: error.message };
    return { success: true, items: data };
  }

  if (action === "hide_comment" || action === "show_comment") {
    const { error } = await supabase
      .from("blog_comments")
      .update({ is_hidden: action === "hide_comment" })
      .eq("id", body.id);
    if (error) return { error: error.message };
    return { success: true };
  }

  if (action === "delete_comment") {
    const { error } = await supabase.from("blog_comments").delete().eq("id", body.id);
    if (error) return { error: error.message };
    return { success: true };
  }

  return { error: "Action inconnue" };
}
