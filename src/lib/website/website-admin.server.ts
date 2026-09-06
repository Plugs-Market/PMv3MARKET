/**
 * Bloc "Website" migré depuis l'edge function `admin-website` vers TanStack Start.
 * Portage fidèle des actions JSON + uploads (bannière, vidéo, icône PWA, icône sociale).
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { requireAdmin } from "@/lib/server/session.server";
import { invalidateCache } from "@/lib/server-cache.server";

const db = () => supabaseAdmin as any;

type Ok = Record<string, any> & { success: true };
const ok = (extra: Record<string, any> = {}): Ok => ({ success: true, ...extra });
const fail = (message: string) => {
  throw new Error(message);
};

const COLOR_FIELDS = [
  "background", "foreground", "primary_color", "primary_foreground", "secondary", "accent",
  "muted", "muted_foreground", "border", "glow_violet", "glow_blue", "gradient_from", "gradient_to",
  "card", "card_foreground", "popover", "popover_foreground", "destructive", "destructive_foreground",
] as const;

const hslRe = /^\d{1,3}\s+\d{1,3}%\s+\d{1,3}%$/;
const hexRe = /^#[0-9a-fA-F]{6}$/;

function validateColors(colors: any): Record<string, string> {
  if (!colors || typeof colors !== "object") fail("Couleurs invalides");
  const values: Record<string, string> = {};
  for (const k of COLOR_FIELDS) {
    if (colors[k] === undefined) fail(`Champ manquant: ${k}`);
    const v = String(colors[k]).trim();
    if (!hslRe.test(v)) fail(`Format HSL invalide pour ${k} (ex: "262 83% 58%")`);
    values[k] = v;
  }
  return values;
}

function normalizeName(n: unknown): string | null {
  const s = String(n ?? "").trim();
  if (s.length < 1 || s.length > 60) return null;
  return s;
}

/* ---------------------------------- Lectures publiques ---------------------------------- */

export async function getSiteSettings() {
  const { data, error } = await db().from("site_settings").select("*").eq("id", 1).maybeSingle();
  if (error) fail(error.message);
  return ok({ settings: data });
}

export async function getSocialLinks() {
  const { data, error } = await db().from("social_links").select("*").eq("is_active", true).order("sort_order");
  if (error) fail(error.message);
  return ok({ links: data || [] });
}

export async function getIconPresets() {
  const { data, error } = await db().from("social_icon_presets").select("*").order("created_at");
  if (error) fail(error.message);
  return ok({ presets: data || [] });
}

export async function getTheme() {
  const { data: def } = await db().from("theme_palettes").select("*").eq("is_default", true).maybeSingle();
  if (def) return ok({ theme: def });
  const { data } = await db().from("theme_settings").select("*").eq("id", 1).maybeSingle();
  return ok({ theme: data });
}

export async function listPalettes() {
  const { data, error } = await db()
    .from("theme_palettes")
    .select("*")
    .order("is_default", { ascending: false })
    .order("is_builtin", { ascending: false })
    .order("created_at", { ascending: true });
  if (error) fail(error.message);
  return ok({ palettes: data || [] });
}

/* ---------------------------------- Thèmes (admin) ---------------------------------- */

export async function updateTheme(body: any) {
  const values = validateColors(body.theme);
  const { data: def } = await db().from("theme_palettes").select("id").eq("is_default", true).maybeSingle();
  if (def?.id) {
    const { error } = await db().from("theme_palettes").update(values).eq("id", def.id);
    if (error) fail(error.message);
  }
  await db().from("theme_settings").upsert({ id: 1, ...values }, { onConflict: "id" });
  return ok();
}

export async function createPalette(body: any) {
  const name = normalizeName(body.name);
  if (!name) fail("Nom invalide (1-60 caractères)");
  const values = validateColors(body.colors);
  const { data, error } = await db()
    .from("theme_palettes")
    .insert({ name, is_builtin: false, is_default: false, ...values })
    .select("*")
    .single();
  if (error) fail(error.code === "23505" ? "Ce nom existe déjà" : error.message);
  return ok({ palette: data });
}

export async function updatePalette(body: any) {
  const id = String(body.id || "");
  if (!id) fail("id requis");
  const updates: Record<string, unknown> = {};
  if (body.name !== undefined) {
    const name = normalizeName(body.name);
    if (!name) fail("Nom invalide (1-60 caractères)");
    updates.name = name;
  }
  if (body.colors !== undefined) Object.assign(updates, validateColors(body.colors));
  if (Object.keys(updates).length === 0) fail("Rien à mettre à jour");

  const { data, error } = await db().from("theme_palettes").update(updates).eq("id", id).select("*").single();
  if (error) fail(error.code === "23505" ? "Ce nom existe déjà" : error.message);
  if (data.is_default && body.colors) {
    await db().from("theme_settings").upsert({ id: 1, ...validateColors(body.colors) }, { onConflict: "id" });
  }
  return ok({ palette: data });
}

export async function duplicatePalette(body: any) {
  const id = String(body.id || "");
  if (!id) fail("id requis");
  const { data: src } = await db().from("theme_palettes").select("*").eq("id", id).maybeSingle();
  if (!src) fail("Palette introuvable");
  const baseName = normalizeName(body.name) || `${src.name} (copie)`;
  let name = baseName;
  let n = 2;
  for (;;) {
    const { data: exists } = await db().from("theme_palettes").select("id").ilike("name", name).maybeSingle();
    if (!exists) break;
    name = `${baseName} ${n++}`;
    if (n > 50) fail("Impossible de générer un nom unique");
  }
  const insert: Record<string, unknown> = { name, is_default: false, is_builtin: false };
  for (const k of COLOR_FIELDS) insert[k] = src[k];
  const { data, error } = await db().from("theme_palettes").insert(insert).select("*").single();
  if (error) fail(error.message);
  return ok({ palette: data });
}

export async function deletePalette(body: any) {
  const id = String(body.id || "");
  if (!id) fail("id requis");
  const { data: p } = await db().from("theme_palettes").select("id, is_default, is_builtin").eq("id", id).maybeSingle();
  if (!p) fail("Palette introuvable");
  if (p.is_default) fail("Impossible de supprimer la palette par défaut");
  const { error } = await db().from("theme_palettes").delete().eq("id", id);
  if (error) fail(error.message);
  return ok();
}

export async function setDefaultPalette(body: any) {
  const id = String(body.id || "");
  if (!id) fail("id requis");
  const { data: target } = await db().from("theme_palettes").select("*").eq("id", id).maybeSingle();
  if (!target) fail("Palette introuvable");
  const { error: e1 } = await db().from("theme_palettes").update({ is_default: false }).eq("is_default", true);
  if (e1) fail(e1.message);
  const { error: e2 } = await db().from("theme_palettes").update({ is_default: true }).eq("id", id);
  if (e2) fail(e2.message);
  const payload: Record<string, unknown> = { id: 1 };
  for (const k of COLOR_FIELDS) payload[k] = target[k];
  await db().from("theme_settings").upsert(payload, { onConflict: "id" });
  return ok();
}

/* ---------------------------------- Réglages du site ---------------------------------- */

export async function updateSettings(body: any) {
  const updates: Record<string, any> = { updated_at: new Date().toISOString() };
  const {
    site_title, site_slogan, banner_url, pwa_icon_url, default_view_mode, home_layout,
    pwa_name, pwa_short_name, pwa_description, pwa_theme_color, pwa_background_color,
    pwa_display, pwa_orientation, pwa_categories, pwa_icon_maskable,
  } = body;

  if (site_title !== undefined) updates.site_title = site_title;
  if (site_slogan !== undefined) updates.site_slogan = site_slogan;
  if (banner_url !== undefined) updates.banner_url = banner_url;
  if (pwa_icon_url !== undefined) updates.pwa_icon_url = pwa_icon_url;
  if (default_view_mode === "list" || default_view_mode === "grid") updates.default_view_mode = default_view_mode;

  if (home_layout !== undefined) {
    if (home_layout !== "catalog" && home_layout !== "home_page") fail("Page d'accueil invalide");
    updates.home_layout = home_layout;
  }

  if (body.home_page_blocks !== undefined) {
    const allowed = new Set(["categories", "best_sellers", "new_products", "reviews", "promos", "blog"]);
    const defaultLimits: Record<string, number> = {
      categories: 8, best_sellers: 12, new_products: 12, reviews: 12, promos: 10, blog: 10,
    };
    if (!Array.isArray(body.home_page_blocks)) fail("home_page_blocks invalide");
    const seen = new Set<string>();
    const cleanIds = (raw: unknown) =>
      Array.isArray(raw)
        ? raw.slice(0, 100).map((v) => String(v ?? "").replace(/[^a-zA-Z0-9-]/g, "").slice(0, 60)).filter(Boolean)
        : [];
    const cleaned: Array<Record<string, unknown>> = [];
    for (const b of body.home_page_blocks) {
      if (!b || typeof b.id !== "string" || !allowed.has(b.id) || seen.has(b.id)) continue;
      seen.add(b.id);
      let limit = Number(b.limit);
      if (!Number.isFinite(limit)) limit = defaultLimits[b.id]!;
      limit = Math.max(1, Math.min(50, Math.floor(limit)));
      cleaned.push({
        id: b.id,
        enabled: b.enabled !== false,
        limit,
        categoryIds: cleanIds(b.categoryIds),
        productIds: cleanIds(b.productIds),
      });
    }
    updates.home_page_blocks = cleaned;
  }

  if (body.home_announcements !== undefined) {
    if (!Array.isArray(body.home_announcements)) fail("home_announcements invalide");
    const cleanedAnn: Array<Record<string, unknown>> = [];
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
    return hexRe.test(s) ? s : undefined;
  };
  if (body.announcement_bg_color !== undefined) {
    const v = hexOrNull(body.announcement_bg_color);
    if (v === undefined) fail("Couleur de fond invalide (hex #rrggbb)");
    updates.announcement_bg_color = v;
  }
  if (body.announcement_text_color !== undefined) {
    const v = hexOrNull(body.announcement_text_color);
    if (v === undefined) fail("Couleur de texte invalide (hex #rrggbb)");
    updates.announcement_text_color = v;
  }

  if (pwa_name !== undefined) updates.pwa_name = pwa_name ? String(pwa_name).substring(0, 60) : null;
  if (pwa_short_name !== undefined) updates.pwa_short_name = pwa_short_name ? String(pwa_short_name).substring(0, 12) : null;
  if (pwa_description !== undefined) updates.pwa_description = pwa_description ? String(pwa_description).substring(0, 300) : null;
  if (pwa_theme_color !== undefined) {
    if (!hexRe.test(pwa_theme_color)) fail("Couleur thème invalide (hex #rrggbb)");
    updates.pwa_theme_color = pwa_theme_color;
  }
  if (pwa_background_color !== undefined) {
    if (!hexRe.test(pwa_background_color)) fail("Couleur fond invalide (hex #rrggbb)");
    updates.pwa_background_color = pwa_background_color;
  }
  if (pwa_display !== undefined) {
    if (!["standalone", "fullscreen", "minimal-ui", "browser"].includes(pwa_display)) fail("Mode d'affichage invalide");
    updates.pwa_display = pwa_display;
  }
  if (pwa_orientation !== undefined) {
    if (!["any", "portrait", "landscape", "natural"].includes(pwa_orientation)) fail("Orientation invalide");
    updates.pwa_orientation = pwa_orientation;
  }
  if (pwa_categories !== undefined) {
    if (!Array.isArray(pwa_categories)) fail("Catégories invalides");
    updates.pwa_categories = pwa_categories.slice(0, 10).map((c: unknown) => String(c).substring(0, 30));
  }
  if (pwa_icon_maskable !== undefined) updates.pwa_icon_maskable = Boolean(pwa_icon_maskable);
  if (body.pwa_install_prompt_enabled !== undefined) updates.pwa_install_prompt_enabled = Boolean(body.pwa_install_prompt_enabled);

  /* ------- Mini-jeu Rocket (jeu maison, mises sur le solde boutique) ------- */
  if (body.rocket_enabled !== undefined) updates.rocket_enabled = Boolean(body.rocket_enabled);
  const clampNum = (v: unknown, min: number, max: number, label: string) => {
    const n = Number(String(v ?? "").replace(",", "."));
    if (!Number.isFinite(n) || n < min || n > max) fail(`${label} invalide`);
    return n;
  };
  if (body.rocket_house_edge_percent !== undefined)
    updates.rocket_house_edge_percent = clampNum(body.rocket_house_edge_percent, 0, 50, "Marge maison");
  // Mises et gains en POINTS entiers.
  if (body.rocket_min_bet_points !== undefined)
    updates.rocket_min_bet_points = Math.round(clampNum(body.rocket_min_bet_points, 1, 1000000, "Mise minimum"));
  if (body.rocket_max_bet_points !== undefined)
    updates.rocket_max_bet_points = Math.round(clampNum(body.rocket_max_bet_points, 1, 1000000, "Mise maximum"));
  if (body.rocket_default_bet_points !== undefined)
    updates.rocket_default_bet_points = Math.round(clampNum(body.rocket_default_bet_points, 1, 1000000, "Mise par défaut"));
  if (body.rocket_max_payout_points !== undefined)
    updates.rocket_max_payout_points = Math.round(clampNum(body.rocket_max_payout_points, 1, 10000000, "Gain maximum"));
  if (body.rocket_betting_seconds !== undefined)
    updates.rocket_betting_seconds = Math.round(clampNum(body.rocket_betting_seconds, 3, 60, "Durée des mises"));
  if (
    updates.rocket_min_bet_points !== undefined &&
    updates.rocket_max_bet_points !== undefined &&
    Number(updates.rocket_max_bet_points) < Number(updates.rocket_min_bet_points)
  ) {
    fail("La mise maximum doit être supérieure à la mise minimum");
  }
  if (
    updates.rocket_default_bet_points !== undefined &&
    updates.rocket_min_bet_points !== undefined &&
    updates.rocket_max_bet_points !== undefined &&
    (Number(updates.rocket_default_bet_points) < Number(updates.rocket_min_bet_points) ||
      Number(updates.rocket_default_bet_points) > Number(updates.rocket_max_bet_points))
  ) {
    fail("La mise par défaut doit être comprise entre la mise minimum et maximum");
  }
  if (body.rocket_game_label !== undefined) {
    const s = String(body.rocket_game_label ?? "").trim();
    updates.rocket_game_label = s ? s.substring(0, 40) : "Rocket";
  }
  if (body.rocket_game_description !== undefined) {
    const s = String(body.rocket_game_description ?? "").trim();
    updates.rocket_game_description = s ? s.substring(0, 200) : null;
  }
  if (body.rocket_bots_enabled !== undefined) updates.rocket_bots_enabled = Boolean(body.rocket_bots_enabled);
  if (body.rocket_bots_min !== undefined)
    updates.rocket_bots_min = Math.max(0, Math.round(clampNum(body.rocket_bots_min, 0, 100, "Bots minimum")));
  if (body.rocket_bots_max !== undefined)
    updates.rocket_bots_max = Math.max(Number(updates.rocket_bots_min ?? 0), Math.round(clampNum(body.rocket_bots_max, 0, 100, "Bots maximum")));
  if (body.rocket_bots_min_bet_points !== undefined)
    updates.rocket_bots_min_bet_points = Math.round(clampNum(body.rocket_bots_min_bet_points, 1, 1000000, "Mise minimum bot"));
  if (body.rocket_bots_max_bet_points !== undefined)
    updates.rocket_bots_max_bet_points = Math.round(clampNum(body.rocket_bots_max_bet_points, 1, 1000000, "Mise maximum bot"));
  if (
    updates.rocket_bots_min_bet_points !== undefined &&
    updates.rocket_bots_max_bet_points !== undefined &&
    Number(updates.rocket_bots_max_bet_points) < Number(updates.rocket_bots_min_bet_points)
  ) {
    fail("La mise maximum bot doit être supérieure à la mise minimum bot");
  }

  const { data: saved, error } = await db().from("site_settings").update(updates).eq("id", 1).select("*").maybeSingle();
  if (error) fail(error.message);
  if (!saved) fail("Paramètres introuvables");
  if (home_layout !== undefined && saved.home_layout !== home_layout) fail("La page d'accueil n'a pas été enregistrée");
  return ok({ updated_at: updates.updated_at, settings: saved });
}

export async function removePwaIcon() {
  const { data: files } = await db().storage.from("site-banners").list();
  if (files) {
    const toRemove = files.filter((f: any) => f.name.startsWith("pwa_icon_")).map((f: any) => f.name);
    if (toRemove.length > 0) await db().storage.from("site-banners").remove(toRemove);
  }
  await db().from("site_settings").update({ pwa_icon_url: null, updated_at: new Date().toISOString() }).eq("id", 1);
  return ok();
}

export async function removeBanner() {
  const { data: files } = await db().storage.from("site-banners").list();
  if (files && files.length > 0) {
    const toRemove = files.filter((f: any) => f.name.startsWith("banner_")).map((f: any) => f.name);
    if (toRemove.length > 0) await db().storage.from("site-banners").remove(toRemove);
  }
  const updatedAt = new Date().toISOString();
  await db().from("site_settings").update({ banner_url: null, updated_at: updatedAt }).eq("id", 1);
  return ok({ updated_at: updatedAt });
}

export async function removeBannerVideo(videoUrl: unknown) {
  if (!videoUrl || typeof videoUrl !== "string") fail("URL requise");
  const url = videoUrl as string;
  const { data: current } = await db().from("site_settings").select("banner_videos").eq("id", 1).maybeSingle();
  const currentVideos: string[] = current?.banner_videos || [];
  const next = currentVideos.filter((u) => u !== url);
  const updatedAt = new Date().toISOString();
  await db().from("site_settings").update({ banner_videos: next, updated_at: updatedAt }).eq("id", 1);
  try {
    const marker = "/site-banner-videos/";
    const idx = url.indexOf(marker);
    if (idx >= 0) await db().storage.from("site-banner-videos").remove([url.substring(idx + marker.length)]);
  } catch {
    // suppression du fichier best-effort
  }
  return ok({ banner_videos: next, updated_at: updatedAt });
}

export async function saveSocialLinks(links: unknown) {
  if (!Array.isArray(links)) fail("Format invalide");
  const list = links as any[];
  await db().from("social_links").delete().neq("id", "00000000-0000-0000-0000-000000000000");
  if (list.length > 0) {
    const toInsert = list.map((l, i) => ({
      title: (l.title || "").substring(0, 100),
      url: (l.url || "").substring(0, 500),
      description: (l.description || "").substring(0, 200),
      icon_url: l.icon_url || "",
      sort_order: i,
      is_active: true,
    }));
    const { error } = await db().from("social_links").insert(toInsert);
    if (error) fail(error.message);
  }
  return ok();
}

export async function setBannerUrl(url: unknown) {
  if (!url || typeof url !== "string") fail("URL requise");
  const updatedAt = new Date().toISOString();
  await db().from("site_settings").update({ banner_url: url, updated_at: updatedAt }).eq("id", 1);
  return ok({ banner_url: url, updated_at: updatedAt });
}

export async function addBannerVideoUrl(url: unknown) {
  if (!url || typeof url !== "string") fail("URL requise");
  const { data: current } = await db().from("site_settings").select("banner_videos").eq("id", 1).maybeSingle();
  const currentVideos: string[] = current?.banner_videos || [];
  if (currentVideos.includes(url as string)) {
    return ok({ banner_videos: currentVideos, updated_at: new Date().toISOString() });
  }
  const next = [...currentVideos, url as string];
  const updatedAt = new Date().toISOString();
  await db().from("site_settings").update({ banner_videos: next, updated_at: updatedAt }).eq("id", 1);
  return ok({ banner_videos: next, updated_at: updatedAt });
}

/* ---------------------------------- Uploads ---------------------------------- */

export type UploadInput = {
  action: string;
  name: string;
  type: string;
  size: number;
  bytes: ArrayBuffer;
  label?: string;
};

export async function handleWebsiteUpload(token: unknown, input: UploadInput) {
  await requireAdmin(token);
  const { action, name, type, size, bytes } = input;
  const isVideoAction = action === "upload_banner_video";
  const allowed = isVideoAction ? ["video/mp4", "video/webm"] : ["image/jpeg", "image/png", "image/webp"];
  if (!allowed.includes(type)) {
    fail(isVideoAction
      ? "Format vidéo non supporté. Utilisez MP4 ou WebM compressé (les .MOV sont refusés car trop lourds)."
      : "Format non supporté (JPG, PNG, WebP)");
  }
  const ext = name.split(".").pop()?.toLowerCase() || (isVideoAction ? "mp4" : "jpg");

  if (action === "upload_banner") {
    if (size > 5 * 1024 * 1024) fail("Fichier trop volumineux (max 5 Mo)");
    const fileName = `banner_${Date.now()}.${ext}`;
    const { error } = await db().storage.from("site-banners").upload(fileName, bytes, { contentType: type, upsert: true, cacheControl: "31536000, immutable" });
    if (error) fail(error.message);
    const publicUrl = db().storage.from("site-banners").getPublicUrl(fileName).data.publicUrl;
    const updatedAt = new Date().toISOString();
    await db().from("site_settings").update({ banner_url: publicUrl, updated_at: updatedAt }).eq("id", 1);
    const { data: oldFiles } = await db().storage.from("site-banners").list();
    const toRemove = (oldFiles || []).filter((f: any) => f.name.startsWith("banner_") && f.name !== fileName).map((f: any) => f.name);
    if (toRemove.length > 0) await db().storage.from("site-banners").remove(toRemove);
    return ok({ banner_url: publicUrl, updated_at: updatedAt });
  }

  if (action === "upload_pwa_icon") {
    if (size > 2 * 1024 * 1024) fail("Fichier trop volumineux (max 2 Mo)");
    const fileName = `pwa_icon_${Date.now()}.${ext}`;
    const { error } = await db().storage.from("site-banners").upload(fileName, bytes, { contentType: type, upsert: true, cacheControl: "31536000, immutable" });
    if (error) fail(error.message);
    const publicUrl = db().storage.from("site-banners").getPublicUrl(fileName).data.publicUrl;
    await db().from("site_settings").update({ pwa_icon_url: publicUrl, updated_at: new Date().toISOString() }).eq("id", 1);
    const { data: oldPwa } = await db().storage.from("site-banners").list();
    const toRemove = (oldPwa || []).filter((f: any) => f.name.startsWith("pwa_icon_") && f.name !== fileName).map((f: any) => f.name);
    if (toRemove.length > 0) await db().storage.from("site-banners").remove(toRemove);
    return ok({ pwa_icon_url: publicUrl });
  }

  if (action === "upload_banner_video") {
    if (size > 20 * 1024 * 1024) fail("Vidéo trop volumineuse après compression (max 20 Mo). Raccourcissez-la.");
    const fileName = `banner_video_${Date.now()}.${ext}`;
    const videoContentType = ext === "webm" ? "video/webm" : "video/mp4";
    const { error } = await db().storage.from("site-banner-videos").upload(fileName, bytes, { contentType: videoContentType, upsert: true, cacheControl: "31536000, immutable" });
    if (error) fail(error.message);
    const publicUrl = db().storage.from("site-banner-videos").getPublicUrl(fileName).data.publicUrl;
    const { data: current } = await db().from("site_settings").select("banner_videos").eq("id", 1).maybeSingle();
    const next = [...(current?.banner_videos || []), publicUrl];
    const updatedAt = new Date().toISOString();
    await db().from("site_settings").update({ banner_videos: next, updated_at: updatedAt }).eq("id", 1);
    return ok({ video_url: publicUrl, banner_videos: next, updated_at: updatedAt });
  }

  if (action === "upload_social_icon") {
    if (size > 2 * 1024 * 1024) fail("Fichier trop volumineux (max 2 Mo)");
    const fileName = `social_icon_${Date.now()}.${ext}`;
    const { error } = await db().storage.from("site-banners").upload(fileName, bytes, { contentType: type, upsert: true, cacheControl: "31536000, immutable" });
    if (error) fail(error.message);
    const iconUrl = db().storage.from("site-banners").getPublicUrl(fileName).data.publicUrl;
    const { data: existing } = await db().from("social_icon_presets").select("id").eq("icon_url", iconUrl).maybeSingle();
    if (!existing) {
      await db().from("social_icon_presets").insert({ label: (input.label || "").substring(0, 100), icon_url: iconUrl });
    }
    return ok({ icon_url: iconUrl });
  }

  return fail("Action inconnue") as never;
}

/* ---------------------------------- Dispatcher ---------------------------------- */

export async function handleAdminWebsite(body: Record<string, any>) {
  const action = String(body?.action || "");

  switch (action) {
    case "get_settings": return getSiteSettings();
    case "get_social_links": return getSocialLinks();
    case "get_icon_presets": return getIconPresets();
    case "get_theme": return getTheme();
    case "list_palettes": return listPalettes();
  }

  if (action === "get_seo_settings" || action === "update_seo_settings" || action === "preview_seo") {
    const admin = await requireAdmin(body?.session_token);
    const seo = await import("@/lib/seo/seo.server");
    if (action === "get_seo_settings") return seo.getSeoSettingsAdmin();
    if (action === "preview_seo") return seo.previewSeoOutput(String(body?.origin || ""));
    invalidateCache("site");
    return seo.updateSeoSettings({ ...body, admin_label: (admin as any)?.username || (admin as any)?.id || "admin" });
  }


  await requireAdmin(body?.session_token);

  // Toute écriture admin invalide le cache serveur des réglages publics.
  invalidateCache("site");

  switch (action) {
    case "update_theme": return updateTheme(body);
    case "create_palette": return createPalette(body);
    case "update_palette": return updatePalette(body);
    case "duplicate_palette": return duplicatePalette(body);
    case "delete_palette": return deletePalette(body);
    case "set_default_palette": return setDefaultPalette(body);
    case "update_settings": return updateSettings(body);
    case "remove_pwa_icon": return removePwaIcon();
    case "remove_banner": return removeBanner();
    case "remove_banner_video": return removeBannerVideo(body.video_url);
    case "save_social_links": return saveSocialLinks(body.links);
    case "set_banner_url": return setBannerUrl(body.url);
    case "add_banner_video_url": return addBannerVideoUrl(body.url);
    default: return fail("Action inconnue") as never;
  }
}
