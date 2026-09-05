/**
 * Source unique et robuste des cours crypto/EUR (serveur uniquement).
 *
 * Certaines API publiques (CoinGecko, CoinPaprika) limitent ou bloquent les IP
 * de datacenter : dépendre d'une seule source cassait la création de facture
 * LTC/ETH. On interroge donc plusieurs fournisseurs en cascade, avec un délai
 * d'attente court par appel, et on met le résultat en cache 60 s.
 */

export type CryptoRateCode = "btc" | "ltc" | "eth" | "ton";

const CACHE_TTL_MS = 60 * 1000;
const rateCache = new Map<CryptoRateCode, { at: number; rate: number }>();

async function fetchJson(url: string, timeoutMs = 5000): Promise<any | null> {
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

const KRAKEN_PAIRS: Record<CryptoRateCode, string> = {
  btc: "XBTEUR",
  eth: "ETHEUR",
  ltc: "LTCEUR",
  ton: "TONEUR",
};

const COINBASE_SYMBOLS: Record<CryptoRateCode, string> = {
  btc: "BTC",
  eth: "ETH",
  ltc: "LTC",
  ton: "TON",
};

const COINGECKO_IDS: Record<CryptoRateCode, string> = {
  btc: "bitcoin",
  eth: "ethereum",
  ltc: "litecoin",
  ton: "the-open-network",
};

const COINPAPRIKA_IDS: Record<CryptoRateCode, string> = {
  btc: "btc-bitcoin",
  eth: "eth-ethereum",
  ltc: "ltc-litecoin",
  ton: "toncoin-the-open-network",
};

const BINANCE_SYMBOLS: Record<CryptoRateCode, string> = {
  btc: "BTCUSDT",
  eth: "ETHUSDT",
  ltc: "LTCUSDT",
  ton: "TONUSDT",
};

type Source = { name: string; run: () => Promise<number> };

function sourcesFor(code: CryptoRateCode): Source[] {
  const sources: Source[] = [
    {
      name: "kraken",
      run: async () => {
        const j = await fetchJson(`https://api.kraken.com/0/public/Ticker?pair=${KRAKEN_PAIRS[code]}`);
        const first = j?.result ? Object.values<any>(j.result)[0] : null;
        return Number(first?.c?.[0]) || 0;
      },
    },
    {
      name: "coinbase",
      run: async () => {
        const j = await fetchJson(`https://api.coinbase.com/v2/prices/${COINBASE_SYMBOLS[code]}-EUR/spot`);
        return Number(j?.data?.amount) || 0;
      },
    },
    {
      name: "coingecko",
      run: async () => {
        const j = await fetchJson(
          `https://api.coingecko.com/api/v3/simple/price?ids=${COINGECKO_IDS[code]}&vs_currencies=eur`,
        );
        return Number(j?.[COINGECKO_IDS[code]]?.eur) || 0;
      },
    },
    {
      name: "coinpaprika",
      run: async () => {
        const j = await fetchJson(`https://api.coinpaprika.com/v1/tickers/${COINPAPRIKA_IDS[code]}?quotes=EUR`);
        return Number(j?.quotes?.EUR?.price) || 0;
      },
    },
    {
      name: "binance+frankfurter",
      run: async () => {
        const [b, fx] = await Promise.all([
          fetchJson(`https://api.binance.com/api/v3/ticker/price?symbol=${BINANCE_SYMBOLS[code]}`),
          fetchJson("https://api.frankfurter.app/latest?from=USD&to=EUR"),
        ]);
        const usd = Number(b?.price);
        const eurPerUsd = Number(fx?.rates?.EUR);
        return usd > 0 && eurPerUsd > 0 ? usd * eurPerUsd : 0;
      },
    },
  ];

  if (code === "btc") {
    sources.push({
      name: "blockchain.info",
      run: async () => {
        const j = await fetchJson("https://blockchain.info/ticker");
        return Number(j?.EUR?.last) || 0;
      },
    });
  }

  return sources;
}

/** Cours EUR d'une crypto (1 unité = X €). Renvoie 0 si aucune source ne répond. */
export async function getCryptoEurRate(code: CryptoRateCode): Promise<number> {
  const cached = rateCache.get(code);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.rate;

  const failed: string[] = [];
  for (const source of sourcesFor(code)) {
    const rate = await source.run();
    if (rate > 0) {
      rateCache.set(code, { at: Date.now(), rate });
      return rate;
    }
    failed.push(source.name);
  }

  console.error(`[crypto-rate] Aucun cours ${code.toUpperCase()}/EUR — sources en échec : ${failed.join(", ")}`);
  return 0;
}

/** Cours EUR pour plusieurs cryptos, en parallèle. */
export async function getCryptoEurRates(codes: CryptoRateCode[]): Promise<Partial<Record<CryptoRateCode, number>>> {
  const out: Partial<Record<CryptoRateCode, number>> = {};
  await Promise.all(
    codes.map(async (c) => {
      const rate = await getCryptoEurRate(c);
      if (rate > 0) out[c] = rate;
    }),
  );
  return out;
}
