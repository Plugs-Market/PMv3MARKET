// Shared helper to read/write third-party API tokens from the `api_credentials` table.
// Tokens are stored AES-256-GCM encrypted using the same scheme as _shared/aes.ts.
// On first access, if the row is missing but an env var fallback exists, the env value
// is auto-imported into the DB (encrypted) — so no manual reconfiguration is required
// after migrating from Supabase secrets.

import { createClient, SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { encryptAES, decryptAES } from "./aes.ts";

export type ApiProvider = "bitrefill" | "kinguin" | "cbdeau";

const ENV_FALLBACK: Record<ApiProvider, string> = {
  bitrefill: "BITREFILL_API_KEY",
  kinguin: "KINGUIN_API_KEY",
  cbdeau: "CBDEAU_API_KEY",
};

const CACHE_TTL_MS = 60_000;
const _cache = new Map<ApiProvider, { token: string | null; at: number }>();

let _sbCached: SupabaseClient | null = null;
function sb(): SupabaseClient {
  if (_sbCached) return _sbCached;
  _sbCached = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );
  return _sbCached;
}

/** Returns the decrypted token for a provider, or null if none configured. */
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

  // Fallback to env var + auto-import on first use
  if (!token) {
    const envName = ENV_FALLBACK[provider];
    const envVal = envName ? Deno.env.get(envName) : null;
    if (envVal) {
      token = envVal;
      // Fire-and-forget auto-import (don't block request)
      autoImportFromEnv(provider, envVal).catch((e) =>
        console.error(`[api-credentials] auto-import failed for ${provider}`, e),
      );
    }
  }

  _cache.set(provider, { token, at: Date.now() });
  return token;
}

/** Stores a token (encrypted) for a provider. Pass null to delete it. */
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
  await sb().from("api_credentials").upsert({
    provider,
    token_encrypted: enc,
    last_imported_from_env: true,
    updated_at: new Date().toISOString(),
  }, { onConflict: "provider", ignoreDuplicates: true });
}

/** Returns metadata (without exposing the token) for all known providers. */
export async function listApiCredentials(): Promise<
  Array<{
    provider: ApiProvider;
    configured: boolean;
    source: "db" | "env" | "none";
    masked: string | null;
    last_imported_from_env: boolean;
    updated_at: string | null;
  }>
> {
  const { data } = await sb()
    .from("api_credentials")
    .select("provider, token_encrypted, last_imported_from_env, updated_at");
  const byProvider = new Map<string, any>();
  for (const row of data || []) byProvider.set(row.provider, row);

  const out = [];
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
      const envName = ENV_FALLBACK[provider];
      const envVal = envName ? Deno.env.get(envName) : null;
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

/** Import all env-fallback tokens into the DB right now. */
export async function importAllFromEnv(): Promise<Record<string, boolean>> {
  const result: Record<string, boolean> = {};
  for (const provider of Object.keys(ENV_FALLBACK) as ApiProvider[]) {
    const envName = ENV_FALLBACK[provider];
    const envVal = envName ? Deno.env.get(envName) : null;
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
