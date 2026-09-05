import { supabaseAdmin } from "@/integrations/supabase/client.server";

export type CryptoCode = "btc" | "ltc" | "eth" | "ton";
export type CryptoEurRates = Partial<Record<CryptoCode, number>>;

const CRYPTO_CODES: CryptoCode[] = ["btc", "ltc", "eth", "ton"];
const CACHE_TTL_MS = 5 * 60 * 1000;

let cache: { at: number; rates: CryptoEurRates } | null = null;

async function fetchJson(url: string, timeoutMs = 6000): Promise<any | null> {
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { Accept: "application/json" },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

/** Taux EUR (1 unité crypto = X €) pour les méthodes crypto activées par l'admin. */
export async function getEnabledCryptoEurRates(): Promise<CryptoEurRates> {
  const now = Date.now();
  if (cache && now - cache.at < CACHE_TTL_MS) return cache.rates;

  const db = supabaseAdmin as any;
  const { data } = await db
    .from("payment_methods")
    .select("code")
    .eq("is_enabled", true);
  const enabled = new Set<string>((data ?? []).map((m: any) => String(m.code)));
  const wanted = CRYPTO_CODES.filter((c) => enabled.has(c));
  if (wanted.length === 0) return {};

  const { getCryptoEurRates } = await import("./crypto-rate-sources.server");
  const rates: CryptoEurRates = await getCryptoEurRates(wanted);

  // On ne met en cache que si tous les taux demandés sont résolus,
  // sinon on retentera au prochain appel (évite de figer un taux manquant 5 min).
  if (wanted.every((c) => (rates[c] ?? 0) > 0)) {
    cache = { at: now, rates };
  }
  return rates;
}
