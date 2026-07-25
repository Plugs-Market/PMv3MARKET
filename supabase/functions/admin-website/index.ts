import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { hashSessionToken, legacySessionTokenHash } from "../_shared/session-crypto.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

class ConfigError extends Error {}

async function verifyAdmin(supabase: any, sessionToken: string) {
  let tokenHash: string;
  let legacyHash: string;
  try {
    tokenHash = await hashSessionToken(sessionToken);
    legacyHash = await legacySessionTokenHash(sessionToken);
  } catch (e: any) {
    if (String(e?.message || "").includes("AES_ENCRYPTION_KEY")) {
      throw new ConfigError("AES_ENCRYPTION_KEY n'est pas configuré sur ce projet. Ajoutez-le dans les secrets Lovable Cloud puis réessayez.");
    }
    throw e;
  }

  const { data: session } = await supabase
    .from("session_tokens")
    .select("user_id, expires_at")
    .in("token_hash", [tokenHash, legacyHash])
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();

  if (!session) return null;

  const { data: user } = await supabase
    .from("app_users")
    .select("id, username, grade")
    .eq("id", session.user_id)
    .maybeSingle();

  if (!user || (user.grade !== "Admin")) return null;
  return user;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    const contentType = req.headers.get("content-type") || "";

    // Handle multipart form upload
    if (contentType.includes("multipart/form-data")) {
      const formData = await req.formData();
      const action = formData.get("action") as string;
      const sessionToken = formData.get("session_token") as string;

      if (!sessionToken) return json({ success: false, error: "Non authentifié" }, 401);

      const user = await verifyAdmin(supabase, sessionToken);
      if (!user) return json({ success: false, error: "Accès refusé" }, 403);

      const file = formData.get("file") as File | null;
      if (!file) return json({ success: false, error: "Fichier requis" }, 400);

      const isVideoAction = action === "upload_banner_video";
      const allowed = isVideoAction
        ? ["video/mp4", "video/webm"]
        : ["image/jpeg", "image/png", "image/webp"];
      if (!allowed.includes(file.type)) {
        return json({
          success: false,
          error: isVideoAction ? "Format vidéo non supporté. Utilisez MP4 ou WebM compressé (les .MOV sont refusés car trop lourds)." : "Format non supporté (JPG, PNG, WebP)",
        }, 400);
      }

      if (action === "upload_banner") {
        if (file.size > 5 * 1024 * 1024) return json({ success: false, error: "Fichier trop volumineux (max 5 Mo)" }, 400);

        const ext = file.name.split(".").pop()?.toLowerCase() || "jpg";
        const fileName = `banner_${Date.now()}.${ext}`;

        // 1) Upload d'ABORD le nouveau fichier (avant toute suppression)
        const arrayBuffer = await file.arrayBuffer();
        const { error: uploadError } = await supabase.storage
          .from("site-banners")
          .upload(fileName, arrayBuffer, { contentType: file.type, upsert: true });
        if (uploadError) return json({ success: false, error: uploadError.message }, 500);

        const { data: urlData } = supabase.storage.from("site-banners").getPublicUrl(fileName);
        const publicUrl = urlData.publicUrl;

        // 2) Mettre à jour la DB AVANT de supprimer (en cas d'échec on garde l'ancien)
        const updatedAt = new Date().toISOString();
        await supabase.from("site_settings").update({ banner_url: publicUrl, updated_at: updatedAt }).eq("id", 1);

        // 3) Maintenant seulement, nettoyer les ANCIENS banners (UNIQUEMENT les `banner_*`, jamais les autres fichiers du bucket comme pwa_icon_*)
        const { data: oldFiles } = await supabase.storage.from("site-banners").list();
        if (oldFiles) {
          const toRemove = oldFiles
            .filter((f: any) => f.name.startsWith("banner_") && f.name !== fileName)
            .map((f: any) => f.name);
          if (toRemove.length > 0) await supabase.storage.from("site-banners").remove(toRemove);
        }

        return json({ success: true, banner_url: publicUrl, updated_at: updatedAt });
      }

      if (action === "upload_pwa_icon") {
        if (file.size > 2 * 1024 * 1024) return json({ success: false, error: "Fichier trop volumineux (max 2 Mo)" }, 400);

        const ext = file.name.split(".").pop()?.toLowerCase() || "png";
        const fileName = `pwa_icon_${Date.now()}.${ext}`;

        // 1) Upload d'abord (n'efface jamais avant succès)
        const arrayBuffer = await file.arrayBuffer();
        const { error: uploadError } = await supabase.storage
          .from("site-banners")
          .upload(fileName, arrayBuffer, { contentType: file.type, upsert: true });
        if (uploadError) return json({ success: false, error: uploadError.message }, 500);

        const { data: urlData } = supabase.storage.from("site-banners").getPublicUrl(fileName);
        const publicUrl = urlData.publicUrl;

        // 2) Update DB
        await supabase.from("site_settings").update({ pwa_icon_url: publicUrl, updated_at: new Date().toISOString() }).eq("id", 1);

        // 3) Nettoyer UNIQUEMENT les anciens pwa_icon_*, jamais le banner
        const { data: oldPwa } = await supabase.storage.from("site-banners").list();
        if (oldPwa) {
          const toRemove = oldPwa
            .filter((f: any) => f.name.startsWith("pwa_icon_") && f.name !== fileName)
            .map((f: any) => f.name);
          if (toRemove.length > 0) await supabase.storage.from("site-banners").remove(toRemove);
        }

        return json({ success: true, pwa_icon_url: publicUrl });
      }


      if (action === "upload_banner_video") {
        const allowedVideo = ["video/mp4", "video/webm"];
        if (!allowedVideo.includes(file.type)) return json({ success: false, error: "Format vidéo non supporté. MP4 ou WebM uniquement." }, 400);
        // La compression est faite côté client en amont (transparente).
        // On laisse 20 Mo de marge pour les vidéos longues compressées.
        if (file.size > 20 * 1024 * 1024) return json({ success: false, error: "Vidéo trop volumineuse après compression (max 20 Mo). Raccourcissez-la." }, 400);

        const ext = file.name.split(".").pop()?.toLowerCase() || "mp4";
        const fileName = `banner_video_${Date.now()}.${ext}`;
        const videoContentType = ext === "webm" ? "video/webm" : "video/mp4";

        const arrayBuffer = await file.arrayBuffer();
        const { error: uploadError } = await supabase.storage
          .from("site-banner-videos")
          .upload(fileName, arrayBuffer, { contentType: videoContentType, upsert: true });

        if (uploadError) return json({ success: false, error: uploadError.message }, 500);

        const { data: urlData } = supabase.storage.from("site-banner-videos").getPublicUrl(fileName);
        const publicUrl = urlData.publicUrl;

        const { data: current } = await supabase.from("site_settings").select("banner_videos").eq("id", 1).maybeSingle();
        const currentVideos: string[] = (current as any)?.banner_videos || [];
        const next = [...currentVideos, publicUrl];
        const updatedAt = new Date().toISOString();
        await supabase.from("site_settings").update({ banner_videos: next, updated_at: updatedAt }).eq("id", 1);

        return json({ success: true, video_url: publicUrl, banner_videos: next, updated_at: updatedAt });
      }

      if (action === "upload_social_icon") {
        if (file.size > 2 * 1024 * 1024) return json({ success: false, error: "Fichier trop volumineux (max 2 Mo)" }, 400);

        const ext = file.name.split(".").pop()?.toLowerCase() || "jpg";
        const fileName = `social_icon_${Date.now()}.${ext}`;

        const arrayBuffer = await file.arrayBuffer();
        const { error: uploadError } = await supabase.storage
          .from("site-banners")
          .upload(fileName, arrayBuffer, { contentType: file.type, upsert: true });

        if (uploadError) return json({ success: false, error: uploadError.message }, 500);

        const { data: urlData } = supabase.storage.from("site-banners").getPublicUrl(fileName);
        const iconUrl = urlData.publicUrl;

        // Auto-add to presets if not already present
        const { data: existing } = await supabase.from("social_icon_presets").select("id").eq("icon_url", iconUrl).maybeSingle();
        if (!existing) {
          const label = formData.get("label") as string || "";
          await supabase.from("social_icon_presets").insert({ label: label.substring(0, 100), icon_url: iconUrl });
        }

        return json({ success: true, icon_url: iconUrl });
      }

      return json({ success: false, error: "Action inconnue" }, 400);
    }

    // JSON body actions
    const body = await req.json();
    const { action, session_token } = body;

    if (action === "get_settings") {
      const { data, error } = await supabase.from("site_settings").select("*").eq("id", 1).maybeSingle();
      if (error) return json({ success: false, error: error.message }, 500);
      return json({ success: true, settings: data });
    }

    if (action === "get_social_links") {
      const { data, error } = await supabase.from("social_links").select("*").eq("is_active", true).order("sort_order");
      if (error) return json({ success: false, error: error.message }, 500);
      return json({ success: true, links: data || [] });
    }

    if (action === "get_icon_presets") {
      const { data, error } = await supabase.from("social_icon_presets").select("*").order("created_at");
      if (error) return json({ success: false, error: error.message }, 500);
      return json({ success: true, presets: data || [] });
    }

    if (action === "get_theme") {
      // Renvoie la palette par défaut (fallback: theme_settings, puis DEFAULTS côté client)
      const { data: def } = await supabase
        .from("theme_palettes")
        .select("*")
        .eq("is_default", true)
        .maybeSingle();
      if (def) return json({ success: true, theme: def });
      const { data } = await supabase.from("theme_settings").select("*").eq("id", 1).maybeSingle();
      return json({ success: true, theme: data });
    }

    if (action === "list_palettes") {
      const { data, error } = await supabase
        .from("theme_palettes")
        .select("*")
        .order("is_default", { ascending: false })
        .order("is_builtin", { ascending: false })
        .order("created_at", { ascending: true });
      if (error) return json({ success: false, error: error.message }, 500);
      return json({ success: true, palettes: data || [] });
    }

    if (!session_token) return json({ success: false, error: "Non authentifié" }, 401);

    const user = await verifyAdmin(supabase, session_token);
    if (!user) return json({ success: false, error: "Accès refusé" }, 403);

    const COLOR_FIELDS = [
      "background","foreground","primary_color","primary_foreground","secondary","accent",
      "muted","muted_foreground","border","glow_violet","glow_blue","gradient_from","gradient_to",
      "card","card_foreground","popover","popover_foreground","destructive","destructive_foreground"
    ] as const;
    const hslRe = /^\d{1,3}\s+\d{1,3}%\s+\d{1,3}%$/;

    const validateColors = (colors: any): { ok: true; values: Record<string, string> } | { ok: false; error: string } => {
      if (!colors || typeof colors !== "object") return { ok: false, error: "Couleurs invalides" };
      const values: Record<string, string> = {};
      for (const k of COLOR_FIELDS) {
        if (colors[k] === undefined) return { ok: false, error: `Champ manquant: ${k}` };
        const v = String(colors[k]).trim();
        if (!hslRe.test(v)) return { ok: false, error: `Format HSL invalide pour ${k} (ex: "262 83% 58%")` };
        values[k] = v;
      }
      return { ok: true, values };
    };

    const normalizeName = (n: any) => {
      const s = String(n ?? "").trim();
      if (s.length < 1 || s.length > 60) return null;
      return s;
    };

    if (action === "update_theme") {
      // Backward-compat: met à jour la palette par défaut
      const { theme } = body;
      const val = validateColors(theme);
      if (!val.ok) return json({ success: false, error: val.error }, 400);
      const { data: def } = await supabase.from("theme_palettes").select("id").eq("is_default", true).maybeSingle();
      if (def?.id) {
        const { error } = await supabase.from("theme_palettes").update(val.values).eq("id", def.id);
        if (error) return json({ success: false, error: error.message }, 500);
      }
      await supabase.from("theme_settings").upsert({ id: 1, ...val.values }, { onConflict: "id" });
      return json({ success: true });
    }

    if (action === "create_palette") {
      const name = normalizeName(body.name);
      if (!name) return json({ success: false, error: "Nom invalide (1-60 caractères)" }, 400);
      const val = validateColors(body.colors);
      if (!val.ok) return json({ success: false, error: val.error }, 400);
      const { data, error } = await supabase
        .from("theme_palettes")
        .insert({ name, is_builtin: false, is_default: false, ...val.values })
        .select("*")
        .single();
      if (error) {
        if ((error as any).code === "23505") return json({ success: false, error: "Ce nom existe déjà" }, 400);
        return json({ success: false, error: error.message }, 500);
      }
      return json({ success: true, palette: data });
    }

    if (action === "update_palette") {
      const id = String(body.id || "");
      if (!id) return json({ success: false, error: "id requis" }, 400);
      const updates: Record<string, any> = {};
      if (body.name !== undefined) {
        const name = normalizeName(body.name);
        if (!name) return json({ success: false, error: "Nom invalide (1-60 caractères)" }, 400);
        updates.name = name;
      }
      if (body.colors !== undefined) {
        const val = validateColors(body.colors);
        if (!val.ok) return json({ success: false, error: val.error }, 400);
        Object.assign(updates, val.values);
      }
      if (Object.keys(updates).length === 0) return json({ success: false, error: "Rien à mettre à jour" }, 400);
      const { data, error } = await supabase
        .from("theme_palettes")
        .update(updates)
        .eq("id", id)
        .select("*")
        .single();
      if (error) {
        if ((error as any).code === "23505") return json({ success: false, error: "Ce nom existe déjà" }, 400);
        return json({ success: false, error: error.message }, 500);
      }
      // Si on modifie les couleurs de la palette par défaut, on met aussi à jour theme_settings pour le cache
      if (data.is_default && body.colors) {
        const val = validateColors(body.colors);
        if (val.ok) {
          await supabase.from("theme_settings").upsert({ id: 1, ...val.values }, { onConflict: "id" });
        }
      }
      return json({ success: true, palette: data });
    }

    if (action === "duplicate_palette") {
      const id = String(body.id || "");
      if (!id) return json({ success: false, error: "id requis" }, 400);
      const { data: src, error: e1 } = await supabase.from("theme_palettes").select("*").eq("id", id).maybeSingle();
      if (e1 || !src) return json({ success: false, error: "Palette introuvable" }, 404);
      const requestedName = normalizeName(body.name);
      const baseName = requestedName || `${src.name} (copie)`;
      // Trouve un nom disponible
      let name = baseName;
      let n = 2;
      while (true) {
        const { data: exists } = await supabase
          .from("theme_palettes")
          .select("id")
          .ilike("name", name)
          .maybeSingle();
        if (!exists) break;
        name = `${baseName} ${n++}`;
        if (n > 50) return json({ success: false, error: "Impossible de générer un nom unique" }, 400);
      }
      const insert: any = { name, is_default: false, is_builtin: false };
      for (const k of COLOR_FIELDS) insert[k] = (src as any)[k];
      const { data, error } = await supabase.from("theme_palettes").insert(insert).select("*").single();
      if (error) return json({ success: false, error: error.message }, 500);
      return json({ success: true, palette: data });
    }

    if (action === "delete_palette") {
      const id = String(body.id || "");
      if (!id) return json({ success: false, error: "id requis" }, 400);
      const { data: p } = await supabase.from("theme_palettes").select("id, is_default, is_builtin").eq("id", id).maybeSingle();
      if (!p) return json({ success: false, error: "Palette introuvable" }, 404);
      if (p.is_default) return json({ success: false, error: "Impossible de supprimer la palette par défaut" }, 400);
      const { error } = await supabase.from("theme_palettes").delete().eq("id", id);
      if (error) return json({ success: false, error: error.message }, 500);
      return json({ success: true });
    }

    if (action === "set_default_palette") {
      const id = String(body.id || "");
      if (!id) return json({ success: false, error: "id requis" }, 400);
      const { data: target } = await supabase.from("theme_palettes").select("*").eq("id", id).maybeSingle();
      if (!target) return json({ success: false, error: "Palette introuvable" }, 404);
      // Désactive le défaut actuel puis active la cible
      const { error: e1 } = await supabase.from("theme_palettes").update({ is_default: false }).eq("is_default", true);
      if (e1) return json({ success: false, error: e1.message }, 500);
      const { error: e2 } = await supabase.from("theme_palettes").update({ is_default: true }).eq("id", id);
      if (e2) return json({ success: false, error: e2.message }, 500);
      // Miroir dans theme_settings pour compat
      const payload: any = { id: 1 };
      for (const k of COLOR_FIELDS) payload[k] = (target as any)[k];
      await supabase.from("theme_settings").upsert(payload, { onConflict: "id" });
      return json({ success: true });
    }



    if (action === "update_settings") {
      const {
        site_title, site_slogan, banner_url, pwa_icon_url, default_view_mode, home_layout,
        pwa_name, pwa_short_name, pwa_description,
        pwa_theme_color, pwa_background_color,
        pwa_display, pwa_orientation, pwa_categories, pwa_icon_maskable,
      } = body;
      const updates: Record<string, any> = { updated_at: new Date().toISOString() };
      if (site_title !== undefined) updates.site_title = site_title;
      if (site_slogan !== undefined) updates.site_slogan = site_slogan;
      if (banner_url !== undefined) updates.banner_url = banner_url;
      if (pwa_icon_url !== undefined) updates.pwa_icon_url = pwa_icon_url;
      if (default_view_mode !== undefined && (default_view_mode === "list" || default_view_mode === "grid")) updates.default_view_mode = default_view_mode;
      if (home_layout !== undefined) {
        if (home_layout !== "catalog" && home_layout !== "home_page") {
          return json({ success: false, error: "Page d'accueil invalide" }, 400);
        }
        updates.home_layout = home_layout;
      }
      if (body.home_page_blocks !== undefined) {
        const allowed = new Set(["categories","best_sellers","new_products","reviews","promos","blog"]);
        const defaultLimits: Record<string, number> = {
          categories: 8, best_sellers: 12, new_products: 12, reviews: 12, promos: 10, blog: 10,
        };
        if (!Array.isArray(body.home_page_blocks)) {
          return json({ success: false, error: "home_page_blocks invalide" }, 400);
        }
        const seen = new Set<string>();
        const cleanIds = (raw: unknown) =>
          Array.isArray(raw)
            ? raw
                .slice(0, 100)
                .map((v: unknown) => String(v ?? "").replace(/[^a-zA-Z0-9-]/g, "").slice(0, 60))
                .filter(Boolean)
            : [];
        const cleaned: Array<{ id: string; enabled: boolean; limit: number; categoryIds: string[]; productIds: string[] }> = [];
        for (const b of body.home_page_blocks) {
          if (!b || typeof b.id !== "string" || !allowed.has(b.id) || seen.has(b.id)) continue;
          seen.add(b.id);
          let limit = Number((b as any).limit);
          if (!Number.isFinite(limit)) limit = defaultLimits[b.id];
          limit = Math.max(1, Math.min(50, Math.floor(limit)));
          cleaned.push({
            id: b.id,
            enabled: b.enabled !== false,
            limit,
            categoryIds: cleanIds((b as any).categoryIds),
            productIds: cleanIds((b as any).productIds),
          });
        }
        updates.home_page_blocks = cleaned;
      }

      if (body.home_announcements !== undefined) {
        if (!Array.isArray(body.home_announcements)) {
          return json({ success: false, error: "home_announcements invalide" }, 400);
        }
        const cleanedAnn: Array<{ id: string; text: string; enabled: boolean }> = [];
        for (const a of body.home_announcements.slice(0, 30)) {
          if (!a || typeof a.text !== "string") continue;
          const text = a.text.trim().slice(0, 500);
          if (!text) continue;
          const id = typeof a.id === "string" && a.id ? a.id.slice(0, 40) : crypto.randomUUID();
          cleanedAnn.push({ id, text, enabled: a.enabled !== false });
        }
        updates.home_announcements = cleanedAnn;
      }

      const hexOrNull = (v: unknown): string | null | undefined => {
        if (v === null) return null;
        if (v === undefined) return undefined;
        const s = String(v).trim();
        if (!s) return null;
        return /^#[0-9a-fA-F]{6}$/.test(s) ? s : undefined;
      };
      if (body.announcement_bg_color !== undefined) {
        const v = hexOrNull(body.announcement_bg_color);
        if (v === undefined) return json({ success: false, error: "Couleur de fond invalide (hex #rrggbb)" }, 400);
        updates.announcement_bg_color = v;
      }
      if (body.announcement_text_color !== undefined) {
        const v = hexOrNull(body.announcement_text_color);
        if (v === undefined) return json({ success: false, error: "Couleur de texte invalide (hex #rrggbb)" }, 400);
        updates.announcement_text_color = v;
      }

      // PWA fields
      const hexRe = /^#[0-9a-fA-F]{6}$/;
      if (pwa_name !== undefined) updates.pwa_name = pwa_name ? String(pwa_name).substring(0, 60) : null;
      if (pwa_short_name !== undefined) updates.pwa_short_name = pwa_short_name ? String(pwa_short_name).substring(0, 12) : null;
      if (pwa_description !== undefined) updates.pwa_description = pwa_description ? String(pwa_description).substring(0, 300) : null;
      if (pwa_theme_color !== undefined) {
        if (!hexRe.test(pwa_theme_color)) return json({ success: false, error: "Couleur thème invalide (hex #rrggbb)" }, 400);
        updates.pwa_theme_color = pwa_theme_color;
      }
      if (pwa_background_color !== undefined) {
        if (!hexRe.test(pwa_background_color)) return json({ success: false, error: "Couleur fond invalide (hex #rrggbb)" }, 400);
        updates.pwa_background_color = pwa_background_color;
      }
      if (pwa_display !== undefined) {
        if (!["standalone", "fullscreen", "minimal-ui", "browser"].includes(pwa_display)) return json({ success: false, error: "Mode d'affichage invalide" }, 400);
        updates.pwa_display = pwa_display;
      }
      if (pwa_orientation !== undefined) {
        if (!["any", "portrait", "landscape", "natural"].includes(pwa_orientation)) return json({ success: false, error: "Orientation invalide" }, 400);
        updates.pwa_orientation = pwa_orientation;
      }
      if (pwa_categories !== undefined) {
        if (!Array.isArray(pwa_categories)) return json({ success: false, error: "Catégories invalides" }, 400);
        updates.pwa_categories = pwa_categories.slice(0, 10).map((c: any) => String(c).substring(0, 30));
      }
      if (pwa_icon_maskable !== undefined) updates.pwa_icon_maskable = Boolean(pwa_icon_maskable);
      if (body.pwa_install_prompt_enabled !== undefined) updates.pwa_install_prompt_enabled = Boolean(body.pwa_install_prompt_enabled);

      const { data: saved, error } = await supabase
        .from("site_settings")
        .update(updates)
        .eq("id", 1)
        .select("*")
        .maybeSingle();
      if (error) return json({ success: false, error: error.message }, 500);
      if (!saved) return json({ success: false, error: "Paramètres introuvables" }, 404);
      if (home_layout !== undefined && saved.home_layout !== home_layout) {
        return json({ success: false, error: "La page d'accueil n'a pas été enregistrée" }, 500);
      }
      return json({ success: true, updated_at: updates.updated_at, settings: saved });
    }

    if (action === "remove_pwa_icon") {
      const { data: files } = await supabase.storage.from("site-banners").list();
      if (files) {
        const toRemove = files.filter((f: any) => f.name.startsWith("pwa_icon_")).map((f: any) => f.name);
        if (toRemove.length > 0) await supabase.storage.from("site-banners").remove(toRemove);
      }
      await supabase.from("site_settings").update({ pwa_icon_url: null, updated_at: new Date().toISOString() }).eq("id", 1);
      return json({ success: true });
    }

    if (action === "remove_banner") {
      // Ne supprimer QUE les fichiers banner_*, jamais les pwa_icon_* ni les social_icon_*
      const { data: files } = await supabase.storage.from("site-banners").list();
      if (files && files.length > 0) {
        const toRemove = files.filter((f: any) => f.name.startsWith("banner_")).map((f: any) => f.name);
        if (toRemove.length > 0) await supabase.storage.from("site-banners").remove(toRemove);
      }
      const updatedAt = new Date().toISOString();
      await supabase.from("site_settings").update({ banner_url: null, updated_at: updatedAt }).eq("id", 1);
      return json({ success: true, updated_at: updatedAt });
    }

    if (action === "remove_banner_video") {
      const { video_url } = body;
      if (!video_url || typeof video_url !== "string") return json({ success: false, error: "URL requise" }, 400);

      const { data: current } = await supabase.from("site_settings").select("banner_videos").eq("id", 1).maybeSingle();
      const currentVideos: string[] = (current as any)?.banner_videos || [];
      const next = currentVideos.filter((u) => u !== video_url);
      const updatedAt = new Date().toISOString();
      await supabase.from("site_settings").update({ banner_videos: next, updated_at: updatedAt }).eq("id", 1);

      try {
        const marker = "/site-banner-videos/";
        const idx = video_url.indexOf(marker);
        if (idx >= 0) {
          const path = video_url.substring(idx + marker.length);
          await supabase.storage.from("site-banner-videos").remove([path]);
        }
      } catch {}

      return json({ success: true, banner_videos: next, updated_at: updatedAt });
    }

    if (action === "save_social_links") {
      const { links } = body;
      if (!Array.isArray(links)) return json({ success: false, error: "Format invalide" }, 400);

      // Delete all existing links and re-insert
      await supabase.from("social_links").delete().neq("id", "00000000-0000-0000-0000-000000000000");

      if (links.length > 0) {
        const toInsert = links.map((l: any, i: number) => ({
          title: (l.title || "").substring(0, 100),
          url: (l.url || "").substring(0, 500),
          description: (l.description || "").substring(0, 200),
          icon_url: l.icon_url || "",
          sort_order: i,
          is_active: true,
        }));
        const { error } = await supabase.from("social_links").insert(toInsert);
        if (error) return json({ success: false, error: error.message }, 500);
      }

      return json({ success: true });
    }

    if (action === "set_banner_url") {
      // Choisi via la bibliothèque admin : on enregistre simplement l'URL publique.
      const { url } = body;
      if (!url || typeof url !== "string") return json({ success: false, error: "URL requise" }, 400);
      const updatedAt = new Date().toISOString();
      await supabase.from("site_settings").update({ banner_url: url, updated_at: updatedAt }).eq("id", 1);
      return json({ success: true, banner_url: url, updated_at: updatedAt });
    }

    if (action === "add_banner_video_url") {
      const { url } = body;
      if (!url || typeof url !== "string") return json({ success: false, error: "URL requise" }, 400);
      const { data: current } = await supabase.from("site_settings").select("banner_videos").eq("id", 1).maybeSingle();
      const currentVideos: string[] = (current as any)?.banner_videos || [];
      if (currentVideos.includes(url)) {
        return json({ success: true, banner_videos: currentVideos, updated_at: new Date().toISOString() });
      }
      const next = [...currentVideos, url];
      const updatedAt = new Date().toISOString();
      await supabase.from("site_settings").update({ banner_videos: next, updated_at: updatedAt }).eq("id", 1);
      return json({ success: true, banner_videos: next, updated_at: updatedAt });
    }

    return json({ success: false, error: "Action inconnue" }, 400);
  } catch (e: any) {
    if (e instanceof ConfigError) {
      return json({ success: false, error: e.message, code: "MISSING_AES_KEY" }, 500);
    }
    return json({ success: false, error: e?.message ?? "Erreur serveur" }, 500);
  }
});
