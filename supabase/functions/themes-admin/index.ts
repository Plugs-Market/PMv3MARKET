/**
 * themes-admin — gestion admin des thèmes (install, set_default, toggle, delete).
 *
 * Sécurité :
 *  - Auth admin requise (Bearer session token + grade Admin)
 *  - Pas de JWT Supabase (custom auth) — service_role pour écrire
 *  - Install : URL HTTPS, manifest JSON < 200KB, schéma strict, CSS sanitizé
 *  - Aucun JavaScript distant exécuté
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const ALLOWED_PARENTS = ["neon", "minimal"];
const MAX_BYTES = 200 * 1024;
const FETCH_TIMEOUT_MS = 10_000;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...corsHeaders },
  });

// --- SSRF guard ---------------------------------------------------------
// Bloque loopback, link-local, métadonnées cloud, RFC1918, IPv6 privées.
const isBlockedHost = (host: string): boolean => {
  const h = host.toLowerCase().replace(/^\[|\]$/g, "");
  if (!h) return true;
  if (h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local")
      || h.endsWith(".internal") || h.endsWith(".lan")) return true;
  // IPv4
  const m = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (m) {
    const [a, b] = [parseInt(m[1], 10), parseInt(m[2], 10)];
    if (a === 10) return true;
    if (a === 127) return true;
    if (a === 0) return true;
    if (a === 169 && b === 254) return true;       // link-local + cloud metadata
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a >= 224) return true;                      // multicast / reserved
    return false;
  }
  // IPv6
  if (h.includes(":")) {
    if (h === "::1" || h === "::") return true;
    if (/^fe[89ab][0-9a-f]:/.test(h)) return true; // link-local
    if (/^f[cd][0-9a-f]{2}:/.test(h)) return true; // unique-local
    return false;
  }
  return false;
};

const assertSafeUrl = (raw: string): URL => {
  let u: URL;
  try { u = new URL(raw); } catch { throw new Error("URL invalide"); }
  if (u.protocol !== "https:") throw new Error("HTTPS requis");
  if (u.username || u.password) throw new Error("Identifiants dans l'URL interdits");
  if (isBlockedHost(u.hostname)) throw new Error("Hôte interdit (privé / loopback / métadonnées)");
  return u;
};

const fetchWithCap = async (rawUrl: string, accept: string) => {
  // Pas de redirect: on revalide manuellement à chaque hop pour fermer le SSRF via redirection
  let url = assertSafeUrl(rawUrl).toString();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    for (let hop = 0; hop < 4; hop++) {
      const res = await fetch(url, {
        signal: controller.signal,
        headers: { Accept: accept, "User-Agent": "PMv2-Themes/1.0" },
        redirect: "manual",
      });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get("location");
        await res.body?.cancel().catch(() => {});
        if (!loc) throw new Error("Redirection sans Location");
        url = assertSafeUrl(new URL(loc, url).toString()).toString();
        continue;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const len = parseInt(res.headers.get("content-length") ?? "0", 10);
      if (len > MAX_BYTES) throw new Error("Fichier trop volumineux (>200KB)");
      const text = await res.text();
      if (text.length > MAX_BYTES) throw new Error("Contenu trop volumineux (>200KB)");
      return text;
    }
    throw new Error("Trop de redirections");
  } finally {
    clearTimeout(timeout);
  }
};

const sanitizeCss = (css: string): string => {
  let out = css.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  // Strip /* ... */ comments to prevent obfuscated bypasses
  out = out.replace(/\/\*[\s\S]*?\*\//g, "");
  if (/<\s*\/?\s*style/i.test(out)) throw new Error("CSS rejeté: balise <style>");
  if (/<\s*\/?\s*script/i.test(out)) throw new Error("CSS rejeté: balise <script>");
  if (/@import\b/i.test(out)) throw new Error("CSS rejeté: @import interdit");
  if (/@charset\b/i.test(out)) throw new Error("CSS rejeté: @charset interdit");
  if (/expression\s*\(/i.test(out)) throw new Error("CSS rejeté: expression() interdit");
  if (/-moz-binding\b/i.test(out)) throw new Error("CSS rejeté: -moz-binding interdit");
  if (/behaviou?r\s*:/i.test(out)) throw new Error("CSS rejeté: behavior interdit");
  // Contrôle des schémas dans url(...) : autorise data: (image), # et chemins relatifs uniquement.
  // Bloque http(s)://, javascript:, vbscript:, file: — empêche exfiltration IP/UA.
  const urlRegex = /url\(\s*(['"]?)([^'")\s]+)\1\s*\)/gi;
  let m: RegExpExecArray | null;
  while ((m = urlRegex.exec(out)) !== null) {
    const v = m[2].trim().toLowerCase();
    if (v.startsWith("javascript:") || v.startsWith("vbscript:") || v.startsWith("file:")) {
      throw new Error("CSS rejeté: schéma url() interdit");
    }
    if (v.startsWith("http://") || v.startsWith("https://") || v.startsWith("//")) {
      throw new Error("CSS rejeté: url() distant interdit (utilisez data: ou chemin local)");
    }
    if (v.startsWith("data:") && !v.startsWith("data:image/")) {
      throw new Error("CSS rejeté: data: non-image interdit");
    }
  }
  return out;
};

const validateSlug = (slug: unknown): string => {
  if (typeof slug !== "string") throw new Error("manifest.slug requis");
  if (!/^[a-z][a-z0-9_-]{2,30}$/.test(slug)) {
    throw new Error("manifest.slug invalide (3-31 car, [a-z0-9_-])");
  }
  if (ALLOWED_PARENTS.includes(slug)) {
    throw new Error(`Le slug "${slug}" est réservé`);
  }
  return slug;
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const admin = createClient(supabaseUrl, serviceKey);

    const body = await req.json().catch(() => ({}));

    // --- Auth admin (Bearer header OR body.session_token) ---
    const auth = req.headers.get("authorization") ?? "";
    let token = auth.replace(/^Bearer\s+/i, "").trim();
    if (!token && typeof body?.session_token === "string") token = body.session_token.trim();
    if (!token) return json({ success: false, error: "Auth requise" }, 401);
    const { data: sess } = await admin
      .from("session_tokens")
      .select("user_id, expires_at")
      .eq("token", token)
      .maybeSingle();
    if (!sess?.user_id || new Date(sess.expires_at).getTime() < Date.now()) {
      return json({ success: false, error: "Session invalide" }, 401);
    }
    const { data: usr } = await admin
      .from("app_users")
      .select("grade")
      .eq("id", sess.user_id)
      .maybeSingle();
    if (usr?.grade !== "Admin") return json({ success: false, error: "Admin requis" }, 403);

    const action: string = (body?.action ?? "install").toString();

    // --- set_default ---
    if (action === "set_default") {
      const slug = String(body.slug ?? "").trim();
      if (!slug) return json({ success: false, error: "slug requis" }, 400);
      const { data: th } = await admin.from("themes").select("slug,enabled").eq("slug", slug).maybeSingle();
      if (!th) return json({ success: false, error: "Thème introuvable" }, 404);
      if (!th.enabled) return json({ success: false, error: "Thème désactivé" }, 400);
      // Get the singleton row id of site_settings
      const { data: rows } = await admin.from("site_settings").select("id").limit(1);
      if (!rows || rows.length === 0) return json({ success: false, error: "site_settings introuvable" }, 404);
      const { error } = await admin
        .from("site_settings")
        .update({ default_theme_slug: slug })
        .eq("id", rows[0].id);
      if (error) return json({ success: false, error: error.message }, 500);
      return json({ success: true, default_theme_slug: slug });
    }

    // --- toggle_enabled ---
    if (action === "toggle_enabled") {
      const id = String(body.id ?? "");
      if (!id) return json({ success: false, error: "id requis" }, 400);
      const { data: th } = await admin.from("themes").select("enabled,slug").eq("id", id).maybeSingle();
      if (!th) return json({ success: false, error: "Thème introuvable" }, 404);
      const { error } = await admin.from("themes").update({ enabled: !th.enabled }).eq("id", id);
      if (error) return json({ success: false, error: error.message }, 500);
      return json({ success: true, enabled: !th.enabled });
    }

    // --- uninstall ---
    if (action === "uninstall") {
      const id = String(body.id ?? "");
      if (!id) return json({ success: false, error: "id requis" }, 400);
      const { data: th } = await admin.from("themes").select("kind,slug").eq("id", id).maybeSingle();
      if (!th) return json({ success: false, error: "Thème introuvable" }, 404);
      if (th.kind === "builtin") return json({ success: false, error: "Thème intégré non désinstallable" }, 400);
      const { error } = await admin.from("themes").delete().eq("id", id);
      if (error) return json({ success: false, error: error.message }, 500);
      return json({ success: true });
    }

    // --- install (default) ---
    const url: string = (body?.url ?? "").toString().trim();
    if (!url) return json({ success: false, error: "url requis" }, 400);
    let parsed: URL;
    try { parsed = new URL(url); } catch { return json({ success: false, error: "URL invalide" }, 400); }
    if (parsed.protocol !== "https:") return json({ success: false, error: "HTTPS requis" }, 400);

    const manifestText = await fetchWithCap(url, "application/json");
    let manifest: any;
    try { manifest = JSON.parse(manifestText); } catch {
      return json({ success: false, error: "Manifest JSON invalide" }, 400);
    }

    const slug = validateSlug(manifest.slug);
    const name = String(manifest.name ?? "").trim().slice(0, 80);
    if (!name) return json({ success: false, error: "manifest.name requis" }, 400);
    const version = String(manifest.version ?? "1.0.0").trim().slice(0, 20);
    const description = manifest.description ? String(manifest.description).slice(0, 500) : null;
    const preview_url = manifest.preview_url ? String(manifest.preview_url).slice(0, 500) : null;
    const extendsParent = String(manifest.extends ?? "neon");
    if (!ALLOWED_PARENTS.includes(extendsParent)) {
      return json({ success: false, error: `extends doit être l'un de : ${ALLOWED_PARENTS.join(", ")}` }, 400);
    }
    const tokens = manifest.tokens && typeof manifest.tokens === "object" ? manifest.tokens : {};
    const layouts = manifest.layouts && typeof manifest.layouts === "object" ? manifest.layouts : {};

    let cssText: string | null = null;
    if (manifest.css_url) {
      const cssUrl = String(manifest.css_url);
      let cssUrlParsed: URL;
      try { cssUrlParsed = new URL(cssUrl); } catch {
        return json({ success: false, error: "css_url invalide" }, 400);
      }
      if (cssUrlParsed.protocol !== "https:") {
        return json({ success: false, error: "css_url doit être en HTTPS" }, 400);
      }
      cssText = sanitizeCss(await fetchWithCap(cssUrl, "text/css"));
    }

    const cleanManifest = {
      extends: extendsParent,
      tokens,
      layouts,
      css: cssText,
      assets: manifest.assets && typeof manifest.assets === "object" ? manifest.assets : {},
    };

    // Empêche d'écraser un builtin existant
    const { data: existing } = await admin.from("themes").select("kind").eq("slug", slug).maybeSingle();
    if (existing && existing.kind === "builtin") {
      return json({ success: false, error: "Impossible d'écraser un thème intégré" }, 400);
    }

    const { data: upserted, error: upErr } = await admin
      .from("themes")
      .upsert(
        {
          slug, name, version, kind: "remote", description, preview_url,
          source_url: url, manifest: cleanManifest, enabled: true,
        },
        { onConflict: "slug" },
      )
      .select()
      .single();

    if (upErr) return json({ success: false, error: upErr.message }, 400);
    return json({ success: true, theme: upserted });
  } catch (e: any) {
    return json({ success: false, error: e?.message ?? "Erreur" }, 500);
  }
});
