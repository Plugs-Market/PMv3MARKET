/**
 * Lecture/écriture des tokens API tiers stockés chiffrés dans `api_credentials`.
 * Portage fidèle de `supabase/functions/_shared/api-credentials.ts`.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { encryptAES, decryptAES } from "@/lib/crypto/aes.server";

export type ApiProvider = "bitrefill" | "kinguin" | "cbdeau";

const ENV_FALLBACK: Record<ApiProvider, string> = {
  bitrefill: "BITREFILL_API_KEY",
  kinguin: "KINGUIN_API_KEY",
  cbdeau: "CBDEAU_API_KEY",
};

const CACHE_TTL_MS = 60_000;
const _cache = new Map<ApiProvider, { token: string | null; at: number }>();

function sb() {
  return supabaseAdmin as any;
}

function envVar(name: string): string | null {
  return process.env[name] ?? null;
}

/** Token déchiffré d'un provider, ou null. */
export async function getApiToken(provider: ApiProvider): Promise<string | null> {
  const cached = _cache.get(provider);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.token;

  let token: string | null = null;
  try {
    const { data } = await sb()
      .from("api_credentials")
      .select("token_encrypted")
      .eq("provider", provider)
      .maybeSingle();
    if (data?.token_encrypted) {
      try {
        token = await decryptAES(data.token_encrypted);
      } catch (e) {
        console.error(`[api-credentials] decrypt failed for ${provider}`, e);
      }
    }
  } catch (e) {
    console.error(`[api-credentials] db read failed for ${provider}`, e);
  }

  if (!token) {
    const envVal = envVar(ENV_FALLBACK[provider]);
    if (envVal) {
      token = envVal;
      autoImportFromEnv(provider, envVal).catch((e) =>
        console.error(`[api-credentials] auto-import failed for ${provider}`, e),
      );
    }
  }

  _cache.set(provider, { token, at: Date.now() });
  return token;
}

/** Enregistre (chiffré) un token. `null` supprime la ligne. */
export async function setApiToken(
  provider: ApiProvider,
  token: string | null,
  updatedBy?: string | null,
): Promise<void> {
  if (!token) {
    await sb().from("api_credentials").delete().eq("provider", provider);
  } else {
    const enc = await encryptAES(token);
    await sb().from("api_credentials").upsert({
      provider,
      token_encrypted: enc,
      last_imported_from_env: false,
      updated_by: updatedBy ?? null,
      updated_at: new Date().toISOString(),
    });
  }
  _cache.delete(provider);
}

async function autoImportFromEnv(provider: ApiProvider, envVal: string): Promise<void> {
  const enc = await encryptAES(envVal);
  await sb().from("api_credentials").upsert(
    {
      provider,
      token_encrypted: enc,
      last_imported_from_env: true,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "provider", ignoreDuplicates: true },
  );
}

export interface ApiCredentialInfo {
  provider: ApiProvider;
  configured: boolean;
  source: "db" | "env" | "none";
  masked: string | null;
  last_imported_from_env: boolean;
  updated_at: string | null;
}

/** Métadonnées (sans exposer le token) pour tous les providers connus. */
export async function listApiCredentials(): Promise<ApiCredentialInfo[]> {
  const { data } = await sb()
    .from("api_credentials")
    .select("provider, token_encrypted, last_imported_from_env, updated_at");
  const byProvider = new Map<string, any>();
  for (const row of data || []) byProvider.set(row.provider, row);

  const out: ApiCredentialInfo[] = [];
  for (const provider of Object.keys(ENV_FALLBACK) as ApiProvider[]) {
    const row = byProvider.get(provider);
    let token: string | null = null;
    let source: "db" | "env" | "none" = "none";
    if (row?.token_encrypted) {
      try {
        token = await decryptAES(row.token_encrypted);
        source = "db";
      } catch (e) {
        console.error("[api-credentials] decrypt list", provider, e);
      }
    }
    if (!token) {
      const envVal = envVar(ENV_FALLBACK[provider]);
      if (envVal) {
        token = envVal;
        source = "env";
      }
    }
    out.push({
      provider,
      configured: !!token,
      source,
      masked: token ? maskToken(token) : null,
      last_imported_from_env: !!row?.last_imported_from_env,
      updated_at: row?.updated_at ?? null,
    });
  }
  return out;
}

/** Importe immédiatement en base tous les tokens présents en variables d'env. */
export async function importAllFromEnv(): Promise<Record<string, boolean>> {
  const result: Record<string, boolean> = {};
  for (const provider of Object.keys(ENV_FALLBACK) as ApiProvider[]) {
    const envVal = envVar(ENV_FALLBACK[provider]);
    if (envVal) {
      await autoImportFromEnv(provider, envVal);
      _cache.delete(provider);
      result[provider] = true;
    } else {
      result[provider] = false;
    }
  }
  return result;
}

function maskToken(t: string): string {
  if (t.length <= 8) return "•".repeat(t.length);
  return t.slice(0, 4) + "…" + t.slice(-4);
}
