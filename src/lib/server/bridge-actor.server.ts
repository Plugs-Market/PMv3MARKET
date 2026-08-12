/**
 * Acteur « pont de pilotage à distance ».
 *
 * Les requêtes du pont sont déjà authentifiées par signature HMAC
 * (`/api/public/panel-bridge`) et ne disposent d'aucun token de session admin.
 * Pour réutiliser tel quel le code métier existant (qui exige un token), on
 * fabrique au démarrage du process un jeton aléatoire non devinable : il ne
 * peut pas être fourni depuis l'extérieur, seul le code serveur y a accès.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";

let actorToken: string | null = null;

/**
 * Jeton d'acteur, généré paresseusement au premier appel : la génération
 * aléatoire est interdite au chargement du module dans le runtime serveur.
 */
export function bridgeActorToken(): string {
  if (!actorToken) actorToken = `bridge:${crypto.randomUUID()}:${crypto.randomUUID()}`;
  return actorToken;
}

export function isBridgeActor(token: unknown): boolean {
  return typeof token === "string" && actorToken !== null && token === actorToken;
}

let cachedAdminId: string | null = null;

/** Identifiant admin utilisé pour la traçabilité (created_by / sent_by). */
export async function bridgeAdminId(): Promise<string | null> {
  if (cachedAdminId) return cachedAdminId;
  const { data } = await (supabaseAdmin as any)
    .from("app_users")
    .select("id")
    .eq("grade", "Admin")
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  cachedAdminId = data?.id ? String(data.id) : null;
  return cachedAdminId;
}
