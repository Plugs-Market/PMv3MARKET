/**
 * Gestion admin de la médiathèque (buckets publics + albums + métadonnées).
 * Portage fidèle de l'edge function `admin-media` vers TanStack Start.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { requireAdmin } from "@/lib/server/session.server";

const IMAGE_EXT = /\.(png|jpe?g|webp|gif|avif|bmp|svg)$/i;
const VIDEO_EXT = /\.(mp4|webm|mov|m4v|ogv|mkv)$/i;

export type MediaItem = {
  bucket: string;
  path: string;
  name: string;
  url: string;
  type: "image" | "video";
  size: number | null;
  updated_at: string | null;
  created_at: string | null;
};

function db() {
  return supabaseAdmin as any;
}

async function listRecursive(bucket: string, prefix = "", acc: MediaItem[] = []): Promise<MediaItem[]> {
  let offset = 0;
  const limit = 1000;
  // eslint-disable-next-line no-constant-condition
  while (true) {
    const { data, error } = await db().storage.from(bucket).list(prefix, {
      limit,
      offset,
      sortBy: { column: "updated_at", order: "desc" },
    });
    if (error) {
      console.error(`list ${bucket}/${prefix}:`, error.message);
      break;
    }
    if (!data || data.length === 0) break;
    for (const entry of data) {
      const fullPath = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.id === null) {
        await listRecursive(bucket, fullPath, acc);
      } else {
        const isImg = IMAGE_EXT.test(entry.name);
        const isVid = VIDEO_EXT.test(entry.name);
        if (!isImg && !isVid) continue;
        const { data: pub } = db().storage.from(bucket).getPublicUrl(fullPath);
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

type Body = Record<string, any>;

/**
 * Dispatcher identique au contrat HTTP historique : renvoie toujours
 * `{ success, ... }` afin que les composants existants restent inchangés.
 */
export async function handleAdminMedia(body: Body) {
  const action = body.action || "list_all";
  await requireAdmin(body.session_token);
  const supabase = db();

  if (action === "list_all") {
    const { data: buckets, error: bErr } = await supabase.storage.listBuckets();
    if (bErr) return { success: false, error: bErr.message };
    const publicBuckets = (buckets || []).filter((b: any) => b.public);
    const items: MediaItem[] = [];
    for (const b of publicBuckets) {
      await listRecursive(b.name, "", items);
    }
    items.sort((a, b) => {
      const da = a.updated_at || a.created_at || "";
      const dbb = b.updated_at || b.created_at || "";
      return dbb.localeCompare(da);
    });
    return { success: true, items, buckets: publicBuckets.map((b: any) => b.name) };
  }

  if (action === "delete") {
    const { bucket, path } = body;
    if (!bucket || !path) return { success: false, error: "Paramètres manquants" };
    const { error } = await supabase.storage.from(bucket).remove([path]);
    if (error) return { success: false, error: error.message };
    await supabase.from("media_album_items").delete().eq("bucket", bucket).eq("path", path);
    return { success: true };
  }

  if (action === "list_albums") {
    const { data: albums, error } = await supabase
      .from("media_albums")
      .select("id, name, description, cover_bucket, cover_path, created_at, updated_at")
      .order("created_at", { ascending: false });
    if (error) return { success: false, error: error.message };
    const { data: items } = await supabase.from("media_album_items").select("album_id, bucket, path");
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
    return { success: true, albums: enriched };
  }

  if (action === "create_album") {
    const name = String(body.name || "").trim();
    if (!name) return { success: false, error: "Nom requis" };
    const description = body.description ? String(body.description).slice(0, 500) : null;
    const { data, error } = await supabase
      .from("media_albums")
      .insert({ name: name.slice(0, 120), description })
      .select()
      .single();
    if (error) return { success: false, error: error.message };
    return { success: true, album: data };
  }

  if (action === "delete_album") {
    const { album_id } = body;
    if (!album_id) return { success: false, error: "album_id requis" };
    const { error } = await supabase.from("media_albums").delete().eq("id", album_id);
    if (error) return { success: false, error: error.message };
    return { success: true };
  }

  if (action === "rename_album") {
    const { album_id, name } = body;
    if (!album_id || !name) return { success: false, error: "Paramètres manquants" };
    const { error } = await supabase
      .from("media_albums")
      .update({ name: String(name).slice(0, 120) })
      .eq("id", album_id);
    if (error) return { success: false, error: error.message };
    return { success: true };
  }

  if (action === "add_to_albums") {
    const { bucket, path, album_ids } = body;
    if (!bucket || !path || !Array.isArray(album_ids)) return { success: false, error: "Paramètres manquants" };
    if (album_ids.length === 0) return { success: true };
    const rows = album_ids.map((id: string) => ({ album_id: id, bucket, path }));
    const { error } = await supabase
      .from("media_album_items")
      .upsert(rows, { onConflict: "album_id,bucket,path", ignoreDuplicates: true });
    if (error) return { success: false, error: error.message };
    return { success: true };
  }

  if (action === "set_media_albums") {
    const { bucket, path, album_ids } = body;
    if (!bucket || !path || !Array.isArray(album_ids)) return { success: false, error: "Paramètres manquants" };
    await supabase.from("media_album_items").delete().eq("bucket", bucket).eq("path", path);
    if (album_ids.length > 0) {
      const rows = album_ids.map((id: string) => ({ album_id: id, bucket, path }));
      const { error } = await supabase.from("media_album_items").insert(rows);
      if (error) return { success: false, error: error.message };
    }
    return { success: true };
  }

  if (action === "list_album_items") {
    const { album_id } = body;
    if (!album_id) return { success: false, error: "album_id requis" };
    const { data, error } = await supabase
      .from("media_album_items")
      .select("bucket, path, added_at")
      .eq("album_id", album_id)
      .order("added_at", { ascending: false });
    if (error) return { success: false, error: error.message };
    const items = (data || []).map((it: any) => {
      const { data: pub } = supabase.storage.from(it.bucket).getPublicUrl(it.path);
      const isImg = IMAGE_EXT.test(it.path);
      const isVid = VIDEO_EXT.test(it.path);
      return {
        bucket: it.bucket,
        path: it.path,
        name: it.path.split("/").pop() || it.path,
        url: pub.publicUrl,
        type: isImg ? "image" : isVid ? "video" : "image",
        size: null,
        updated_at: it.added_at ?? null,
        created_at: it.added_at ?? null,
      };
    });
    return { success: true, items };
  }

  if (action === "remove_from_album") {
    const { album_id, bucket, path } = body;
    if (!album_id || !bucket || !path) return { success: false, error: "Paramètres manquants" };
    const { error } = await supabase
      .from("media_album_items")
      .delete()
      .eq("album_id", album_id)
      .eq("bucket", bucket)
      .eq("path", path);
    if (error) return { success: false, error: error.message };
    return { success: true };
  }

  if (action === "get_media_albums") {
    const { bucket, path } = body;
    if (!bucket || !path) return { success: false, error: "Paramètres manquants" };
    const { data, error } = await supabase
      .from("media_album_items")
      .select("album_id")
      .eq("bucket", bucket)
      .eq("path", path);
    if (error) return { success: false, error: error.message };
    return { success: true, album_ids: (data || []).map((r: any) => r.album_id) };
  }

  if (action === "get_metadata") {
    const { bucket, path } = body;
    if (!bucket || !path) return { success: false, error: "Paramètres manquants" };
    const { data, error } = await supabase
      .from("media_metadata")
      .select("title, description, tags")
      .eq("bucket", bucket)
      .eq("path", path)
      .maybeSingle();
    if (error) return { success: false, error: error.message };
    return { success: true, metadata: data || { title: null, description: null, tags: [] } };
  }

  if (action === "set_metadata") {
    const { bucket, path } = body;
    if (!bucket || !path) return { success: false, error: "Paramètres manquants" };
    const title = body.title ? String(body.title).slice(0, 200) : null;
    const description = body.description ? String(body.description).slice(0, 5000) : null;
    const tags = Array.isArray(body.tags)
      ? body.tags.map((t: any) => String(t).trim()).filter(Boolean).slice(0, 30)
      : [];
    const { error } = await supabase
      .from("media_metadata")
      .upsert({ bucket, path, title, description, tags }, { onConflict: "bucket,path" });
    if (error) return { success: false, error: error.message };
    return { success: true };
  }

  return { success: false, error: "Action inconnue" };
}
