// Endpoints publics de l'API revendeur.
//
// L'API revendeur est servie par une Edge Function. Pour ne pas exposer l'URL
// technique du backend aux boutiques partenaires, on l'affiche derrière le
// domaine du site (secret NAME_DOMAINE côté backend) :
//   https://<NAME_DOMAINE>/functions/v1/reseller-api
//
// - `DIRECT_RESELLER_ENDPOINT` : l'URL technique, toujours valable.
// - `buildBrandedResellerEndpoint(base)` : l'URL de marque construite depuis
//   le domaine renvoyé par le backend.

export const DIRECT_RESELLER_ENDPOINT = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/reseller-api`;

/** Chemin de l'API revendeur, identique sur le domaine de marque. */
export const RESELLER_API_PATH = "/functions/v1/reseller-api";

const NON_BRANDED_HOSTS = [/localhost$/i, /^127\./, /\.lovable\.app$/i, /\.lovableproject\.com$/i];

export function isBrandedHost(hostname: string): boolean {
  return !NON_BRANDED_HOSTS.some((re) => re.test(hostname));
}

/**
 * URL de marque à partir de la base renvoyée par le backend (NAME_DOMAINE),
 * ou null si aucune base exploitable.
 */
export function buildBrandedResellerEndpoint(apiBase?: string | null): string | null {
  const raw = (apiBase || "").trim().replace(/\/+$/, "");
  if (!raw) return null;
  const url = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  try {
    const { hostname, origin } = new URL(url);
    if (!isBrandedHost(hostname)) return null;
    return `${origin}${RESELLER_API_PATH}`;
  } catch {
    return null;
  }
}
