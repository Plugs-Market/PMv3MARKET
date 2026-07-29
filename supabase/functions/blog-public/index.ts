import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { hashSessionToken, legacySessionTokenHash } from "../_shared/session-crypto.ts";

/** Résout l'utilisateur courant à partir d'un session_token (jamais exposé au client). */
async function resolveUser(
  supabase: ReturnType<typeof createClient>,
  token: unknown,
): Promise<{ id: string; grade: string | null } | null> {
  if (!token || typeof token !== "string") return null;
  const { data: session } = await supabase
    .from("session_tokens")
    .select("user_id, expires_at")
    .in("token_hash", [await hashSessionToken(token), await legacySessionTokenHash(token)])
    .maybeSingle();
  if (!session || new Date(session.expires_at as string) < new Date()) return null;
  const { data: user } = await supabase
    .from("app_users").select("id, grade").eq("id", session.user_id).maybeSingle();
  return (user as { id: string; grade: string | null } | null) ?? null;
}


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
      const { slug, visitor_id, session_token } = body;
      const { data, error } = await supabase
        .from("blog_posts")
        .select("*")
        .eq("slug", slug)
        .eq("is_published", true)
        .maybeSingle();
      if (error) return json({ error: error.message }, 500);
      if (data) {
        // Résoudre l'utilisateur via session_token si fourni
        const sessUser = await resolveUser(supabase, session_token);
        const userId: string | null = sessUser?.id ?? null;

        const vId = !userId && typeof visitor_id === "string" && visitor_id.length > 0 && visitor_id.length <= 128
          ? visitor_id : null;

        if (userId || vId) {
          const { error: insErr } = await supabase
            .from("blog_post_views")
            .insert({ post_id: data.id, user_id: userId, visitor_id: vId });
          // Si l'insert réussit (pas de conflit unique), on incrémente le compteur
          if (!insErr) {
            await supabase
              .from("blog_posts")
              .update({ views_count: (data.views_count ?? 0) + 1 })
              .eq("id", data.id);
            (data as any).views_count = (data.views_count ?? 0) + 1;
          }
        }
      }
      return json({ success: true, item: data });
    }

    if (action === "list_comments") {
      const { post_id, session_token } = body;
      if (!post_id) return json({ error: "post_id requis" }, 400);
      const viewer = await resolveUser(supabase, session_token);
      const { data, error } = await supabase
        .from("blog_comments")
        .select("id, post_id, author_name, content, created_at, user_id")
        .eq("post_id", post_id)
        .eq("is_hidden", false)
        .order("created_at", { ascending: true })
        .limit(500);
      if (error) return json({ error: error.message }, 500);
      // On n'expose jamais user_id publiquement : seul un drapeau d'autorisation est renvoyé.
      const isAdmin = viewer?.grade === "Admin";
      const items = (data ?? []).map((c: Record<string, unknown>) => {
        const { user_id, ...rest } = c;
        return { ...rest, can_delete: isAdmin || (!!viewer && user_id === viewer.id) };
      });
      return json({ success: true, items });
    }


    return json({ error: "Action inconnue" }, 400);
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});
