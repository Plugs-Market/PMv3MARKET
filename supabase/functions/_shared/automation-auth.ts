// Authorisation partagée pour les automatisations Discord (cron + admin).
//
// Deux voies d'accès acceptées :
//  1. Le secret d'automatisation (header `x-automation-secret` ou body.automation_secret),
//     transmis par les jobs pg_cron depuis la table `public.automation_secrets`.
//  2. Un token de session appartenant à un compte Admin.
//
// Toute autre requête est rejetée : ces endpoints déclenchent de vraies actions
// sur le serveur Discord (bans, timeouts, kicks, publication de messages).

import { hashSessionToken, legacySessionTokenHash } from "./session-crypto.ts";

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function isValidAutomationSecret(supabase: any, provided: string | null): Promise<boolean> {
  if (!provided) return false;
  const { data } = await supabase
    .from("automation_secrets")
    .select("token")
    .eq("id", 1)
    .maybeSingle();
  if (!data?.token) return false;
  return timingSafeEqual(String(provided), String(data.token));
}

export async function isAdminSession(supabase: any, sessionToken: unknown): Promise<boolean> {
  const raw = typeof sessionToken === "string" ? sessionToken : "";
  if (!raw) return false;
  let hashes: string[];
  try {
    hashes = [await hashSessionToken(raw), await legacySessionTokenHash(raw)];
  } catch {
    return false;
  }
  const { data } = await supabase
    .from("session_tokens")
    .select("user_id, expires_at")
    .in("token_hash", hashes)
    .maybeSingle();
  if (!data) return false;
  if (data.expires_at && new Date(data.expires_at) < new Date()) return false;
  const { data: u } = await supabase
    .from("app_users")
    .select("id, grade")
    .eq("id", data.user_id)
    .maybeSingle();
  return !!u && u.grade === "Admin";
}

/**
 * Retourne true si la requête provient d'un job cron authentifié ou d'un admin.
 */
export async function isAutomationAuthorized(
  supabase: any,
  req: Request,
  body: any,
): Promise<boolean> {
  const headerSecret = req.headers.get("x-automation-secret");
  const bodySecret = typeof body?.automation_secret === "string" ? body.automation_secret : null;
  if (await isValidAutomationSecret(supabase, headerSecret ?? bodySecret)) return true;
  return await isAdminSession(supabase, body?.session_token);
}

export function unauthorizedResponse(corsHeaders: Record<string, string>): Response {
  return new Response(JSON.stringify({ ok: false, error: "unauthorized" }), {
    status: 401,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
