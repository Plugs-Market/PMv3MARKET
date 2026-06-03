// Liste tous les médias (images & vidéos) stockés dans les buckets Supabase.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...corsHeaders, "Content-Type": "application/json" } });

async function sha256(s: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function authenticateAdmin(supabase: any, sessionToken: string) {
  if (typeof sessionToken !== "string" || sessionToken.length < 10) return null;
  const tokenHash = await sha256(sessionToken);
  const { data: session } = await supabase
    .from("session_tokens").select("user_id, expires_at").eq("token_hash", tokenHash).maybeSingle();
  if (!session || new Date(session.expires_at) < new Date()) return null;
  const { data: user } = await supabase.from("app_users").select("id, grade, grades").eq("id", session.user_id).maybeSingle();
  if (!user) return null;
  const isAdmin = user.grade === "Admin" || (Array.isArray(user.grades) && user.grades.includes("Admin"));
  const isDemoAdmin = user.grade === "Demo Admin" || (Array.isArray(user.grades) && user.grades.includes("Demo Admin"));
  if (!isAdmin && !isDemoAdmin) return null;
  return { user, isAdmin, isDemoAdmin };
}

const IMAGE_EXT = /\.(png|jpe?g|webp|gif|avif|bmp|svg)$/i;
const VIDEO_EXT = /\.(mp4|webm|mov|m4v|ogv|mkv)$/i;

type MediaItem = {
  bucket: string;
  path: string;
  name: string;
  url: string;
  type: "image" | "video";
  size: number | null;
  updated_at: string | null;
  created_at: string | null;
};

async function listRecursive(supabase: any, bucket: string, prefix = "", acc: MediaItem[] = []): Promise<MediaItem[]> {
  let offset = 0;
  const limit = 1000;
  while (true) {
    const { data, error } = await supabase.storage.from(bucket).list(prefix, {
      limit, offset, sortBy: { column: "updated_at", order: "desc" },
    });
    if (error) { console.error(`list ${bucket}/${prefix}:`, error.message); break; }
    if (!data || data.length === 0) break;
    for (const entry of data) {
      const fullPath = prefix ? `${prefix}/${entry.name}` : entry.name;
      // Folders have id === null
      if (entry.id === null) {
        await listRecursive(supabase, bucket, fullPath, acc);
      } else {
        const isImg = IMAGE_EXT.test(entry.name);
        const isVid = VIDEO_EXT.test(entry.name);
        if (!isImg && !isVid) continue;
        const { data: pub } = supabase.storage.from(bucket).getPublicUrl(fullPath);
        acc.push({
          bucket,
          path: fullPath,
          name: entry.name,
          url: pub.publicUrl,
          type: isImg ? "image" : "video",
          size: entry.metadata?.size ?? null,
          updated_at: entry.updated_at ?? null,
          created_at: entry.created_at ?? null,
        });
      }
    }
    if (data.length < limit) break;
    offset += limit;
  }
  return acc;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const body = await req.json().catch(() => ({}));
    const sessionToken = body.session_token || "";
    const action = body.action || "list_all";

    const auth = await authenticateAdmin(supabase, sessionToken);
    if (!auth) return json({ success: false, error: "Non autorisé" }, 401);

    if (action === "list_all") {
      const { data: buckets, error: bErr } = await supabase.storage.listBuckets();
      if (bErr) return json({ success: false, error: bErr.message }, 500);
      const publicBuckets = (buckets || []).filter((b: any) => b.public);
      const items: MediaItem[] = [];
      for (const b of publicBuckets) {
        await listRecursive(supabase, b.name, "", items);
      }
      items.sort((a, b) => {
        const da = a.updated_at || a.created_at || "";
        const db = b.updated_at || b.created_at || "";
        return db.localeCompare(da);
      });
      return json({ success: true, items, buckets: publicBuckets.map((b: any) => b.name) });
    }

    if (action === "delete") {
      if (!auth.isAdmin) return json({ success: false, error: "Lecture seule" }, 403);
      const { bucket, path } = body;
      if (!bucket || !path) return json({ success: false, error: "Paramètres manquants" }, 400);
      const { error } = await supabase.storage.from(bucket).remove([path]);
      if (error) return json({ success: false, error: error.message }, 500);
      return json({ success: true });
    }

    return json({ success: false, error: "Action inconnue" }, 400);
  } catch (e: any) {
    console.error("admin-media:", e?.message);
    return json({ success: false, error: e?.message || "Erreur" }, 500);
  }
});
