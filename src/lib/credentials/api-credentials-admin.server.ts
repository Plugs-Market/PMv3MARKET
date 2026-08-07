/**
 * Gestion des identifiants API tiers (portage de l'edge function `admin-api-credentials`).
 */
import { requireAdmin } from "@/lib/server/session.server";
import {
  ApiProvider,
  getApiToken,
  importAllFromEnv,
  listApiCredentials,
  setApiToken,
} from "@/lib/server/api-credentials.server";

const VALID_PROVIDERS: ApiProvider[] = ["bitrefill", "kinguin", "cbdeau"];

async function testConnection(
  provider: ApiProvider,
): Promise<{ ok: boolean; status?: number; message?: string }> {
  const key = await getApiToken(provider);
  if (!key) return { ok: false, message: "Aucun token configuré" };

  try {
    if (provider === "bitrefill") {
      const auth =
        key.includes(":") && !key.startsWith("sk_") ? "Basic " + btoa(key) : `Bearer ${key}`;
      const res = await fetch("https://api.bitrefill.com/v2/ping", {
        headers: { Authorization: auth },
      });
      return { ok: res.ok, status: res.status };
    }
    if (provider === "kinguin") {
      const res = await fetch("https://gateway.kinguin.net/esa/api/v1/products?limit=1", {
        headers: { "X-Api-Key": key },
      });
      return { ok: res.ok, status: res.status };
    }
    if (provider === "cbdeau") {
      const url = `https://www.cbdeau.fr/api-pro/feed.xml?key=${encodeURIComponent(key)}`;
      const res = await fetch(url);
      if (!res.ok) return { ok: false, status: res.status };
      const xml = await res.text();
      const ok = xml.includes("<lestock>") || xml.includes("<products>");
      return { ok, message: ok ? undefined : "Flux XML invalide" };
    }
    return { ok: false, message: "Provider inconnu" };
  } catch (e: any) {
    return { ok: false, message: e?.message || "Erreur réseau" };
  }
}

export async function handleApiCredentials(body: Record<string, any>) {
  const admin = await requireAdmin(body?.session_token);
  const action = String(body?.action || "");

  if (action === "list") {
    return { success: true, items: await listApiCredentials() };
  }

  if (action === "import_from_env") {
    const imported = await importAllFromEnv();
    return { success: true, imported, items: await listApiCredentials() };
  }

  if (action === "set") {
    const provider = String(body.provider || "").toLowerCase() as ApiProvider;
    if (!VALID_PROVIDERS.includes(provider)) throw new Error("Provider invalide");
    const raw = body.token;
    const token = typeof raw === "string" ? raw.trim() : null;
    if (token && token.length > 4096) throw new Error("Token trop long");
    await setApiToken(provider, token && token.length > 0 ? token : null, admin.id);
    return { success: true, items: await listApiCredentials() };
  }

  if (action === "test_connection") {
    const provider = String(body.provider || "").toLowerCase() as ApiProvider;
    if (!VALID_PROVIDERS.includes(provider)) throw new Error("Provider invalide");
    const result = await testConnection(provider);
    return { success: true, provider, ...result };
  }

  throw new Error("Action inconnue");
}
