// Port TanStack Start des garde-fous revendeur (anti-XSS, anti-SSRF, rate limit).
// Équivalent de `supabase/functions/_shared/reseller-guard.ts` ; la résolution DNS
// best-effort de Deno n'existe pas sur le runtime serveur, elle est donc omise.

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

/** Nettoie une chaîne reçue d'une autre boutique avant stockage. */
export function cleanText(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  let v = value.normalize("NFKC").replace(CONTROL_CHARS, "");
  v = v.replace(/<[^>]*>/g, " ");
  v = v.replace(/[<>]/g, " ");
  v = v.replace(/\b(javascript|vbscript|data)\s*:/gi, "$1_");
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

/** Statut / libellé court, alphanumérique + tirets/espaces. */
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
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 192 && b === 0) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a >= 224) return true;
  return false;
}

function isBlockedIPv6(host: string): boolean {
  const h = host.replace(/^\[|\]$/g, "").toLowerCase();
  if (!h.includes(":")) return false;
  if (h === "::" || h === "::1") return true;
  if (h.startsWith("fe80") || h.startsWith("fc") || h.startsWith("fd")) return true;
  if (h.startsWith("::ffff:")) return isBlockedIPv4(h.split(":").pop() || "");
  return false;
}

export type UrlCheck = { ok: true; url: string } | { ok: false; reason: string };

/**
 * Valide une URL sortante avant tout fetch serveur :
 * HTTPS obligatoire, pas d'identifiants embarqués, pas de port exotique,
 * pas d'hôte interne / loopback / lien-local / métadonnées cloud.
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
  if (!host.includes(".") && !host.includes(":")) {
    return { ok: false, reason: "Hôte interne interdit" };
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
    // `redirect: "error"` n'est pas supporté par le runtime edge (Workers) :
    // on utilise "manual" puis on refuse explicitement toute redirection.
    const res = await fetch(check.url, { ...rest, redirect: "manual", signal: ctrl.signal });
    if (res.status >= 300 && res.status < 400) {
      throw new Error("Destination refusée : redirection interdite");
    }
    return res;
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
    console.error("[reseller-guard] rate limit indisponible", (_e as Error)?.message);
    return true;
  }
}

export function clientIp(req: Request): string {
  return (
    (req.headers.get("x-forwarded-for") || "").split(",")[0]!.trim() ||
    req.headers.get("cf-connecting-ip") ||
    "unknown"
  );
}

/* --------------------------------------- résolution d'endpoint de marque */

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
      const target = typeof (data as any)?.endpoint === "string" ? String((data as any).endpoint).trim() : "";
      if (!target) continue;
      const check = await checkOutboundUrl(target);
      if (!check.ok) continue;
      _endpointCache.set(url, { url: check.url, exp: Date.now() + 10 * 60_000 });
      return check.url;
    } catch { /* on tente le chemin suivant */ }
  }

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
