import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";
import { installSsrStorageShim } from "./lib/ssr-storage-shim";

// Appel explicite (et non simple import à effet de bord) : le bundler ne peut
// pas le supprimer, le shim est donc garanti actif avant le graphe SSR.
installSsrStorageShim();


type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

function registrableDomain(hostname: string): string {
  return hostname.split(".").slice(-2).join(".");
}

function isCrossSiteMutation(request: Request): boolean {
  const method = request.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return false;

  const origin = request.headers.get("origin");
  // Sans en-tête Origin, on ne peut rien comparer : on se fie à sec-fetch-site.
  if (!origin) return request.headers.get("sec-fetch-site") === "cross-site";

  try {
    const requestUrl = new URL(request.url);
    const originUrl = new URL(origin);
    if (originUrl.protocol !== requestUrl.protocol) return true;

    // Hôte réel demandé par le navigateur (sous-domaine relayé par le proxy).
    const forwardedHost = request.headers.get("x-forwarded-host") ?? "";
    const allowedHosts = new Set([requestUrl.host, forwardedHost].filter(Boolean));
    if (allowedHosts.has(originUrl.host)) return false;

    // Même domaine racine (ex. app.pmv2.fr vers pmv2.fr) : requête same-site.
    for (const host of allowedHosts) {
      const hostname = host.split(":")[0] ?? "";
      if (
        hostname &&
        registrableDomain(originUrl.hostname) === registrableDomain(hostname)
      ) {
        return false;
      }
    }
    return true;
  } catch {
    return true;
  }
}


// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

// Pages publiques identiques pour tous : courte mise en cache serveur.
// Pages personnelles, aperçu de thème et réponses avec cookie : jamais.
const PUBLIC_PAGE = /^\/(?:|index|infos|blog(?:\/.*)?|product\/[^/]+)$/;
function withPageCacheHeaders(request: Request, response: Response): Response {
  try {
    if (request.method !== "GET" || response.status !== 200) return response;
    if (!(response.headers.get("content-type") ?? "").includes("text/html")) return response;
    if (response.headers.has("cache-control") || response.headers.has("set-cookie")) return response;
    const url = new URL(request.url);
    const isPublic =
      PUBLIC_PAGE.test(url.pathname.replace(/\/$/, "")) &&
      !url.searchParams.has("apercu") &&
      !request.headers.has("authorization");
    const headers = new Headers(response.headers);
    headers.set(
      "cache-control",
      isPublic ? "public, max-age=0, s-maxage=120, stale-while-revalidate=600" : "private, no-store",
    );
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  } catch {
    return response;
  }
}

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    try {
      if (isCrossSiteMutation(request)) {
        return new Response("Forbidden", { status: 403 });
      }
      const handler = await getServerEntry();
      const response = await handler.fetch(request, env, ctx);
      return withPageCacheHeaders(request, await normalizeCatastrophicSsrResponse(response));
    } catch (error) {
      console.error(error);
      return new Response(renderErrorPage(), {
        status: 500,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
  },
};
