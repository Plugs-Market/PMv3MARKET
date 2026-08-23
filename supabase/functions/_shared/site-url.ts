// Base URL du site dérivée du secret NAME_DOMAINE.
// NAME_DOMAINE doit être stocké sans schéma ni slash final (ex: "exemple.com").
// Aucun domaine en dur : sans le secret, la base reste vide.
export const SITE_BASE_URL: string = (() => {
  const raw = (Deno.env.get("NAME_DOMAINE") || "").trim();
  const host = raw.replace(/^https?:\/\//i, "").replace(/\/+$/, "");
  return host ? `https://${host}` : "";
})();

export const SITE_HOST: string = SITE_BASE_URL.replace(/^https?:\/\//i, "");
