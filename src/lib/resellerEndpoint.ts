// Endpoints publics de l'API revendeur.
//
// L'API revendeur est servie par une Edge Function. Pour ne pas exposer l'URL
// technique du backend aux boutiques partenaires, on peut la placer derrière
// le domaine de la boutique (proxy Cloudflare Worker, cf. cloudflare/README.md).
//
// - `DIRECT_RESELLER_ENDPOINT` : l'URL technique, toujours valable.
// - `getBrandedResellerEndpoint()` : l'URL de marque `https://<domaine>/api/reseller`,
//   disponible uniquement quand le site tourne sur un domaine personnalisé
//   (donc quand le proxy peut réellement exister).

export const DIRECT_RESELLER_ENDPOINT = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/reseller-api`;

/** Chemin proxifié attendu par le Worker Cloudflare. */
export const RESELLER_PROXY_PATH = "/api/reseller";

const NON_BRANDED_HOSTS = [/localhost$/i, /^127\./, /\.lovable\.app$/i, /\.lovableproject\.com$/i];

export function isBrandedHost(hostname: string): boolean {
  return !NON_BRANDED_HOSTS.some((re) => re.test(hostname));
}

/** URL de marque, ou null si le site n'est pas servi depuis un domaine personnalisé. */
export function getBrandedResellerEndpoint(): string | null {
  if (typeof window === "undefined") return null;
  const { hostname, origin } = window.location;
  if (!isBrandedHost(hostname)) return null;
  return `${origin}${RESELLER_PROXY_PATH}`;
}
