import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

async function verifyAdmin(supabase: any, token: string) {
  const { data: session } = await supabase
    .from("session_tokens")
    .select("user_id")
    .eq("token_hash", token)
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();
  if (!session) return null;
  const { data: user } = await supabase
    .from("app_users")
    .select("id, grade")
    .eq("id", session.user_id)
    .maybeSingle();
  if (!user || (user.grade !== "Admin" && user.grade !== "Demo Admin")) return null;
  return user;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    const body = await req.json();
    const { action, token } = body;

    const user = await verifyAdmin(supabase, token);
    if (!user) {
      return new Response(JSON.stringify({ error: "Non autorisé" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const isReadOnly = user.grade === "Demo Admin";

    // LIST
    if (action === "list") {
      const { data, error } = await supabase
        .from("changelogs")
        .select("*")
        .order("published_at", { ascending: false });
      if (error) throw error;
      return new Response(JSON.stringify({ changelogs: data }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // CREATE
    if (action === "create") {
      if (isReadOnly) throw new Error("Accès en lecture seule");
      const { title, version, content, is_published } = body;
      if (!title) throw new Error("Titre requis");
      const { data, error } = await supabase
        .from("changelogs")
        .insert({ title, version: version || "", content: content || "", is_published: !!is_published })
        .select()
        .single();
      if (error) throw error;
      return new Response(JSON.stringify({ changelog: data }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // UPDATE
    if (action === "update") {
      if (isReadOnly) throw new Error("Accès en lecture seule");
      const { id, title, version, content, is_published } = body;
      if (!id) throw new Error("ID requis");
      const updates: any = { updated_at: new Date().toISOString() };
      if (title !== undefined) updates.title = title;
      if (version !== undefined) updates.version = version;
      if (content !== undefined) updates.content = content;
      if (is_published !== undefined) updates.is_published = is_published;
      const { data, error } = await supabase
        .from("changelogs")
        .update(updates)
        .eq("id", id)
        .select()
        .single();
      if (error) throw error;
      return new Response(JSON.stringify({ changelog: data }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // DELETE
    if (action === "delete") {
      if (isReadOnly) throw new Error("Accès en lecture seule");
      const { id } = body;
      if (!id) throw new Error("ID requis");
      const { error } = await supabase.from("changelogs").delete().eq("id", id);
      if (error) throw error;
      return new Response(JSON.stringify({ success: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    throw new Error("Action inconnue");
  } catch (e) {
    return new Response(JSON.stringify({ error: e.message }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
