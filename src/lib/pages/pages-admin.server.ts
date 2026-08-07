/**
 * Portage TanStack Start de l'edge function `admin-pages` (partie administration) :
 * gestion des pages personnalisées (Page Builder) et des menus de navigation.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { requireAdmin } from "@/lib/server/session.server";
import { invalidateCache } from "@/lib/server-cache.server";
import {
  getPublicPage,
  listPublicPages,
  getActiveNavMenu,
  getNavMenuPublic,
} from "./pages-public.server";


const db = () => supabaseAdmin as any;

const ALLOWED_BLOCKS = [
  "heading", "text", "image", "button", "divider", "spacer",
  "categories", "best_sellers", "new_products", "reviews", "promos", "blog",
  "nav_bar", "hero_banner", "announcements",
];

const NAV_KINDS = ["tab", "route", "url"];

function safeColor(raw: unknown): string | null {
  const s = String(raw ?? "").trim();
  return /^#[0-9a-fA-F]{3,8}$/.test(s) ? s : null;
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

function fail(error: string) {
  return { success: false as const, error };
}

export async function handleAdminPages(body: Record<string, any>) {
  const action = String(body?.action ?? "");
  const token = body?.session_token ?? null;

  // ---------- PUBLIC ----------
  if (action === "get_public_page") return getPublicPage(body.slug);
  if (action === "list_public_pages") return listPublicPages();
  if (action === "get_active_nav_menu") return getActiveNavMenu();
  if (action === "get_nav_menu_public") return getNavMenuPublic(body.id);

  // ---------- ADMIN ----------
  await requireAdmin(token);

  // Toute écriture admin invalide le cache serveur des pages/menus publics.
  if (!action.startsWith("list_") && !action.startsWith("get_")) {
    invalidateCache("pages");
    invalidateCache("nav");
  }

  switch (action) {
    case "list_nav_menus": {
      const { data, error } = await db()
        .from("nav_menus").select("*").order("sort_order").order("created_at");
      if (error) return fail(error.message);
      return { success: true as const, menus: data ?? [] };
    }

    case "create_nav_menu": {
      const name = String(body.name ?? "").trim().slice(0, 60) || "Nouveau menu";
      const { data: maxRow } = await db()
        .from("nav_menus").select("sort_order").order("sort_order", { ascending: false }).limit(1).maybeSingle();
      const { data, error } = await db()
        .from("nav_menus")
        .insert({
          name,
          items: sanitizeNavItems(body.items),
          is_default: false,
          sort_order: ((maxRow?.sort_order as number) ?? -1) + 1,
        })
        .select().single();
      if (error) return fail(error.message);
      return { success: true as const, menu: data };
    }

    case "update_nav_menu": {
      const id = String(body.id ?? "");
      if (!id) return fail("ID requis");
      const patch: Record<string, unknown> = {};
      if (body.name !== undefined) {
        const n = String(body.name).trim().slice(0, 60);
        if (!n) return fail("Nom requis");
        patch.name = n;
      }
      if (body.items !== undefined) patch.items = sanitizeNavItems(body.items);
      const { data, error } = await db().from("nav_menus").update(patch).eq("id", id).select().single();
      if (error) return fail(error.message);
      return { success: true as const, menu: data };
    }

    case "duplicate_nav_menu": {
      const id = String(body.id ?? "");
      const { data: src } = await db().from("nav_menus").select("*").eq("id", id).maybeSingle();
      if (!src) return fail("Menu introuvable");
      const { data, error } = await db()
        .from("nav_menus")
        .insert({
          name: `${src.name} (copie)`,
          items: src.items,
          is_default: false,
          sort_order: ((src.sort_order as number) ?? 0) + 1,
        })
        .select().single();
      if (error) return fail(error.message);
      return { success: true as const, menu: data };
    }

    case "delete_nav_menu": {
      const id = String(body.id ?? "");
      if (!id) return fail("ID requis");
      const { data: row } = await db().from("nav_menus").select("is_default").eq("id", id).maybeSingle();
      if (row?.is_default) return fail("Impossible de supprimer le menu par défaut");
      const { error } = await db().from("nav_menus").delete().eq("id", id);
      if (error) return fail(error.message);
      return { success: true as const };
    }

    case "set_default_nav_menu": {
      const id = String(body.id ?? "");
      if (!id) return fail("ID requis");
      const { error: e1 } = await db().from("nav_menus").update({ is_default: false }).eq("is_default", true);
      if (e1) return fail(e1.message);
      const { data, error } = await db().from("nav_menus").update({ is_default: true }).eq("id", id).select().single();
      if (error) return fail(error.message);
      return { success: true as const, menu: data };
    }

    case "list_pages": {
      const { data, error } = await db()
        .from("custom_pages").select("*").order("sort_order").order("created_at");
      if (error) return fail(error.message);
      return { success: true as const, pages: data ?? [] };
    }

    case "create_page": {
      const title = String(body.title ?? "").trim().slice(0, 120);
      if (!title) return fail("Titre requis");
      let slug = normalizeSlug(body.slug || title);
      if (!slug) slug = `page-${Date.now()}`;
      const { data: existing } = await db().from("custom_pages").select("id").eq("slug", slug).maybeSingle();
      if (existing) slug = `${slug}-${Math.random().toString(36).slice(2, 6)}`;
      const { data: maxRow } = await db()
        .from("custom_pages").select("sort_order").order("sort_order", { ascending: false }).limit(1).maybeSingle();
      const { data, error } = await db()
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
        .select().single();
      if (error) return fail(error.message);
      return { success: true as const, page: data };
    }

    case "update_page": {
      const id = String(body.id ?? "");
      if (!id) return fail("ID requis");
      const patch: Record<string, unknown> = {};
      if (body.title !== undefined) {
        const t = String(body.title).trim().slice(0, 120);
        if (!t) return fail("Titre requis");
        patch.title = t;
      }
      if (body.slug !== undefined) {
        const s = normalizeSlug(body.slug);
        if (!s) return fail("Adresse invalide");
        const { data: dup } = await db().from("custom_pages").select("id").eq("slug", s).neq("id", id).maybeSingle();
        if (dup) return fail("Cette adresse est déjà utilisée");
        patch.slug = s;
      }
      if (body.description !== undefined) patch.description = String(body.description).slice(0, 300) || null;
      if (body.blocks !== undefined) patch.blocks = sanitizeBlocks(body.blocks);
      if (body.is_published !== undefined) patch.is_published = body.is_published === true;
      if (body.show_in_nav !== undefined) patch.show_in_nav = body.show_in_nav === true;
      if (body.sort_order !== undefined) patch.sort_order = Number(body.sort_order) || 0;

      const { data, error } = await db().from("custom_pages").update(patch).eq("id", id).select().single();
      if (error) return fail(error.message);
      return { success: true as const, page: data };
    }

    case "duplicate_page": {
      const id = String(body.id ?? "");
      const { data: src } = await db().from("custom_pages").select("*").eq("id", id).maybeSingle();
      if (!src) return fail("Page introuvable");
      const slug = `${src.slug}-copie-${Math.random().toString(36).slice(2, 6)}`;
      const { data, error } = await db()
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
        .select().single();
      if (error) return fail(error.message);
      return { success: true as const, page: data };
    }

    case "delete_page": {
      const id = String(body.id ?? "");
      if (!id) return fail("ID requis");
      const { error } = await db().from("custom_pages").delete().eq("id", id);
      if (error) return fail(error.message);
      return { success: true as const };
    }

    case "reorder_pages": {
      const ids: string[] = Array.isArray(body.ids) ? body.ids.map((x: unknown) => String(x)) : [];
      for (let i = 0; i < ids.length; i++) {
        await db().from("custom_pages").update({ sort_order: i }).eq("id", ids[i]);
      }
      return { success: true as const };
    }

    default:
      return fail("Action inconnue");
  }
}
