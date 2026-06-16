// Edge function: admin-backup
// Gestion des paramètres + historique. Réservée aux admins.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";
import { hashSessionToken, legacySessionTokenHash } from "../_shared/session-crypto.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

async function hashToken(value: string): Promise<string> {
  const data = new TextEncoder().encode(value);
  const buf = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function verifyAdmin(supabase: any, token: string) {
  if (!token) return null;
  const h = await hashToken(token);
  const { data: s } = await supabase
    .from("session_tokens").select("user_id")
    .eq("token_hash", h).gt("expires_at", new Date().toISOString()).limit(1);
  if (!s?.length) return null;
  const { data: u } = await supabase.from("app_users").select("grade").eq("id", s[0].user_id).single();
  if (!u || u.grade !== "Admin") return null;
  return u;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  try {
    const { action, token, settings, historyId } = await req.json();
    const admin = await verifyAdmin(supabase, token);
    if (!admin) {
      return new Response(JSON.stringify({ success: false, error: "Non autorisé" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (action === "get") {
      const { data: s } = await supabase.from("backup_settings").select("*").limit(1).single();
      const { data: h } = await supabase.from("backup_history")
        .select("*").order("started_at", { ascending: false }).limit(50);
      return new Response(JSON.stringify({ success: true, settings: s, history: h || [] }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (action === "update") {
      const patch: any = {};
      if (typeof settings.enabled === "boolean") patch.enabled = settings.enabled;
      if (Number.isInteger(settings.frequency_hours) && settings.frequency_hours >= 1 && settings.frequency_hours <= 720) {
        patch.frequency_hours = settings.frequency_hours;
      }
      if (Number.isInteger(settings.retention_count) && settings.retention_count >= 1 && settings.retention_count <= 365) {
        patch.retention_count = settings.retention_count;
      }
      if (typeof settings.drive_folder_name === "string" && settings.drive_folder_name.trim()) {
        patch.drive_folder_name = settings.drive_folder_name.trim().slice(0, 200);
      }
      const { data: cur } = await supabase.from("backup_settings").select("id").limit(1).single();
      await supabase.from("backup_settings").update(patch).eq("id", cur.id);
      return new Response(JSON.stringify({ success: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (action === "run-now") {
      const svc = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
      const url = `${Deno.env.get("SUPABASE_URL")}/functions/v1/backup-run`;
      const r = await fetch(url, {
        method: "POST",
        headers: { Authorization: `Bearer ${svc}`, "Content-Type": "application/json" },
        body: JSON.stringify({ trigger: "manual", force: true }),
      });
      const j = await r.json();
      return new Response(JSON.stringify(j), {
        status: r.status, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (action === "delete-history") {
      if (!historyId) throw new Error("historyId required");
      await supabase.from("backup_history").delete().eq("id", historyId);
      return new Response(JSON.stringify({ success: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ success: false, error: "Action inconnue" }), {
      status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e: any) {
    return new Response(JSON.stringify({ success: false, error: e?.message || String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
