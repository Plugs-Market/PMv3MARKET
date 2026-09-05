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

  const rates: CryptoEurRates = {};

  const cgIds: Partial<Record<CryptoCode, string>> = {
    btc: "bitcoin",
    ltc: "litecoin",
    eth: "ethereum",
  };
  const cgWanted = wanted.filter((c) => cgIds[c]);
  if (cgWanted.length > 0) {
    const ids = cgWanted.map((c) => cgIds[c]).join(",");
    const cg = await fetchJson(
      `https://api.coingecko.com/api/v3/simple/price?ids=${ids}&vs_currencies=eur`
    );
    for (const code of cgWanted) {
      const rate = Number(cg?.[cgIds[code]!]?.eur);
      if (rate > 0) rates[code] = rate;
    }
    // Secours BTC si CoinGecko ne répond pas
    if (cgWanted.includes("btc") && !rates.btc) {
      const bci = await fetchJson("https://blockchain.info/ticker");
      const rate = Number(bci?.EUR?.last);
      if (rate > 0) rates.btc = rate;
    }
    // Secours CoinPaprika pour tout code encore manquant (ETH, LTC, BTC)
    const cpIds: Partial<Record<CryptoCode, string>> = {
      btc: "btc-bitcoin",
      eth: "eth-ethereum",
      ltc: "ltc-litecoin",
    };
    const missing = cgWanted.filter((c) => !rates[c] && cpIds[c]);
    for (const code of missing) {
      const cp = await fetchJson(`https://api.coinpaprika.com/v1/tickers/${cpIds[code]}`);
      const rate = Number(cp?.quotes?.EUR?.price);
      if (rate > 0) rates[code] = rate;
    }
  }

  if (wanted.includes("ton")) {
    try {
      const { getTonEurRate } = await import("./ton-common.server");
      const rate = await getTonEurRate();
      if (rate > 0) rates.ton = rate;
    } catch {
      /* TON indisponible : on ignore */
    }
  }

  // On ne met en cache que si tous les taux demandés sont résolus,
  // sinon on retentera au prochain appel (évite de figer un taux manquant 5 min).
  if (wanted.every((c) => (rates[c] ?? 0) > 0)) {
    cache = { at: now, rates };
  }
  return rates;
}
