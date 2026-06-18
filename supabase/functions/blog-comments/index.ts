import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { hashSessionToken, legacySessionTokenHash } from "../_shared/session-crypto.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

async function getUser(supabase: ReturnType<typeof createClient>, token: string | null) {
  if (!token) return null;
  const tokenHash = await hashSessionToken(token);
  const { data: session } = await supabase
    .from("session_tokens")
    .select("user_id, expires_at")
    .in("token_hash", [tokenHash, await legacySessionTokenHash(token)])
    .maybeSingle();
  if (!session || new Date(session.expires_at as string) < new Date()) return null;
  const { data: user } = await supabase
    .from("app_users").select("id, username, grade").eq("id", session.user_id).maybeSingle();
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
    const user = await getUser(supabase, session_token || null);
    if (!user) return json({ error: "Connexion requise" }, 401);

    if (action === "add_comment") {
      const { post_id, content } = body;
      if (!post_id || !content?.trim()) return json({ error: "Contenu requis" }, 400);
      if (content.length > 4000) return json({ error: "Trop long" }, 400);
      // basic rate limit: max 5 comments / 60s
      const since = new Date(Date.now() - 60_000).toISOString();
      const { count } = await supabase
        .from("blog_comments")
        .select("id", { count: "exact", head: true })
        .eq("user_id", user.id)
        .gte("created_at", since);
      if ((count ?? 0) >= 5) return json({ error: "Trop de commentaires, ralentissez." }, 429);
      const { data, error } = await supabase.from("blog_comments").insert({
        post_id,
        user_id: user.id,
        author_name: user.username || "Utilisateur",
        content: content.trim(),
      }).select().maybeSingle();
      if (error) return json({ error: error.message }, 500);
      return json({ success: true, item: data });
    }

    if (action === "delete_comment") {
      const { id } = body;
      if (!id) return json({ error: "id requis" }, 400);
      const { data: existing } = await supabase
        .from("blog_comments").select("user_id").eq("id", id).maybeSingle();
      if (!existing) return json({ error: "Introuvable" }, 404);
      const isOwner = existing.user_id === user.id;
      const isAdmin = user.grade === "Admin";
      if (!isOwner && !isAdmin) return json({ error: "Non autorisé" }, 403);
      const { error } = await supabase.from("blog_comments").delete().eq("id", id);
      if (error) return json({ error: error.message }, 500);
      return json({ success: true });
    }

    return json({ error: "Action inconnue" }, 400);
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});
