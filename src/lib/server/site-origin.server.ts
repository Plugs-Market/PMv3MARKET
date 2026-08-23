/**
 * Origine publique réelle de la boutique, découverte à partir des requêtes
 * entrantes (pont de pilotage, webhooks, routes API).
 *
 * Objectif : après un remix, aucune configuration manuelle (secret
 * NAME_DOMAINE) n'est nécessaire pour que les webhooks Telegram pointent
 * vers le bon domaine.
 */

import { getRequestHost } from "@tanstack/react-start/server";

let detected: string | null = null;

const LOCAL_HOST = /^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(:\d+)?$/i;

function normalize(host: string): string | null {
  const clean = host.trim().replace(/^https?:\/\//i, "").replace(/\/+$/, "").split(",")[0]!.trim();
  if (!clean || LOCAL_HOST.test(clean) || !clean.includes(".")) return null;
  return `https://${clean}`;
}

/** Mémorise l'hôte public réel porté par une requête entrante. */
export function rememberRequestOrigin(req: Request): string | null {
  try {
    const h = req.headers;
    const host =
      h.get("x-forwarded-host") ||
      h.get("host") ||
      (() => {
        try {
          return new URL(req.url).host;
        } catch {
          return "";
        }
      })();
    const origin = host ? normalize(host) : null;
    if (origin) detected = origin;
    return origin;
  } catch {
    return null;
  }
}

/**
 * Dernière origine publique observée. On interroge d'abord la requête en cours
 * (server functions / SSR), sinon la dernière mémorisée par un webhook ou le pont.
 */
export function getRequestOrigin(): string | null {
  try {
    const host = getRequestHost({ xForwardedHost: true });
    const origin = host ? normalize(host) : null;
    if (origin) detected = origin;
  } catch {
    /* hors contexte de requête */
  }
  return detected;
}

/** Origine explicite (ex. valeur enregistrée en base) mémorisée comme référence. */
export function setKnownOrigin(value: string | null | undefined): void {
  if (!value) return;
  const origin = normalize(String(value));
  if (origin) detected = origin;
}

/**
 * Domaine configuré via le secret NAME_DOMAINE (hôte seul ou URL complète).
 * Lu à l'appel (jamais au niveau module) pour rester valable après un remix.
 */
export function configuredSiteOrigin(): string | null {
  const raw = (process.env["NAME_DOMAINE"] || "").trim();
  if (!raw) return null;
  return normalize(raw);
}

/**
 * Base URL publique du site, ou `null` si elle est inconnue.
 * Priorité : origine réelle de la requête → secret NAME_DOMAINE.
 */
export function siteBaseUrlOrNull(): string | null {
  return getRequestOrigin() || configuredSiteOrigin();
}

/**
 * Base URL publique du site. Renvoie une chaîne vide quand aucun domaine n'est
 * connu (jamais de domaine en dur : les URL relatives restent exploitables).
 */
export function siteBaseUrl(): string {
  return siteBaseUrlOrNull() || "";
}

