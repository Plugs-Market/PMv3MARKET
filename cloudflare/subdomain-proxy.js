/**
 * Worker Cloudflare « pmv2-subdomains ».
 *
 * Route : *.<votre-domaine>/*
 * Rôle  : servir le site PMv2 sur n'importe quel sous-domaine, sans avoir à
 *         déclarer chaque sous-domaine ni à demander un certificat.
 *
 * Le Worker relaie la requête vers l'origine du site en conservant le
 * sous-domaine demandé dans l'en-tête `x-forwarded-host` : l'application lit
 * cet en-tête pour choisir le contenu à afficher.
 *
 * Variable facultative dans Settings → Variables :
 *   ORIGIN_HOST = pmv2.fr   (hôte réel du site, domaine principal publié)
 *
 * Sans variable, le Worker utilise le domaine racine du sous-domaine appelé
 * (ex. test.pmv2.fr -> pmv2.fr). On vise le domaine principal publié et non
 * l'hôte lovable.app, car celui-ci redirige vers le domaine principal.
 */

export default {
  async fetch(request, env) {
    const incoming = new URL(request.url);
    const rootDomain = incoming.hostname.split(".").slice(-2).join(".");
    const origin = (env && env.ORIGIN_HOST) || rootDomain;
    const target = new URL(request.url);
    target.hostname = origin;
    target.protocol = "https:";
    target.port = "";

    const headers = new Headers(request.headers);
    headers.set("host", origin);
    headers.set("x-forwarded-host", incoming.host);
    headers.set("x-forwarded-proto", "https");
    headers.set("x-pmv2-subdomain", incoming.hostname.split(".")[0] || "");

    const response = await fetch(new Request(target.toString(), {
      method: request.method,
      headers,
      body: request.method === "GET" || request.method === "HEAD" ? undefined : request.body,
      redirect: "manual",
    }));

    const out = new Headers(response.headers);
    // Les redirections renvoyées par l'origine sont réécrites sur le sous-domaine.
    const location = out.get("location");
    if (location) {
      try {
        const loc = new URL(location, target);
        if (loc.hostname === origin) {
          loc.hostname = incoming.hostname;
          out.set("location", loc.toString());
        }
      } catch { /* en-tête location non absolu */ }
    }
    out.delete("content-encoding");
    out.delete("content-length");

    return new Response(response.body, { status: response.status, headers: out });
  },
};
