// Server-only. Ne jamais importer depuis un composant client.
// URL de base du panel de licences (surchargeable par secret LICENSE_PANEL_URL).
function normalizeUrl(u: string) {
  return u.trim().replace(/\/+$/, "");
}

export function licensePanelUrl(): string {
  return normalizeUrl(process.env["LICENSE_PANEL_URL"] || "https://licence.pmv2.fr");
}

/** Domaine historique, conservé comme repli le temps de la transition. */
export const LICENSE_PANEL_FALLBACK_URL = "https://pmv2key.lovable.app";

/** Hôtes autorisés à émettre des webhooks de licence. */
export const LICENSE_PANEL_ALLOWED_HOSTS = [
  "licence.pmv2.fr",
  "licence.pmv2.com",
  "pmv2key.lovable.app",
];

/** fetch avec repli automatique sur l'ancien domaine en cas d'erreur réseau/DNS. */
async function panelFetch(path: string, init: RequestInit): Promise<Response> {
  const bases = [licensePanelUrl()];
  if (!bases.includes(LICENSE_PANEL_FALLBACK_URL)) bases.push(LICENSE_PANEL_FALLBACK_URL);
  let lastError: unknown;
  for (const base of bases) {
    try {
      return await fetch(base + path, init);
    } catch (e) {
      lastError = e; // erreur réseau/DNS uniquement : on tente le domaine suivant
    }
  }
  throw lastError instanceof Error ? lastError : new Error("network_error");
}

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
    const res = await panelFetch("/api/public/license/status", {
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
    await panelFetch("/api/public/license/heartbeat", {
      method: "POST",
      headers: { authorization: "Bearer " + key, "content-type": "application/json" },
      body: JSON.stringify({
        version,
        domain,
        origin: domain ? "https://" + domain : undefined,
        bridge_version: bridgeVersion,
        bridge_capabilities: bridgeCapabilities,
        env_ok:
          !!process.env["SUPABASE_SERVICE_ROLE_KEY"] &&
          !!process.env["SUPABASE_URL"] &&
          !!process.env["SUPABASE_PUBLISHABLE_KEY"],
      }),
    });
    // 4.94.6 — après publication, chaque heartbeat fiable reprend au plus un
    // fichier du schéma. PMV2 KEY peut poursuivre les lots suivants ; la
    // vitrine n'a plus besoin d'une intervention SQL manuelle.
    // 4.110.2 — sans Google Drive, les sauvegardes locales sont coupées (PMV2 KEY les gère).
    await (await import("./backup/backup.server")).disableLocalBackupIfNoDrive().catch(() => null);
    // 4.111.0 — rattrapage progressif du cache des images (quelques fichiers par signal).
    await (await import("./media-cache-fix.server")).fixMediaCache({ maxFiles: 10 }).catch(() => null);
    const { ensureKitSchema } = await import("./kit-schema-install.server");
    const st = await ensureKitSchema({ missingOnly: true, maxFiles: 1 }).catch((error) => {
      console.error("[kit schéma] reprise automatique impossible", {
        reason: error instanceof Error ? error.message : "unknown_error",
      });
      return null;
    });
    // 4.109.0 — puis un élément de structure manquant (table/colonne) par signal.
    if (st && st.missing.length === 0) {
      const { repairKitSchema } = await import("./kit-schema-audit.server");
      await repairKitSchema({ maxItems: 1 }).catch(() => null);
    }
  } catch {
    /* silencieux */
  }
}
