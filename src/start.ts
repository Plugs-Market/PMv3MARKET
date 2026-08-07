import { createStart, createMiddleware } from "@tanstack/react-start";

import { renderErrorPage } from "./lib/error-page";
import { attachSupabaseAuth } from "@/integrations/supabase/auth-attacher";

const errorMiddleware = createMiddleware().server(async ({ next }) => {
  try {
    return await next();
  } catch (error) {
    if (error != null && typeof error === "object" && "statusCode" in error) {
      throw error;
    }
    console.error(error);
    return new Response(renderErrorPage(), {
      status: 500,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  }
});

// Protection CSRF locale : l'export createCsrfMiddleware du framework devient
// indéfini dans certains chunks du déploiement Worker et faisait tomber tout le
// rendu SSR. Vérifier Origin/Sec-Fetch-Site évite cette dépendance instable tout
// en refusant les appels cross-site vers les fonctions serveur.
const csrfMiddleware = createMiddleware().server(async ({ next, request }) => {
  const method = request.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return next();

  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite === "cross-site") {
    return new Response("Forbidden", { status: 403 });
  }

  const origin = request.headers.get("origin");
  if (origin) {
    const requestUrl = new URL(request.url);
    let originUrl: URL;
    try {
      originUrl = new URL(origin);
    } catch {
      return new Response("Forbidden", { status: 403 });
    }
    if (originUrl.host !== requestUrl.host || originUrl.protocol !== requestUrl.protocol) {
      return new Response("Forbidden", { status: 403 });
    }
  }

  return next();
});

export const startInstance = createStart(() => ({
  functionMiddleware: [attachSupabaseAuth],
  requestMiddleware: [errorMiddleware, csrfMiddleware],
}));

