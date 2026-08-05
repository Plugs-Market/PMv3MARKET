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

// Le serveur MCP est proxifié tel quel (GET/POST/DELETE + flux SSE).
const MCP_PREFIX = "/mcp";
const MCP_CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type, accept, mcp-session-id, mcp-protocol-version",
  "Access-Control-Expose-Headers": "mcp-session-id",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
};

async function proxyMcp(request, env, url) {
  const suffix = url.pathname.slice(MCP_PREFIX.length);
  if (request.method === "OPTIONS") return new Response(null, { headers: MCP_CORS });

  const headers = new Headers(request.headers);
  headers.delete("host");
  headers.set("apikey", env.SUPABASE_ANON_KEY);
  // Ne jamais écraser le bearer OAuth envoyé par le client MCP. La clé
  // publiable sert uniquement à franchir la gateway quand aucun bearer OAuth
  // n'est encore présent (découverte / initialisation non authentifiée).
  if (!headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${env.SUPABASE_ANON_KEY}`);
  }

  const upstream = await fetch(`${env.SUPABASE_FUNCTIONS_URL}/mcp${suffix}${url.search}`, {
    method: request.method,
    headers,
    body: request.method === "GET" || request.method === "DELETE" ? undefined : request.body,
    redirect: "manual",
  });

  const out = new Headers(upstream.headers);
  const authenticate = out.get("www-authenticate");
  if (authenticate) {
    out.set(
      "www-authenticate",
      authenticate.replace(
        `${env.SUPABASE_FUNCTIONS_URL}/mcp/.well-known/oauth-protected-resource`,
        `${url.origin}/mcp/.well-known/oauth-protected-resource`,
      ),
    );
  }
  for (const [k, v] of Object.entries(MCP_CORS)) out.set(k, v);
  return new Response(upstream.body, { status: upstream.status, headers: out });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";

    if (path === MCP_PREFIX || path.startsWith(`${MCP_PREFIX}/`)) {
      return proxyMcp(request, env, url);
    }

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
