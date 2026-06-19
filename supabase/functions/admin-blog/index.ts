import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { hashSessionToken, legacySessionTokenHash } from "../_shared/session-crypto.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function slugify(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80) || "item-" + Math.random().toString(36).slice(2, 8);
}

async function validateAdmin(supabase: ReturnType<typeof createClient>, token: string | null) {
  if (!token) return null;
  const tokenHash = await hashSessionToken(token);
  const { data: session } = await supabase
    .from("session_tokens")
    .select("user_id, expires_at")
    .in("token_hash", [tokenHash, await legacySessionTokenHash(token)])
    .maybeSingle();
  if (!session || new Date(session.expires_at as string) < new Date()) return null;
  const { data: user } = await supabase
    .from("app_users")
    .select("id, username, grade")
    .eq("id", session.user_id)
    .maybeSingle();
  if (!user || (user.grade !== "Admin" && user.grade !== "Demo Admin")) return null;
  return user;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const body = await req.json();
    const { action, session_token } = body as { action: string; session_token?: string };

    const admin = await validateAdmin(supabase, session_token || null);
    if (!admin) return json({ error: "Accès refusé" }, 403);
    const isDemo = admin.grade === "Demo Admin";
    const requireWrite = () => {
      if (isDemo) {
        return json({ error: "Compte démo en lecture seule" }, 403);
      }
      return null;
    };

    // ===== COVER UPLOAD =====
    if (action === "create_blog_cover_upload_url") {
      const r = requireWrite(); if (r) return r;
      const { file_name } = body as { file_name?: string };
      if (!file_name) return json({ error: "file_name requis" }, 400);
      const safeName = String(file_name).replace(/[^a-zA-Z0-9._-]/g, "_").slice(-120);
      const path = `blog/${crypto.randomUUID()}-${safeName}`;
      const { data: signed, error } = await supabase.storage
        .from("product-images")
        .createSignedUploadUrl(path);
      if (error || !signed) return json({ error: error?.message || "Impossible de préparer l'upload" }, 500);
      const { data: urlData } = supabase.storage.from("product-images").getPublicUrl(path);
      return json({
        success: true,
        path,
        token: (signed as { token?: string }).token,
        signedUrl: (signed as { signedUrl?: string }).signedUrl,
        public_url: urlData.publicUrl,
      });
    }

    // ===== CATEGORIES =====
    if (action === "list_categories") {
      const { data, error } = await supabase
        .from("blog_categories")
        .select("id, parent_id, name, slug, description, sort_order")
        .order("sort_order").order("name");
      if (error) return json({ error: error.message }, 500);
      return json({ success: true, items: data });
    }

    if (action === "create_category") {
      const r = requireWrite(); if (r) return r;
      const { name, parent_id, description } = body;
      if (!name?.trim()) return json({ error: "Nom requis" }, 400);
      let slug = slugify(name);
      // ensure unique
      const { data: exists } = await supabase.from("blog_categories").select("id").eq("slug", slug).maybeSingle();
      if (exists) slug = slug + "-" + Math.random().toString(36).slice(2, 6);
      const { data, error } = await supabase.from("blog_categories").insert({
        name: name.trim(),
        slug,
        parent_id: parent_id || null,
        description: description?.trim() || null,
      }).select().maybeSingle();
      if (error) return json({ error: error.message }, 500);
      return json({ success: true, item: data });
    }

    if (action === "update_category") {
      const r = requireWrite(); if (r) return r;
      const { id, name, parent_id, description, sort_order } = body;
      if (!id) return json({ error: "id requis" }, 400);
      if (parent_id && parent_id === id) return json({ error: "Catégorie ne peut être son propre parent" }, 400);
      const patch: Record<string, unknown> = {};
      if (typeof name === "string") patch.name = name.trim();
      if (parent_id !== undefined) patch.parent_id = parent_id || null;
      if (description !== undefined) patch.description = description?.trim() || null;
      if (typeof sort_order === "number") patch.sort_order = sort_order;
      const { error } = await supabase.from("blog_categories").update(patch).eq("id", id);
      if (error) return json({ error: error.message }, 500);
      return json({ success: true });
    }

    if (action === "delete_category") {
      const r = requireWrite(); if (r) return r;
      const { id } = body;
      if (!id) return json({ error: "id requis" }, 400);
      const { error } = await supabase.from("blog_categories").delete().eq("id", id);
      if (error) return json({ error: error.message }, 500);
      return json({ success: true });
    }

    if (action === "reorder_categories") {
      const r = requireWrite(); if (r) return r;
      const { items } = body as { items?: string[] };
      if (!Array.isArray(items)) return json({ error: "items requis" }, 400);
      for (let i = 0; i < items.length; i++) {
        await supabase.from("blog_categories").update({ sort_order: i }).eq("id", items[i]);
      }
      return json({ success: true });
    }

    // ===== POSTS =====
    if (action === "list_posts") {
      const { data, error } = await supabase
        .from("blog_posts")
        .select("id, category_id, title, slug, excerpt, cover_image_url, author_name, is_published, published_at, views_count, created_at, updated_at")
        .order("created_at", { ascending: false });
      if (error) return json({ error: error.message }, 500);
      return json({ success: true, items: data });
    }

    if (action === "get_post") {
      const { id } = body;
      const { data, error } = await supabase.from("blog_posts").select("*").eq("id", id).maybeSingle();
      if (error) return json({ error: error.message }, 500);
      return json({ success: true, item: data });
    }

    if (action === "create_post") {
      const r = requireWrite(); if (r) return r;
      const { title, content, excerpt, category_id, cover_image_url, author_name, is_published } = body;
      if (!title?.trim()) return json({ error: "Titre requis" }, 400);
      let slug = slugify(title);
      const { data: exists } = await supabase.from("blog_posts").select("id").eq("slug", slug).maybeSingle();
      if (exists) slug = slug + "-" + Math.random().toString(36).slice(2, 6);
      const { data, error } = await supabase.from("blog_posts").insert({
        title: title.trim(),
        slug,
        content: content || "",
        excerpt: excerpt?.trim() || null,
        category_id: category_id || null,
        cover_image_url: cover_image_url?.trim() || null,
        author_name: author_name?.trim() || admin.username || "Admin",
        is_published: !!is_published,
        published_at: is_published ? new Date().toISOString() : null,
      }).select().maybeSingle();
      if (error) return json({ error: error.message }, 500);
      return json({ success: true, item: data });
    }

    if (action === "update_post") {
      const r = requireWrite(); if (r) return r;
      const { id, title, content, excerpt, category_id, cover_image_url, author_name, is_published } = body;
      if (!id) return json({ error: "id requis" }, 400);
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
      if (error) return json({ error: error.message }, 500);
      return json({ success: true });
    }

    if (action === "delete_post") {
      const r = requireWrite(); if (r) return r;
      const { id } = body;
      const { error } = await supabase.from("blog_posts").delete().eq("id", id);
      if (error) return json({ error: error.message }, 500);
      return json({ success: true });
    }

    // ===== COMMENTS MODERATION =====
    if (action === "list_comments") {
      const { post_id } = body;
      let q = supabase.from("blog_comments").select("*").order("created_at", { ascending: false }).limit(200);
      if (post_id) q = q.eq("post_id", post_id);
      const { data, error } = await q;
      if (error) return json({ error: error.message }, 500);
      return json({ success: true, items: data });
    }
    if (action === "hide_comment" || action === "show_comment") {
      const r = requireWrite(); if (r) return r;
      const { id } = body;
      const { error } = await supabase.from("blog_comments").update({ is_hidden: action === "hide_comment" }).eq("id", id);
      if (error) return json({ error: error.message }, 500);
      return json({ success: true });
    }
    if (action === "delete_comment") {
      const r = requireWrite(); if (r) return r;
      const { id } = body;
      const { error } = await supabase.from("blog_comments").delete().eq("id", id);
      if (error) return json({ error: error.message }, 500);
      return json({ success: true });
    }

    return json({ error: "Action inconnue" }, 400);
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});
