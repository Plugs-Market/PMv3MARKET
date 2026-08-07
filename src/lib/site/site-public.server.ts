import { supabaseAdmin } from "@/integrations/supabase/client.server";

export async function getSiteSettings() {
  const { data, error } = await supabaseAdmin.from("site_settings").select("*").eq("id", 1).maybeSingle();
  if (error) return { success: false as const, error: error.message, settings: null };
  return { success: true as const, settings: data };
}

export async function getSocialLinks() {
  const { data, error } = await supabaseAdmin
    .from("social_links")
    .select("*")
    .eq("is_active", true)
    .order("sort_order");
  if (error) return { success: false as const, error: error.message, links: [] };
  return { success: true as const, links: data ?? [] };
}

export async function getPublicTheme() {
  const { data: def } = await supabaseAdmin
    .from("theme_palettes")
    .select("*")
    .eq("is_default", true)
    .maybeSingle();
  if (def) return { success: true as const, theme: def };
  const { data } = await supabaseAdmin.from("theme_settings").select("*").eq("id", 1).maybeSingle();
  return { success: true as const, theme: data };
}
