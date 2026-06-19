import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );
    const body = await req.json();
    const { action } = body as { action: string };

    if (action === "list_categories") {
      const { data, error } = await supabase
        .from("blog_categories")
        .select("id, parent_id, name, slug, description, sort_order")
        .order("sort_order").order("name");
      if (error) return json({ error: error.message }, 500);
      return json({ success: true, items: data });
    }

    if (action === "list_posts") {
      const { category_id, category_ids, limit = 30, offset = 0 } = body;
      let q = supabase
        .from("blog_posts")
        .select("id, category_id, title, slug, excerpt, cover_image_url, author_name, published_at, views_count")
        .eq("is_published", true)
        .order("published_at", { ascending: false })
        .range(offset, offset + limit - 1);
      if (Array.isArray(category_ids) && category_ids.length > 0) {
        q = q.in("category_id", category_ids);
      } else if (category_id) {
        q = q.eq("category_id", category_id);
      }
      const { data, error } = await q;
      if (error) return json({ error: error.message }, 500);
      return json({ success: true, items: data });
    }

    if (action === "get_category_by_slug") {
      const { slug } = body;
      const { data, error } = await supabase
        .from("blog_categories")
        .select("id, parent_id, name, slug, description")
        .eq("slug", slug).maybeSingle();
      if (error) return json({ error: error.message }, 500);
      return json({ success: true, item: data });
    }

    if (action === "get_post_by_slug") {
      const { slug } = body;
      const { data, error } = await supabase
        .from("blog_posts")
        .select("*")
        .eq("slug", slug)
        .eq("is_published", true)
        .maybeSingle();
      if (error) return json({ error: error.message }, 500);
      if (data) {
        await supabase.from("blog_posts").update({ views_count: (data.views_count ?? 0) + 1 }).eq("id", data.id);
      }
      return json({ success: true, item: data });
    }

    if (action === "list_comments") {
      const { post_id } = body;
      if (!post_id) return json({ error: "post_id requis" }, 400);
      const { data, error } = await supabase
        .from("blog_comments")
        .select("id, post_id, author_name, content, created_at, user_id")
        .eq("post_id", post_id)
        .eq("is_hidden", false)
        .order("created_at", { ascending: true })
        .limit(500);
      if (error) return json({ error: error.message }, 500);
      return json({ success: true, items: data });
    }

    return json({ error: "Action inconnue" }, 400);
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});
