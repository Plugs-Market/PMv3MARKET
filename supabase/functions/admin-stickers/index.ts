// Gestion admin des packs de stickers et emojis personnalisés.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { hashSessionToken, legacySessionTokenHash } from "../_shared/session-crypto.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...corsHeaders, "Content-Type": "application/json" } });
const allowedImageTypes = new Set(["image/png", "image/webp", "image/gif", "image/jpeg"]);

async function sha256(s: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function authenticateAdmin(supabase: any, sessionToken: string) {
  if (typeof sessionToken !== "string" || sessionToken.length < 10) return null;
  const tokenHash = await sha256(sessionToken);
  const { data: session } = await supabase.from("session_tokens").select("user_id, expires_at").eq("token_hash", tokenHash).maybeSingle();
  if (!session || new Date(session.expires_at) < new Date()) return null;
  const { data: user } = await supabase.from("app_users").select("id, username, grade, grades").eq("id", session.user_id).maybeSingle();
  if (!user) return null;
  const isAdmin = user.grade === "Admin" || (Array.isArray(user.grades) && user.grades.includes("Admin"));
  const isDemoAdmin = user.grade === "Demo Admin" || (Array.isArray(user.grades) && user.grades.includes("Demo Admin"));
  return { user, isAdmin, isDemoAdmin };
}

function slugify(s: string) {
  return s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || `pack-${Date.now()}`;
}

async function uploadImage(supabase: any, file: File, folder: string): Promise<string> {
  const ext = (file.name.split(".").pop() || "png").toLowerCase().replace(/[^a-z0-9]/g, "");
  const path = `${folder}/${crypto.randomUUID()}.${ext || "png"}`;
  const buf = await file.arrayBuffer();
  const { error } = await supabase.storage.from("chat-stickers").upload(path, buf, { contentType: file.type || "image/png", upsert: false });
  if (error) throw new Error(error.message);
  const { data } = supabase.storage.from("chat-stickers").getPublicUrl(path);
  return data.publicUrl;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const ct = req.headers.get("content-type") || "";

    let sessionToken = "";
    let action = "";
    let body: Record<string, any> = {};
    let formData: FormData | null = null;

    if (ct.includes("multipart/form-data")) {
      formData = await req.formData();
      sessionToken = (formData.get("session_token") as string) || "";
      action = (formData.get("action") as string) || "";
    } else {
      body = await req.json().catch(() => ({}));
      sessionToken = body.session_token || "";
      action = body.action || "";
    }

    const auth = await authenticateAdmin(supabase, sessionToken);
    if (!auth || (!auth.isAdmin && !auth.isDemoAdmin)) return json({ success: false, error: "Non autorisé" }, 403);

    // ============ LIST ============
    if (action === "list_all") {
      const [packs, stickers, ePacks, emojis] = await Promise.all([
        supabase.from("sticker_packs").select("*").order("position").order("created_at"),
        supabase.from("stickers").select("*").order("position").order("created_at"),
        supabase.from("custom_emoji_packs").select("*").order("position").order("created_at"),
        supabase.from("custom_emojis").select("*").order("position").order("created_at"),
      ]);
      return json({
        success: true,
        sticker_packs: packs.data || [],
        stickers: stickers.data || [],
        emoji_packs: ePacks.data || [],
        emojis: emojis.data || [],
      });
    }

    // Demo Admin = lecture seule à partir d'ici
    if (auth.isDemoAdmin && !auth.isAdmin) return json({ success: false, error: "Lecture seule (Demo Admin)" }, 403);

    // ============ STICKER PACKS ============
    if (action === "create_sticker_pack" && formData) {
      const name = ((formData.get("name") as string) || "").trim();
      if (!name) return json({ success: false, error: "Nom requis" }, 400);
      const cover = formData.get("cover") as File | null;
      let coverUrl: string | null = null;
      if (cover && cover.size > 0) coverUrl = await uploadImage(supabase, cover, "covers");

      const slug = slugify(name) + "-" + crypto.randomUUID().slice(0, 6);
      const { data, error } = await supabase.from("sticker_packs").insert({ name, slug, cover_url: coverUrl }).select().single();
      if (error) return json({ success: false, error: error.message }, 500);
      return json({ success: true, pack: data });
    }

    if (action === "update_sticker_pack_cover" && formData) {
      const packId = (formData.get("pack_id") as string) || "";
      if (!packId) return json({ success: false, error: "pack_id requis" }, 400);
      const cover = formData.get("cover") as File | null;
      if (!cover || cover.size === 0) return json({ success: false, error: "Fichier requis" }, 400);
      if (!allowedImageTypes.has(cover.type)) return json({ success: false, error: "Format non supporté" }, 400);
      const coverUrl = await uploadImage(supabase, cover, "covers");
      const { data, error } = await supabase.from("sticker_packs").update({ cover_url: coverUrl }).eq("id", packId).select().single();
      if (error) return json({ success: false, error: error.message }, 500);
      return json({ success: true, pack: data });
    }

    if (action === "delete_sticker_pack") {
      const id = body.pack_id;
      if (!id) return json({ success: false, error: "pack_id requis" }, 400);
      await supabase.from("sticker_packs").delete().eq("id", id);
      return json({ success: true });
    }

    if (action === "add_stickers" && formData) {
      const packId = (formData.get("pack_id") as string) || "";
      if (!packId) return json({ success: false, error: "pack_id requis" }, 400);
      const files = formData.getAll("files") as File[];
      if (!files.length) return json({ success: false, error: "Aucun fichier" }, 400);

      const { data: existing } = await supabase.from("stickers").select("position").eq("pack_id", packId).order("position", { ascending: false }).limit(1);
      let pos = (existing?.[0]?.position ?? -1) + 1;

      const inserted: any[] = [];
      const rejected: string[] = [];
      for (const f of files.slice(0, 30)) {
        if (!f || f.size === 0) { rejected.push("Fichier vide"); continue; }
        if (!allowedImageTypes.has(f.type)) { rejected.push(`${f.name}: format non supporté`); continue; }
        const url = await uploadImage(supabase, f, `stickers/${packId}`);
        const { data, error } = await supabase.from("stickers").insert({ pack_id: packId, image_url: url, position: pos++ }).select().single();
        if (error) rejected.push(`${f.name}: ${error.message}`);
        else if (data) inserted.push(data);
      }
      if (inserted.length === 0) return json({ success: false, error: rejected[0] || "Aucun sticker ajouté" }, 400);
      return json({ success: true, stickers: inserted });
    }

    if (action === "delete_sticker") {
      const id = body.sticker_id;
      if (!id) return json({ success: false, error: "sticker_id requis" }, 400);
      await supabase.from("stickers").delete().eq("id", id);
      return json({ success: true });
    }

    // ============ EMOJI PACKS ============
    if (action === "create_emoji_pack") {
      const name = (body.name || "").trim();
      if (!name) return json({ success: false, error: "Nom requis" }, 400);
      const slug = slugify(name) + "-" + crypto.randomUUID().slice(0, 6);
      const { data, error } = await supabase.from("custom_emoji_packs").insert({ name, slug }).select().single();
      if (error) return json({ success: false, error: error.message }, 500);
      return json({ success: true, pack: data });
    }

    if (action === "delete_emoji_pack") {
      const id = body.pack_id;
      if (!id) return json({ success: false, error: "pack_id requis" }, 400);
      await supabase.from("custom_emoji_packs").delete().eq("id", id);
      return json({ success: true });
    }

    if (action === "add_emoji" && formData) {
      const packId = (formData.get("pack_id") as string) || "";
      const shortcode = ((formData.get("shortcode") as string) || "").trim().toLowerCase().replace(/[^a-z0-9_]/g, "");
      const file = formData.get("file") as File | null;
      if (!packId || !shortcode || !file || file.size === 0) return json({ success: false, error: "Paramètres invalides" }, 400);
      if (!allowedImageTypes.has(file.type)) return json({ success: false, error: "Format non supporté" }, 400);
      const url = await uploadImage(supabase, file, `emojis/${packId}`);
      const { data: existing } = await supabase.from("custom_emojis").select("position").eq("pack_id", packId).order("position", { ascending: false }).limit(1);
      const pos = (existing?.[0]?.position ?? -1) + 1;
      const { data, error } = await supabase.from("custom_emojis").insert({ pack_id: packId, shortcode, image_url: url, position: pos }).select().single();
      if (error) return json({ success: false, error: error.message }, 500);
      return json({ success: true, emoji: data });
    }

    if (action === "delete_emoji") {
      const id = body.emoji_id;
      if (!id) return json({ success: false, error: "emoji_id requis" }, 400);
      await supabase.from("custom_emojis").delete().eq("id", id);
      return json({ success: true });
    }

    return json({ success: false, error: "Action inconnue" }, 400);
  } catch (e) {
    return json({ success: false, error: String(e) }, 500);
  }
});
