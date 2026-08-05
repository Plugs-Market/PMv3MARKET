/**
 * Cloudflare Worker — proxy de marque pour l'API revendeur.
 *
 * Objectif : les boutiques partenaires appellent
 *     https://<votre-domaine>/api/reseller
 * au lieu de l'URL technique du backend, qui n'est jamais divulguée.
 *
 * Déploiement : voir cloudflare/README.md
 *
 * Variables à définir dans le Worker (Settings → Variables) :
 *   SUPABASE_FUNCTIONS_URL  ex: https://xxxxxxxx.supabase.co/functions/v1
 *   SUPABASE_ANON_KEY       clé publiable (anon) du projet
 */

const ALLOWED_PATHS = {
  "/api/reseller": "reseller-api",
  "/api/reseller/tracking-callback": "reseller-tracking-callback",
};

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-reseller-key",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";

    const fn = ALLOWED_PATHS[path];
    if (!fn) return new Response("Not found", { status: 404 });


    if (request.method === "OPTIONS") return new Response(null, { headers: CORS });
    if (request.method !== "POST") {
      return new Response(JSON.stringify({ error: "Méthode non autorisée" }), {
        status: 405,
        headers: { ...CORS, "Content-Type": "application/json" },
      });
    }

    // Corps limité : évite qu'un partenaire envoie un payload démesuré.
    const body = await request.text();
    if (body.length > 512_000) {
      return new Response(JSON.stringify({ error: "Requête trop volumineuse" }), {
        status: 413,
        headers: { ...CORS, "Content-Type": "application/json" },
      });
    }

    const headers = new Headers({
      "Content-Type": "application/json",
      apikey: env.SUPABASE_ANON_KEY,
      Authorization: `Bearer ${env.SUPABASE_ANON_KEY}`,
      // L'IP réelle du partenaire est conservée pour le rate-limit / allowlist IP.
      "x-forwarded-for": request.headers.get("cf-connecting-ip") || "",
    });
    const resellerKey = request.headers.get("x-reseller-key");
    if (resellerKey) headers.set("x-reseller-key", resellerKey);

    const upstream = await fetch(`${env.SUPABASE_FUNCTIONS_URL}/${fn}`, {
      method: "POST",
      headers,
      body,
      redirect: "manual",
    });

    const out = new Headers(CORS);
    out.set("Content-Type", upstream.headers.get("content-type") || "application/json");
    return new Response(upstream.body, { status: upstream.status, headers: out });
  },
};
