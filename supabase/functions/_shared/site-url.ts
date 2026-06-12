// Base URL du site dérivée du secret NAME_DOMAINE.
// NAME_DOMAINE doit être stocké sans schéma ni slash final (ex: "v2.plugs-market.fr").
// Fallback historique conservé pour compatibilité.
export const SITE_BASE_URL: string = (() => {
  const raw = (Deno.env.get("NAME_DOMAINE") || "v2.plugs-market.fr").trim();
  const host = raw.replace(/^https?:\/\//i, "").replace(/\/+$/, "");
  return `https://${host}`;
})();

export const SITE_HOST: string = SITE_BASE_URL.replace(/^https?:\/\//i, "");
