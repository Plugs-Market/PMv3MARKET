import { publicReadClient as supabaseAdmin } from "@/lib/server/admin-client.server";
import { cached } from "@/lib/server-cache.server";

function normalizeSlug(raw: unknown): string {
  return String(raw ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

export async function getPublicPage(slugRaw: unknown) {
  const slug = normalizeSlug(slugRaw);
  if (!slug) return { success: false as const, error: "Slug requis" };
  return cached(`pages:public:${slug}`, 60_000, async () => {
    const { data, error } = await supabaseAdmin
      .from("custom_pages")
      .select("id, slug, title, description, blocks, is_published")
      .eq("slug", slug)
      .eq("is_published", true)
      .maybeSingle();
    if (error) return { success: false as const, error: error.message };
    if (!data) return { success: false as const, error: "Page introuvable" };
    return { success: true as const, page: data };
  });
}

export async function listPublicPages() {
  return cached("pages:public:list", 60_000, async () => {
    const { data, error } = await supabaseAdmin
      .from("custom_pages")
      .select("id, slug, title, description, show_in_nav, sort_order")
      .eq("is_published", true)
      .order("sort_order");
    if (error) return { success: false as const, error: error.message, pages: [] };
    return { success: true as const, pages: data ?? [] };
  });
}

export async function getActiveNavMenu() {
  return cached("nav:default", 60_000, async () => {
    const { data, error } = await supabaseAdmin
      .from("nav_menus")
      .select("id, name, items")
      .eq("is_default", true)
      .maybeSingle();
    if (error) return { success: false as const, error: error.message, menu: null };
    return { success: true as const, menu: data ?? null };
  });
}

export async function getNavMenuPublic(idRaw: unknown) {
  const id = String(idRaw ?? "").replace(/[^a-zA-Z0-9-]/g, "").slice(0, 60);
  if (!id) return { success: false as const, error: "ID requis", menu: null };
  return cached(`nav:${id}`, 60_000, async () => {
    const { data, error } = await supabaseAdmin
      .from("nav_menus")
      .select("id, name, items")
      .eq("id", id)
      .maybeSingle();
    if (error) return { success: false as const, error: error.message, menu: null };
    return { success: true as const, menu: data ?? null };
  });
}
