// Server-only. Ne jamais importer depuis un composant client.
const PANEL_URL = "https://key.plugs-market.fr";

export type LicenseStatus = {
  app: { id: string; name: string; plan: string };
  status: "active" | "suspended" | "expired";
  blocked: boolean;
  expires_at: string | null;
  announcements: { id: string; title: string; body: string; level: string }[];
  checked_at: string;
};

type Cached = { value: LicenseStatus; at: number };
let cache: Cached | null = null;
const TTL_MS = 60_000;

export function invalidateLicenseCache() {
  cache = null;
}

async function fetchFresh(): Promise<LicenseStatus | { error: string }> {
  const key = process.env["LICENSE_API_KEY"];
  if (!key) return { error: "missing_license_api_key" };
  try {
    const res = await fetch(PANEL_URL + "/api/public/license/status", {
      method: "GET",
      headers: { authorization: "Bearer " + key },
    });
    if (!res.ok) return { error: "license_http_" + res.status };
    const value = (await res.json()) as LicenseStatus;
    cache = { value, at: Date.now() };
    return value;
  } catch (e) {
    return { error: e instanceof Error ? e.message : "network_error" };
  }
}

/** Statut de licence, avec cache 60 s. */
export async function fetchLicense(): Promise<LicenseStatus | { error: string }> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.value;
  const fresh = await fetchFresh();
  // Panne réseau : on retombe sur le dernier statut connu (qui peut être "bloqué").
  if ("error" in fresh && cache) return cache.value;
  return fresh;
}

/**
 * Garde serveur. À appeler EN PREMIER dans chaque server function d'administration
 * (création, modification, suppression, réglages, exports...).
 * Fail-open sur panne réseau uniquement si aucun statut bloqué n'est connu.
 */
export async function assertLicenseActive(): Promise<void> {
  const lic = await fetchLicense();
  if ("error" in lic) return; // panel injoignable et aucun statut connu : on laisse passer
  if (lic.blocked) {
    throw new Error(
      lic.status === "expired"
        ? "Licence expirée : les fonctions d'administration sont désactivées."
        : "Licence suspendue : les fonctions d'administration sont désactivées.",
    );
  }
}

export async function sendHeartbeat(version: string, domain?: string) {
  const key = process.env["LICENSE_API_KEY"];
  if (!key) return;
  // Capacités du pont : toujours lues depuis le registre, jamais écrites en dur.
  let bridgeCapabilities: readonly string[] = [];
  let bridgeVersion = "0.0.0";
  try {
    const mod = await import("./panel-bridge-actions.server");
    bridgeCapabilities = mod.BRIDGE_CAPABILITIES;
    bridgeVersion = mod.BRIDGE_KIT_VERSION;
  } catch {
    bridgeCapabilities = [];
  }
  try {
    await fetch(PANEL_URL + "/api/public/license/heartbeat", {
      method: "POST",
      headers: { authorization: "Bearer " + key, "content-type": "application/json" },
      body: JSON.stringify({
        version,
        domain,
        origin: domain ? "https://" + domain : undefined,
        bridge_version: bridgeVersion,
        bridge_capabilities: bridgeCapabilities,
      }),
    });
  } catch {
    /* silencieux */
  }
}
