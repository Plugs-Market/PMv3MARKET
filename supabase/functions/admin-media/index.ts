// Liste tous les médias (images & vidéos) stockés dans les buckets Supabase + gestion des albums.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { hashSessionToken, legacySessionTokenHash } from "../_shared/session-crypto.ts";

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
      await supabase.from("media_album_items").delete().eq("bucket", bucket).eq("path", path);
      return json({ success: true });
    }

    // ===== Albums =====
    if (action === "list_albums") {
      const { data: albums, error } = await supabase
        .from("media_albums")
        .select("id, name, description, cover_bucket, cover_path, created_at, updated_at")
        .order("created_at", { ascending: false });
      if (error) return json({ success: false, error: error.message }, 500);
      const { data: items } = await supabase
        .from("media_album_items")
        .select("album_id, bucket, path");
      const counts: Record<string, number> = {};
      const covers: Record<string, { bucket: string; path: string }> = {};
      (items || []).forEach((it: any) => {
        counts[it.album_id] = (counts[it.album_id] || 0) + 1;
        if (!covers[it.album_id]) covers[it.album_id] = { bucket: it.bucket, path: it.path };
      });
      const enriched = (albums || []).map((a: any) => {
        const cov = a.cover_path ? { bucket: a.cover_bucket, path: a.cover_path } : covers[a.id];
        let cover_url: string | null = null;
        if (cov) {
          const { data: pub } = supabase.storage.from(cov.bucket).getPublicUrl(cov.path);
          cover_url = pub.publicUrl;
        }
        return { ...a, count: counts[a.id] || 0, cover_url };
      });
      return json({ success: true, albums: enriched });
    }

    if (action === "create_album") {
      if (!auth.isAdmin) return json({ success: false, error: "Lecture seule" }, 403);
      const name = String(body.name || "").trim();
      if (!name) return json({ success: false, error: "Nom requis" }, 400);
      const description = body.description ? String(body.description).slice(0, 500) : null;
      const { data, error } = await supabase
        .from("media_albums")
        .insert({ name: name.slice(0, 120), description })
        .select()
        .single();
      if (error) return json({ success: false, error: error.message }, 500);
      return json({ success: true, album: data });
    }

    if (action === "delete_album") {
      if (!auth.isAdmin) return json({ success: false, error: "Lecture seule" }, 403);
      const { album_id } = body;
      if (!album_id) return json({ success: false, error: "album_id requis" }, 400);
      const { error } = await supabase.from("media_albums").delete().eq("id", album_id);
      if (error) return json({ success: false, error: error.message }, 500);
      return json({ success: true });
    }

    if (action === "rename_album") {
      if (!auth.isAdmin) return json({ success: false, error: "Lecture seule" }, 403);
      const { album_id, name } = body;
      if (!album_id || !name) return json({ success: false, error: "Paramètres manquants" }, 400);
      const { error } = await supabase.from("media_albums").update({ name: String(name).slice(0, 120) }).eq("id", album_id);
      if (error) return json({ success: false, error: error.message }, 500);
      return json({ success: true });
    }

    if (action === "add_to_albums") {
      if (!auth.isAdmin) return json({ success: false, error: "Lecture seule" }, 403);
      const { bucket, path, album_ids } = body;
      if (!bucket || !path || !Array.isArray(album_ids)) {
        return json({ success: false, error: "Paramètres manquants" }, 400);
      }
      if (album_ids.length === 0) return json({ success: true });
      const rows = album_ids.map((id: string) => ({ album_id: id, bucket, path }));
      const { error } = await supabase.from("media_album_items").upsert(rows, { onConflict: "album_id,bucket,path", ignoreDuplicates: true });
      if (error) return json({ success: false, error: error.message }, 500);
      return json({ success: true });
    }

    if (action === "set_media_albums") {
      // Remplace l'appartenance d'un média (bucket+path) aux albums fournis
      if (!auth.isAdmin) return json({ success: false, error: "Lecture seule" }, 403);
      const { bucket, path, album_ids } = body;
      if (!bucket || !path || !Array.isArray(album_ids)) {
        return json({ success: false, error: "Paramètres manquants" }, 400);
      }
      // delete all existing
      await supabase.from("media_album_items").delete().eq("bucket", bucket).eq("path", path);
      if (album_ids.length > 0) {
        const rows = album_ids.map((id: string) => ({ album_id: id, bucket, path }));
        const { error } = await supabase.from("media_album_items").insert(rows);
        if (error) return json({ success: false, error: error.message }, 500);
      }
      return json({ success: true });
    }

    if (action === "list_album_items") {
      const { album_id } = body;
      if (!album_id) return json({ success: false, error: "album_id requis" }, 400);
      const { data, error } = await supabase
        .from("media_album_items")
        .select("bucket, path, added_at")
        .eq("album_id", album_id)
        .order("added_at", { ascending: false });
      if (error) return json({ success: false, error: error.message }, 500);
      const items = (data || []).map((it: any) => {
        const { data: pub } = supabase.storage.from(it.bucket).getPublicUrl(it.path);
        const isImg = IMAGE_EXT.test(it.path);
        return {
          bucket: it.bucket,
          path: it.path,
          name: it.path.split("/").pop() || it.path,
          url: pub.publicUrl,
          type: isImg ? "image" : "video",
          added_at: it.added_at,
        };
      });
      return json({ success: true, items });
    }

    if (action === "remove_from_album") {
      if (!auth.isAdmin) return json({ success: false, error: "Lecture seule" }, 403);
      const { album_id, bucket, path } = body;
      if (!album_id || !bucket || !path) return json({ success: false, error: "Paramètres manquants" }, 400);
      const { error } = await supabase
        .from("media_album_items")
        .delete()
        .eq("album_id", album_id).eq("bucket", bucket).eq("path", path);
      if (error) return json({ success: false, error: error.message }, 500);
      return json({ success: true });
    }

    if (action === "get_media_albums") {
      const { bucket, path } = body;
      if (!bucket || !path) return json({ success: false, error: "Paramètres manquants" }, 400);
      const { data, error } = await supabase
        .from("media_album_items")
        .select("album_id")
        .eq("bucket", bucket).eq("path", path);
      if (error) return json({ success: false, error: error.message }, 500);
      return json({ success: true, album_ids: (data || []).map((r: any) => r.album_id) });
    }

    if (action === "get_metadata") {
      const { bucket, path } = body;
      if (!bucket || !path) return json({ success: false, error: "Paramètres manquants" }, 400);
      const { data, error } = await supabase
        .from("media_metadata")
        .select("title, description, tags")
        .eq("bucket", bucket).eq("path", path)
        .maybeSingle();
      if (error) return json({ success: false, error: error.message }, 500);
      return json({ success: true, metadata: data || { title: null, description: null, tags: [] } });
    }

    if (action === "set_metadata") {
      if (!auth.isAdmin) return json({ success: false, error: "Lecture seule" }, 403);
      const { bucket, path } = body;
      if (!bucket || !path) return json({ success: false, error: "Paramètres manquants" }, 400);
      const title = body.title ? String(body.title).slice(0, 200) : null;
      const description = body.description ? String(body.description).slice(0, 5000) : null;
      const tags = Array.isArray(body.tags)
        ? body.tags.map((t: any) => String(t).trim()).filter(Boolean).slice(0, 30)
        : [];
      const { error } = await supabase
        .from("media_metadata")
        .upsert({ bucket, path, title, description, tags }, { onConflict: "bucket,path" });
      if (error) return json({ success: false, error: error.message }, 500);
      return json({ success: true });
    }

    return json({ success: false, error: "Action inconnue" }, 400);
  } catch (e: any) {
    console.error("admin-media:", e?.message);
    return json({ success: false, error: e?.message || "Erreur" }, 500);
  }
});
