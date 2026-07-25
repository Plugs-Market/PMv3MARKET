import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { hashSessionToken, legacySessionTokenHash } from "../_shared/session-crypto.ts";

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

async function validateAdmin(supabase: ReturnType<typeof createClient>, token: string | null) {
  if (!token) return null;
  const tokenHash = await hashSessionToken(token);
  const { data: session } = await supabase
    .from("session_tokens")
    .select("user_id, expires_at")
    .in("token_hash", [tokenHash, await legacySessionTokenHash(token)])
    .maybeSingle();
  if (!session || new Date(session.expires_at as string) < new Date()) return null;
  const { data: user } = await supabase
    .from("app_users")
    .select("id, grade")
    .eq("id", session.user_id)
    .maybeSingle();
  if (!user || user.grade !== "Admin") return null;
  return user;
}

const ALLOWED_BLOCKS = [
  "heading", "text", "image", "button", "divider", "spacer",
  "categories", "best_sellers", "new_products", "reviews", "promos", "blog",
  "nav_bar", "hero_banner", "announcements",
];



function safeColor(raw: unknown): string | null {
  const s = String(raw ?? "").trim();
  return /^#[0-9a-fA-F]{3,8}$/.test(s) ? s : null;
}

function sanitizeAnnouncements(raw: unknown) {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 30)
    .filter((a: any) => a && typeof a.text === "string")
    .map((a: any) => ({
      id: typeof a.id === "string" && a.id ? String(a.id).slice(0, 60) : crypto.randomUUID(),
      text: String(a.text).slice(0, 500),
      enabled: a.enabled !== false,
    }));
}

/** SECURITY: n'accepte que http(s), mailto, tel, chemins internes ou balises {slug}. */
function safeUrl(raw: unknown): string {
  const s = String(raw ?? "").trim().replace(/[\u0000-\u001f\u007f]/g, "").slice(0, 1000);
  if (!s) return "";
  if (/^(https?:\/\/|mailto:|tel:)/i.test(s)) return s;
  if (/^\/(?!\/)/.test(s) || /^\{[a-z0-9_-]{1,60}\}/i.test(s)) return s;
  return "";
}

function normalizeSlug(raw: unknown): string {
  return String(raw ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

function sanitizeBlocks(raw: unknown) {
  if (!Array.isArray(raw)) return [];
  const out: Record<string, unknown>[] = [];
  for (const b of raw.slice(0, 100)) {
    if (!b || typeof b !== "object") continue;
    const type = String((b as any).type ?? "");
    if (!ALLOWED_BLOCKS.includes(type)) continue;
    out.push({
      id: typeof (b as any).id === "string" && (b as any).id ? String((b as any).id).slice(0, 60) : crypto.randomUUID(),
      type,
      text: String((b as any).text ?? "").slice(0, 8000),
      // nav_bar stocke un ID de menu (UUID) dans `url`, pas une URL.
      url: type === "nav_bar"
        ? String((b as any).url ?? "").replace(/[^a-zA-Z0-9-]/g, "").slice(0, 60)
        : safeUrl((b as any).url),
      level: Math.max(1, Math.min(3, Number((b as any).level) || 2)),
      align: ["left", "center", "right"].includes(String((b as any).align)) ? String((b as any).align) : "left",
      size: Math.max(1, Math.min(120, Number((b as any).size) || 24)),
      images: Array.isArray((b as any).images)
        ? (b as any).images.slice(0, 20).map((u: unknown) => safeUrl(u)).filter(Boolean)
        : [],
      buttons: Array.isArray((b as any).buttons)
        ? (b as any).buttons.slice(0, 8).map((x: any) => ({
            label: String(x?.label ?? "").slice(0, 200),
            url: safeUrl(x?.url),
          }))
        : [],
      announcements: sanitizeAnnouncements((b as any).announcements),
      items: Array.isArray((b as any).items)
        ? (b as any).items
            .slice(0, 100)
            .map((v: unknown) => String(v ?? "").replace(/[^a-zA-Z0-9-]/g, "").slice(0, 60))
            .filter(Boolean)
        : [],
      productIds: Array.isArray((b as any).productIds)
        ? (b as any).productIds
            .slice(0, 100)
            .map((v: unknown) => String(v ?? "").replace(/[^a-zA-Z0-9-]/g, "").slice(0, 60))
            .filter(Boolean)
        : [],
      sectionTitle: String((b as any).sectionTitle ?? "").slice(0, 80),
      sectionIcon: String((b as any).sectionIcon ?? "").replace(/[^A-Za-z0-9]/g, "").slice(0, 40),
      bgColor: safeColor((b as any).bgColor),
      textColor: safeColor((b as any).textColor),
    });
  }
  return out;
}

const NAV_KINDS = ["tab", "route", "url"];

function sanitizeNavItems(raw: unknown) {
  if (!Array.isArray(raw)) return [];
  const out: Record<string, unknown>[] = [];
  for (const it of raw.slice(0, 8)) {
    if (!it || typeof it !== "object") continue;
    const kind = NAV_KINDS.includes(String((it as any).kind)) ? String((it as any).kind) : "route";
    out.push({
      id: typeof (it as any).id === "string" && (it as any).id ? String((it as any).id).slice(0, 60) : crypto.randomUUID(),
      label: String((it as any).label ?? "").slice(0, 40),
      icon: String((it as any).icon ?? "Circle").replace(/[^A-Za-z0-9]/g, "").slice(0, 40) || "Circle",
      kind,
      target: kind === "tab"
        ? String((it as any).target ?? "").replace(/[^a-z0-9_-]/gi, "").slice(0, 40)
        : safeUrl((it as any).target).slice(0, 300),
    });
  }
  return out;
}


Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const body = await req.json();
    const { action, session_token } = body ?? {};

    // ---------- PUBLIC ----------
    if (action === "get_public_page") {
      const slug = normalizeSlug(body.slug);
      if (!slug) return json({ error: "Slug requis" }, 400);
      const { data, error } = await supabase
        .from("custom_pages")
        .select("id, slug, title, description, blocks, is_published")
        .eq("slug", slug)
        .eq("is_published", true)
        .maybeSingle();
      if (error) return json({ error: error.message }, 500);
      if (!data) return json({ error: "Page introuvable" }, 404);
      return json({ success: true, page: data });
    }

    if (action === "list_public_pages") {
      const { data, error } = await supabase
        .from("custom_pages")
        .select("id, slug, title, description, show_in_nav, sort_order")
        .eq("is_published", true)
        .order("sort_order");
      if (error) return json({ error: error.message }, 500);
      return json({ success: true, pages: data ?? [] });
    }

    if (action === "get_active_nav_menu") {
      const { data, error } = await supabase
        .from("nav_menus")
        .select("id, name, items")
        .eq("is_default", true)
        .maybeSingle();
      if (error) return json({ error: error.message }, 500);
      return json({ success: true, menu: data ?? null });
    }

    if (action === "get_nav_menu_public") {
      const id = String(body.id ?? "");
      if (!id) return json({ error: "ID requis" }, 400);
      const { data, error } = await supabase
        .from("nav_menus")
        .select("id, name, items")
        .eq("id", id)
        .maybeSingle();
      if (error) return json({ error: error.message }, 500);
      return json({ success: true, menu: data ?? null });
    }



    // ---------- ADMIN ----------
    const admin = await validateAdmin(supabase, session_token || null);
    if (!admin) return json({ error: "Accès refusé" }, 403);

    if (action === "list_nav_menus") {
      const { data, error } = await supabase
        .from("nav_menus").select("*").order("sort_order").order("created_at");
      if (error) return json({ error: error.message }, 500);
      return json({ success: true, menus: data ?? [] });
    }

    if (action === "create_nav_menu") {
      const name = String(body.name ?? "").trim().slice(0, 60) || "Nouveau menu";
      const { data: maxRow } = await supabase
        .from("nav_menus").select("sort_order").order("sort_order", { ascending: false }).limit(1).maybeSingle();
      const { data, error } = await supabase
        .from("nav_menus")
        .insert({
          name,
          items: sanitizeNavItems(body.items),
          is_default: false,
          sort_order: ((maxRow?.sort_order as number) ?? -1) + 1,
        })
        .select().single();
      if (error) return json({ error: error.message }, 500);
      return json({ success: true, menu: data });
    }

    if (action === "update_nav_menu") {
      const id = String(body.id ?? "");
      if (!id) return json({ error: "ID requis" }, 400);
      const patch: Record<string, unknown> = {};
      if (body.name !== undefined) {
        const n = String(body.name).trim().slice(0, 60);
        if (!n) return json({ error: "Nom requis" }, 400);
        patch.name = n;
      }
      if (body.items !== undefined) patch.items = sanitizeNavItems(body.items);
      const { data, error } = await supabase.from("nav_menus").update(patch).eq("id", id).select().single();
      if (error) return json({ error: error.message }, 500);
      return json({ success: true, menu: data });
    }

    if (action === "duplicate_nav_menu") {
      const id = String(body.id ?? "");
      const { data: src } = await supabase.from("nav_menus").select("*").eq("id", id).maybeSingle();
      if (!src) return json({ error: "Menu introuvable" }, 404);
      const { data, error } = await supabase
        .from("nav_menus")
        .insert({
          name: `${src.name} (copie)`,
          items: src.items,
          is_default: false,
          sort_order: ((src.sort_order as number) ?? 0) + 1,
        })
        .select().single();
      if (error) return json({ error: error.message }, 500);
      return json({ success: true, menu: data });
    }

    if (action === "delete_nav_menu") {
      const id = String(body.id ?? "");
      if (!id) return json({ error: "ID requis" }, 400);
      const { data: row } = await supabase.from("nav_menus").select("is_default").eq("id", id).maybeSingle();
      if (row?.is_default) return json({ error: "Impossible de supprimer le menu par défaut" }, 400);
      const { error } = await supabase.from("nav_menus").delete().eq("id", id);
      if (error) return json({ error: error.message }, 500);
      return json({ success: true });
    }

    if (action === "set_default_nav_menu") {
      const id = String(body.id ?? "");
      if (!id) return json({ error: "ID requis" }, 400);
      const { error: e1 } = await supabase.from("nav_menus").update({ is_default: false }).eq("is_default", true);
      if (e1) return json({ error: e1.message }, 500);
      const { data, error } = await supabase.from("nav_menus").update({ is_default: true }).eq("id", id).select().single();
      if (error) return json({ error: error.message }, 500);
      return json({ success: true, menu: data });
    }


    if (action === "list_pages") {
      const { data, error } = await supabase
        .from("custom_pages")
        .select("*")
        .order("sort_order")
        .order("created_at");
      if (error) return json({ error: error.message }, 500);
      return json({ success: true, pages: data ?? [] });
    }

    if (action === "create_page") {
      const title = String(body.title ?? "").trim().slice(0, 120);
      if (!title) return json({ error: "Titre requis" }, 400);
      let slug = normalizeSlug(body.slug || title);
      if (!slug) slug = `page-${Date.now()}`;
      const { data: existing } = await supabase.from("custom_pages").select("id").eq("slug", slug).maybeSingle();
      if (existing) slug = `${slug}-${Math.random().toString(36).slice(2, 6)}`;
      const { data: maxRow } = await supabase
        .from("custom_pages").select("sort_order").order("sort_order", { ascending: false }).limit(1).maybeSingle();
      const { data, error } = await supabase
        .from("custom_pages")
        .insert({
          title,
          slug,
          description: String(body.description ?? "").slice(0, 300) || null,
          blocks: sanitizeBlocks(body.blocks),
          is_published: body.is_published === true,
          show_in_nav: body.show_in_nav === true,
          sort_order: ((maxRow?.sort_order as number) ?? -1) + 1,
        })
        .select()
        .single();
      if (error) return json({ error: error.message }, 500);
      return json({ success: true, page: data });
    }

    if (action === "update_page") {
      const id = String(body.id ?? "");
      if (!id) return json({ error: "ID requis" }, 400);
      const patch: Record<string, unknown> = {};
      if (body.title !== undefined) {
        const t = String(body.title).trim().slice(0, 120);
        if (!t) return json({ error: "Titre requis" }, 400);
        patch.title = t;
      }
      if (body.slug !== undefined) {
        const s = normalizeSlug(body.slug);
        if (!s) return json({ error: "Adresse invalide" }, 400);
        const { data: dup } = await supabase.from("custom_pages").select("id").eq("slug", s).neq("id", id).maybeSingle();
        if (dup) return json({ error: "Cette adresse est déjà utilisée" }, 400);
        patch.slug = s;
      }
      if (body.description !== undefined) patch.description = String(body.description).slice(0, 300) || null;
      if (body.blocks !== undefined) patch.blocks = sanitizeBlocks(body.blocks);
      if (body.is_published !== undefined) patch.is_published = body.is_published === true;
      if (body.show_in_nav !== undefined) patch.show_in_nav = body.show_in_nav === true;
      if (body.sort_order !== undefined) patch.sort_order = Number(body.sort_order) || 0;

      const { data, error } = await supabase.from("custom_pages").update(patch).eq("id", id).select().single();
      if (error) return json({ error: error.message }, 500);
      return json({ success: true, page: data });
    }

    if (action === "duplicate_page") {
      const id = String(body.id ?? "");
      const { data: src } = await supabase.from("custom_pages").select("*").eq("id", id).maybeSingle();
      if (!src) return json({ error: "Page introuvable" }, 404);
      const slug = `${src.slug}-copie-${Math.random().toString(36).slice(2, 6)}`;
      const { data, error } = await supabase
        .from("custom_pages")
        .insert({
          title: `${src.title} (copie)`,
          slug,
          description: src.description,
          blocks: src.blocks,
          is_published: false,
          show_in_nav: false,
          sort_order: (src.sort_order as number) + 1,
        })
        .select()
        .single();
      if (error) return json({ error: error.message }, 500);
      return json({ success: true, page: data });
    }

    if (action === "delete_page") {
      const id = String(body.id ?? "");
      if (!id) return json({ error: "ID requis" }, 400);
      const { error } = await supabase.from("custom_pages").delete().eq("id", id);
      if (error) return json({ error: error.message }, 500);
      return json({ success: true });
    }

    if (action === "reorder_pages") {
      const ids: string[] = Array.isArray(body.ids) ? body.ids.map((x: unknown) => String(x)) : [];
      for (let i = 0; i < ids.length; i++) {
        await supabase.from("custom_pages").update({ sort_order: i }).eq("id", ids[i]);
      }
      return json({ success: true });
    }

    return json({ error: "Action inconnue" }, 400);
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});
