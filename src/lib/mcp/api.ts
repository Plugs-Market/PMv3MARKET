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
  const internal = runtimeEnv("MCP_INTERNAL_SECRET")?.trim();
  const res = await fetch(`${projectUrl()}/functions/v1/${name}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: key,
      Authorization: `Bearer ${key}`,
      ...(internal ? { "x-mcp-internal": internal } : {}),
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
 * Identifiants admin envoyés à `mcp-admin` : uniquement le jeton OAuth 2.1
 * vérifié par le serveur MCP. Aucune clé d'API n'est acceptée.
 */
export function oauthAuth(ctx: unknown): Record<string, string> {
  const getToken = (ctx as { getToken?: () => string | null | undefined })?.getToken;
  const token = typeof getToken === "function" ? getToken.call(ctx) : undefined;
  if (typeof token !== "string" || !token) {
    throw new Error(
      "Authentification OAuth 2.1 requise : reconnectez le connecteur MCP avec un compte administrateur autorisé.",
    );
  }
  return { oauth_token: token };
}
