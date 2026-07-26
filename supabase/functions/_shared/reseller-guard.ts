// Garde-fous de sécurité partagés par toute la surface API revendeur
// (reseller-api, reseller-tracking-callback, admin-reseller, admin-reseller-import,
//  reseller-payout, _shared/reseller-forward).
//
// Objectifs :
//   1. Empêcher toute injection de contenu (XSS stocké) entre boutiques.
//   2. Empêcher le SSRF via une URL de rappel / base_url contrôlée par un tiers.
//   3. Comparaisons de secrets en temps constant.
//   4. Limitation de débit (anti brute-force / abus) sur les endpoints publics.

/* ------------------------------------------------------- secrets compare */

export function timingSafeEqualStr(a: string, b: string): boolean {
  const sa = String(a ?? "");
  const sb = String(b ?? "");
  if (sa.length !== sb.length) return false;
  let diff = 0;
  for (let i = 0; i < sa.length; i++) diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
  return diff === 0;
}

/* --------------------------------------------------- texte entrant (XSS) */

const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200F\u2028\u2029\uFEFF]/g;

/**
 * Nettoie une chaîne reçue d'une autre boutique avant stockage :
 *   - supprime les caractères de contrôle / invisibles / bidi
 *   - neutralise toute balise HTML et les entités d'échappement
 *   - neutralise les schémas dangereux (javascript:, data:, vbscript:)
 *   - normalise les espaces et applique une longueur maximale
 * Retourne null si la valeur est vide après nettoyage.
 */
export function cleanText(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  let v = value.normalize("NFKC").replace(CONTROL_CHARS, "");
  // Balises HTML / XML → retirées complètement (pas d'échappement partiel).
  v = v.replace(/<[^>]*>/g, " ");
  v = v.replace(/[<>]/g, " ");
  // Schémas exécutables dans un éventuel rendu futur.
  v = v.replace(/\b(javascript|vbscript|data)\s*:/gi, "$1_");
  // Handlers inline éventuellement collés dans du texte.
  v = v.replace(/\bon[a-z]{3,20}\s*=/gi, "_");
  v = v.replace(/[ \t]{2,}/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  if (!v) return null;
  return v.slice(0, max);
}

/** Identifiant/référence : caractères sûrs uniquement. */
export function cleanRef(value: unknown, max = 120): string | null {
  if (typeof value !== "string") return null;
  const v = value.trim().replace(/[^A-Za-z0-9._:@#/\- ]/g, "").trim();
  return v ? v.slice(0, max) : null;
}

/** Statut / libellé court en minuscules, alphanumérique + tirets/espaces. */
export function cleanStatus(value: unknown, max = 32): string | null {
  if (typeof value !== "string") return null;
  const v = value.trim().replace(/[^\p{L}\p{N} _-]/gu, "").trim();
  return v ? v.slice(0, max) : null;
}

/* --------------------------------------------------------- SSRF outbound */

const BLOCKED_HOST_SUFFIXES = [
  "localhost",
  ".localhost",
  ".local",
  ".internal",
  ".intranet",
  ".home.arpa",
  ".cluster.local",
];

function isBlockedIPv4(host: string): boolean {
  const m = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  if ([a, Number(m[2]), Number(m[3]), Number(m[4])].some((n) => n > 255)) return true;
  if (a === 0 || a === 10 || a === 127) return true;            // this/private/loopback
  if (a === 100 && b >= 64 && b <= 127) return true;            // CGNAT
  if (a === 169 && b === 254) return true;                      // link-local + metadata
  if (a === 172 && b >= 16 && b <= 31) return true;             // private
  if (a === 192 && b === 168) return true;                      // private
  if (a === 192 && b === 0) return true;                        // IETF protocol
  if (a === 198 && (b === 18 || b === 19)) return true;         // benchmark
  if (a >= 224) return true;                                    // multicast + reserved
  return false;
}

function isBlockedIPv6(host: string): boolean {
  const h = host.replace(/^\[|\]$/g, "").toLowerCase();
  if (!h.includes(":")) return false;
  if (h === "::" || h === "::1") return true;
  if (h.startsWith("fe80") || h.startsWith("fc") || h.startsWith("fd")) return true; // link-local / ULA
  if (h.startsWith("::ffff:")) return isBlockedIPv4(h.split(":").pop() || "");
  return false;
}

export type UrlCheck = { ok: true; url: string } | { ok: false; reason: string };

/**
 * Valide une URL sortante avant tout fetch serveur :
 * HTTPS obligatoire, pas d'identifiants embarqués, pas de port exotique,
 * pas d'hôte interne / loopback / lien-local / métadonnées cloud.
 * Une résolution DNS best-effort bloque aussi les domaines qui pointent
 * vers une plage privée (protection anti DNS-rebinding basique).
 */
export async function checkOutboundUrl(raw: unknown, opts: { maxLength?: number } = {}): Promise<UrlCheck> {
  const maxLength = opts.maxLength ?? 500;
  if (typeof raw !== "string" || !raw.trim()) return { ok: false, reason: "URL manquante" };
  const value = raw.trim();
  if (value.length > maxLength) return { ok: false, reason: "URL trop longue" };

  let u: URL;
  try {
    u = new URL(value);
  } catch {
    return { ok: false, reason: "URL invalide" };
  }

  if (u.protocol !== "https:") return { ok: false, reason: "HTTPS obligatoire" };
  if (u.username || u.password) return { ok: false, reason: "Identifiants interdits dans l'URL" };
  if (u.port && u.port !== "443") return { ok: false, reason: "Port non autorisé" };

  const host = u.hostname.toLowerCase().replace(/\.$/, "");
  if (!host) return { ok: false, reason: "Hôte manquant" };
  if (BLOCKED_HOST_SUFFIXES.some((s) => host === s.replace(/^\./, "") || host.endsWith(s))) {
    return { ok: false, reason: "Hôte interne interdit" };
  }
  if (isBlockedIPv4(host) || isBlockedIPv6(host)) {
    return { ok: false, reason: "Adresse IP interne interdite" };
  }
  // Un hôte sans point (nom de service interne) est refusé.
  if (!host.includes(".") && !host.includes(":")) {
    return { ok: false, reason: "Hôte interne interdit" };
  }

  // Résolution DNS best-effort (peut échouer sans permission : non bloquant).
  if (!/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
    try {
      const records = await Promise.race([
        Deno.resolveDns(host, "A").catch(() => [] as string[]),
        new Promise<string[]>((r) => setTimeout(() => r([]), 2500)),
      ]);
      if (records.some((ip) => isBlockedIPv4(ip))) {
        return { ok: false, reason: "Le domaine pointe vers une adresse interne" };
      }
    } catch { /* best-effort */ }
  }

  return { ok: true, url: u.toString().slice(0, maxLength) };
}

/** Fetch sortant durci : URL validée, pas de redirection suivie, timeout. */
export async function safeFetch(
  url: string,
  init: RequestInit & { timeoutMs?: number } = {},
): Promise<Response> {
  const check = await checkOutboundUrl(url);
  if (!check.ok) throw new Error(`Destination refusée : ${check.reason}`);
  const { timeoutMs = 15000, ...rest } = init;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(check.url, { ...rest, redirect: "error", signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

/* ------------------------------------------------------------ rate limit */

export async function checkRateLimit(
  supabase: any,
  key: string,
  limit: number,
  windowSeconds: number,
): Promise<boolean> {
  try {
    const cutoff = new Date(Date.now() - windowSeconds * 1000).toISOString();
    const scopedKey = key.slice(0, 200);
    const { data: row } = await supabase
      .from("rate_limits")
      .select("id, attempts, window_start")
      .eq("key", scopedKey)
      .gte("window_start", cutoff)
      .order("window_start", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!row) {
      await supabase.from("rate_limits").insert({ key: scopedKey, attempts: 1 });
      // purge opportuniste des vieilles fenêtres
      supabase
        .from("rate_limits")
        .delete()
        .eq("key", scopedKey)
        .lt("window_start", cutoff)
        .then(() => {}, () => {});
      return true;
    }

    if ((row.attempts ?? 0) >= limit) return false;
    await supabase
      .from("rate_limits")
      .update({ attempts: (row.attempts ?? 0) + 1 })
      .eq("id", row.id);
    return true;
  } catch (_e) {
    // En cas d'incident sur la table, on n'ouvre pas la porte en grand :
    // on laisse passer (disponibilité) mais on trace.
    console.error("[reseller-guard] rate limit indisponible", (_e as Error)?.message);
    return true;
  }
}

export function clientIp(req: Request): string {
  return (
    (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() ||
    req.headers.get("cf-connecting-ip") ||
    "unknown"
  );
}

/* --------------------------------------- résolution d'endpoint de marque */

// Une boutique peut publier son API revendeur derrière son propre domaine
// (ex: https://v2.plugs-market.fr/functions/v1/reseller-api). Ce domaine sert
// le site statique et ne route pas /functions/v1 vers le backend : on résout
// donc l'URL technique réelle via un fichier de découverte publié par la
// boutique (/.well-known/reseller-api.json ou /reseller-api.json).
const _endpointCache = new Map<string, { url: string; exp: number }>();

function isDirectBackendHost(host: string): boolean {
  return /\.supabase\.co$/i.test(host) || /\.supabase\.in$/i.test(host);
}

export async function resolveResellerEndpoint(rawUrl: string): Promise<string> {
  const url = String(rawUrl || "").trim();
  let origin = "";
  try {
    const u = new URL(url);
    if (isDirectBackendHost(u.hostname)) return url;
    origin = u.origin;
  } catch {
    return url;
  }

  const cached = _endpointCache.get(url);
  if (cached && cached.exp > Date.now()) return cached.url;

  for (const path of ["/.well-known/reseller-api.json", "/reseller-api.json"]) {
    try {
      const res = await safeFetch(`${origin}${path}`, { method: "GET", timeoutMs: 8000 });
      if (!res.ok) continue;
      const data = await res.json().catch(() => null);
      const target = typeof data?.endpoint === "string" ? data.endpoint.trim() : "";
      if (!target) continue;
      const check = await checkOutboundUrl(target);
      if (!check.ok) continue;
      _endpointCache.set(url, { url: check.url, exp: Date.now() + 10 * 60_000 });
      return check.url;
    } catch { /* on tente le chemin suivant */ }
  }

  // Aucune découverte : on garde l'URL fournie (elle peut être proxifiée).
  _endpointCache.set(url, { url, exp: Date.now() + 60_000 });
  return url;
}

/** Fetch vers une boutique revendeur : résout l'endpoint de marque puis appelle. */
export async function resellerFetch(
  baseUrl: string,
  init: RequestInit & { timeoutMs?: number } = {},
): Promise<Response> {
  return safeFetch(await resolveResellerEndpoint(baseUrl), init);
}
