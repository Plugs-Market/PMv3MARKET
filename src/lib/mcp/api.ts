// Helper partagé : appelle les Edge Functions publiques de la boutique.
// Aucune lecture d'env au niveau module (import-safe pour le build + cold start).

type RuntimeGlobals = typeof globalThis & {
  Deno?: { env?: { get?: (name: string) => string | undefined } };
  process?: { env?: Record<string, string | undefined> };
};

function runtimeEnv(name: string): string | undefined {
  const runtime = globalThis as RuntimeGlobals;
  return runtime.Deno?.env?.get?.(name) ?? runtime.process?.env?.[name];
}

function configuredEnv(names: readonly string[]): string | undefined {
  for (const name of names) {
    const value = runtimeEnv(name)?.trim();
    if (value) return value;
  }
  return undefined;
}

function projectUrl(): string {
  const url = configuredEnv(["SUPABASE_URL", "VITE_SUPABASE_URL"]);
  if (!url) throw new Error("SUPABASE_URL est requis");
  return url.replace(/\/+$/, "");
}

function publishableKey(): string {
  const direct = configuredEnv(["SUPABASE_PUBLISHABLE_KEY", "VITE_SUPABASE_PUBLISHABLE_KEY"]);
  if (direct) return direct;
  const keyset = runtimeEnv("SUPABASE_PUBLISHABLE_KEYS");
  if (keyset) {
    try {
      const parsed: unknown = JSON.parse(keyset);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const keys = parsed as Record<string, unknown>;
        const key = [keys.default, ...Object.values(keys)]
          .find((v): v is string => typeof v === "string" && v.trim().startsWith("sb_publishable_"))
          ?.trim();
        if (key) return key;
      }
    } catch {
      // dictionnaire malformé : on tente les noms historiques
    }
  }
  const legacy = configuredEnv(["SUPABASE_ANON_KEY", "VITE_SUPABASE_ANON_KEY"]);
  if (legacy) return legacy;
  throw new Error("Clé publique Supabase introuvable");
}

/** Appelle une Edge Function publique et renvoie son JSON. */
export async function callFunction<T = any>(
  name: string,
  body: Record<string, unknown>,
): Promise<T> {
  const key = publishableKey();
  const res = await fetch(`${projectUrl()}/functions/v1/${name}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: key,
      Authorization: `Bearer ${key}`,
    },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    throw new Error(`Réponse invalide de ${name} [${res.status}]`);
  }
  if (!res.ok || json?.error) {
    throw new Error(json?.error || `Échec de ${name} [${res.status}]`);
  }
  return json as T;
}

export function textResult(payload: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(payload, null, 2) }],
    structuredContent: payload as Record<string, unknown>,
  };
}

/**
 * Construit les identifiants admin envoyés à `mcp-admin`.
 * Deux modes acceptés : OAuth 2.1 (jeton vérifié du serveur MCP) ou clé d'API MCP.
 */
export function adminAuth(adminKey: unknown, ctx: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (typeof adminKey === "string" && adminKey.trim()) out.api_key = adminKey.trim();
  const getToken = (ctx as { getToken?: () => string | null | undefined })?.getToken;
  const token = typeof getToken === "function" ? getToken.call(ctx) : undefined;
  if (typeof token === "string" && token) out.oauth_token = token;
  return out;
}
