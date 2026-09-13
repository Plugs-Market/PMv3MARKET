/**
 * Appels Cloudflare (côté serveur uniquement) via la passerelle de connecteurs
 * Lovable. Aucune clé n'est exposée au navigateur.
 */

const GATEWAY_BASE = (process.env["CONNECTOR_GATEWAY_BASE_URL"] || "https://connector-gateway.lovable.dev").replace(/\/$/, "");
const CF_API = `${GATEWAY_BASE}/cloudflare/client/v4`;

function headers(): Record<string, string> {
  const lovableKey = process.env["LOVABLE_API_KEY"];
  const cfKey = process.env["CLOUDFLARE_API_KEY"];
  if (!lovableKey || !cfKey) throw new Error("Connexion Cloudflare indisponible");
  return {
    Authorization: `Bearer ${lovableKey}`,
    "X-Connection-Api-Key": cfKey,
    "Content-Type": "application/json",
  };
}

export function cloudflareConfigured(): boolean {
  return Boolean(process.env["LOVABLE_API_KEY"] && process.env["CLOUDFLARE_API_KEY"]);
}

async function cf<T = any>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${CF_API}${path}`, { ...init, headers: headers() });
  const text = await res.text();
  let json: any = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* réponse non JSON */ }
  if (!res.ok || (json && json.success === false)) {
    const msg = json?.errors?.[0]?.message || text || `Erreur Cloudflare ${res.status}`;
    throw new Error(`Cloudflare [${res.status}] ${msg}`);
  }
  return json as T;
}

/** Domaine racine géré par Cloudflare (zone), déduit de l'hôte public. */
export function rootDomain(host: string): string {
  const clean = host.replace(/^https?:\/\//i, "").replace(/\/+$/, "").split(":")[0]!;
  const parts = clean.split(".").filter(Boolean);
  if (parts.length <= 2) return clean;
  return parts.slice(-2).join(".");
}

export async function findZone(domain: string): Promise<{ id: string; name: string } | null> {
  const json = await cf<{ result: Array<{ id: string; name: string }> }>(`/zones?name=${encodeURIComponent(domain)}`);
  const zone = json.result?.[0];
  return zone ? { id: zone.id, name: zone.name } : null;
}

export async function listDnsRecords(zoneId: string, name?: string) {
  const q = name ? `?name=${encodeURIComponent(name)}&per_page=100` : "?per_page=100";
  const json = await cf<{ result: any[] }>(`/zones/${zoneId}/dns_records${q}`);
  return json.result ?? [];
}

/** Crée (ou met à jour) l'enregistrement joker `*.domaine` proxifié. */
export async function ensureWildcardRecord(zoneId: string, domain: string, target: string) {
  const name = `*.${domain}`;
  const existing = (await listDnsRecords(zoneId, name))[0];
  const body = JSON.stringify({ type: "CNAME", name, content: target, proxied: true, ttl: 1 });
  if (existing) {
    if (existing.type === "CNAME" && existing.content === target && existing.proxied) {
      return { created: false, updated: false, record: existing };
    }
    const json = await cf<{ result: any }>(`/zones/${zoneId}/dns_records/${existing.id}`, { method: "PUT", body });
    return { created: false, updated: true, record: json.result };
  }
  const json = await cf<{ result: any }>(`/zones/${zoneId}/dns_records`, { method: "POST", body });
  return { created: true, updated: false, record: json.result };
}

export async function getWildcardRecord(zoneId: string, domain: string) {
  const rec = (await listDnsRecords(zoneId, `*.${domain}`))[0];
  return rec ?? null;
}
