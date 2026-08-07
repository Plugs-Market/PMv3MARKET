/**
 * Ordre des widgets du panel admin (portage de l'edge function `admin-widget-order`).
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { requireAdmin } from "@/lib/server/session.server";

type Body = Record<string, any>;

export async function handleWidgetOrder(body: Body) {
  const { action, session_token, key, ordered_ids } = body || {};
  if (!session_token) return { success: false, error: "Non authentifié" };
  if (typeof key !== "string" || !key) return { success: false, error: "Clé invalide" };

  try {
    await requireAdmin(session_token);
  } catch {
    return { success: false, error: "Accès refusé" };
  }

  const supabase = supabaseAdmin as any;

  if (action === "get") {
    const { data, error } = await supabase
      .from("admin_widget_orders")
      .select("ordered_ids")
      .eq("key", key)
      .maybeSingle();
    if (error) return { success: false, error: error.message };
    return { success: true, ordered_ids: data?.ordered_ids ?? [] };
  }

  if (!Array.isArray(ordered_ids) || !ordered_ids.every((x: unknown) => typeof x === "string")) {
    return { success: false, error: "ordered_ids invalide" };
  }
  if (ordered_ids.length > 100) return { success: false, error: "Trop d'éléments" };

  const { error } = await supabase
    .from("admin_widget_orders")
    .upsert({ key, ordered_ids, updated_at: new Date().toISOString() }, { onConflict: "key" });
  if (error) return { success: false, error: error.message };
  return { success: true };
}
