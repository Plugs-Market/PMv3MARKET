// Renvoie la liste des outils MCP désactivés par l'administrateur.
// Appelée par le serveur MCP avant chaque exécution d'outil (avec cache court).

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const supabase = createClient(
      (Deno.env.get("SUPABASE_URL") || "").replace(/\/+$/, ""),
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "",
    );
    const { data, error } = await supabase
      .from("mcp_tool_settings")
      .select("tool_name, enabled")
      .eq("enabled", false);
    if (error) throw error;
    return json({ success: true, disabled: (data || []).map((r) => r.tool_name as string) });
  } catch (e) {
    // En cas d'erreur, ne bloque pas le serveur : aucun outil désactivé.
    return json({ success: false, disabled: [], error: e instanceof Error ? e.message : "Erreur" });
  }
});
