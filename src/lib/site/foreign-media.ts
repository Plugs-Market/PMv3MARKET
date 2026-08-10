/**
 * Détection des médias « étrangers » au projet courant.
 *
 * Contexte : lors d'une synchronisation de remix, la bannière de la boutique
 * source (Plugs Market v2) pouvait rester référencée dans un remix (URL de
 * stockage pointant vers un AUTRE projet Cloud, ou ancien fichier statique
 * `/defaults/hero-banner`). Résultat : le remix affichait la bannière de la
 * boutique source à la place de la sienne.
 *
 * Règle appliquée partout (client + serveur, tous domaines confondus) :
 * seule une URL hébergée par le stockage du projet courant — ou une URL
 * relative / externe non-Supabase volontairement saisie par l'admin — est
 * acceptée. Toute URL de stockage appartenant à un autre projet est ignorée.
 */

const LEGACY_MARKERS = ["/defaults/hero-banner"];

/** URL de base du backend du projet courant (client ou serveur). */
function ownBackendUrl(): string {
  try {
    const fromVite = (import.meta as unknown as { env?: Record<string, string> })?.env
      ?.VITE_SUPABASE_URL;
    if (fromVite) return fromVite;
  } catch {
    /* import.meta indisponible */
  }
  try {
    const env = (globalThis as unknown as { process?: { env?: Record<string, string> } })?.process?.env;
    return env?.["VITE_SUPABASE_URL"] || env?.["SUPABASE_URL"] || "";
  } catch {
    return "";
  }
}

function hostOf(url: string): string {
  try {
    return new URL(url).host.toLowerCase();
  } catch {
    return "";
  }
}

/** true si l'URL provient d'un autre projet que celui-ci (ou d'un ancien défaut). */
export function isForeignSiteMedia(url: string | null | undefined): boolean {
  if (!url || typeof url !== "string") return false;
  if (LEGACY_MARKERS.some((marker) => url.includes(marker))) return true;

  const host = hostOf(url);
  if (!host) return false; // chemin relatif : propre au projet
  const isBackendStorage = host.endsWith(".supabase.co") || host.endsWith(".supabase.in");
  if (!isBackendStorage) return false; // média externe volontaire (CDN, etc.)

  const ownHost = hostOf(ownBackendUrl());
  if (!ownHost) return false; // impossible de trancher : on ne casse rien
  return host !== ownHost;
}

/** Filtre une liste d'URL média en retirant celles d'un autre projet. */
export function filterOwnMedia(urls: unknown): string[] {
  if (!Array.isArray(urls)) return [];
  return urls.filter((u): u is string => typeof u === "string" && !!u && !isForeignSiteMedia(u));
}
