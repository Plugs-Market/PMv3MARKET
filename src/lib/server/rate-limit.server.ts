// Compteur anti-abus partagé (kit 4.150.0, audit de sécurité F7 / F10).
// Une seule fonction SQL atomique (rate_limit_hit, migration 0058) au lieu de lectures puis
// écritures séparées que deux requêtes simultanées contournaient.
import { supabaseAdmin } from "@/integrations/supabase/client.server";

/**
 * Compte une tentative pour `key` et dit si la limite est atteinte (true = refuser).
 * `onError` : "block" (par défaut, connexion / inscription / envois) refuse quand le compteur
 * ne répond pas ; "allow" laisse passer. `cost` négatif : rend une part déjà comptée.
 */
export async function rateLimitHit(
  key: string,
  max: number,
  windowSeconds: number,
  onError: "block" | "allow" = "block",
  cost = 1,
): Promise<boolean> {
  try {
    const { data, error } = await (supabaseAdmin as any).rpc("rate_limit_hit", {
      p_key: String(key).slice(0, 200),
      p_max: Math.max(1, Math.floor(max)),
      p_window_seconds: Math.max(1, Math.floor(windowSeconds)),
      p_cost: cost < 0 ? Math.ceil(cost) : Math.max(1, Math.floor(cost)),
    });
    if (error) {
      console.error("[rate-limit] rpc error", error.message);
      return onError === "block";
    }
    return data === true;
  } catch (e) {
    console.error("[rate-limit] error", e);
    return onError === "block";
  }
}
