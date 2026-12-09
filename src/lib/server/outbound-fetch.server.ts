// Appels HTTP sortants durcis (anti-SSRF) : HTTPS seul, aucun hôte interne,
// aucune redirection suivie, délai maximal. Utilisé par les webhooks des plugins.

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
