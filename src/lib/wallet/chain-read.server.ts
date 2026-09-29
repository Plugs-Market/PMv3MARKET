/**
 * Lecture blockchain fiable (kit 4.101.0).
 * Chaque appel : délai max 10 s, plusieurs fournisseurs en repli.
 * Une erreur réseau ou une réponse invalide n'est JAMAIS comptée comme 0.
 */

export const ETH_RPCS = [
  "https://ethereum.publicnode.com",
  "https://eth.drpc.org",
  "https://1rpc.io/eth",
];
export const ESPLORA: Record<"btc" | "ltc", string[]> = {
  btc: ["https://blockstream.info/api", "https://mempool.space/api"],
  ltc: ["https://litecoinspace.org/api", "https://ltc.bitaps.com/api"],
};
const TIMEOUT = 10_000;

async function tryFetch(url: string, init?: RequestInit): Promise<Response | null> {
  try {
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT) });
    return res.ok ? res : null;
  } catch {
    return null;
  }
}

/** Soldes ETH (wei) par adresse. null = adresse non lue. */
export async function ethGetBalances(
  addresses: string[],
): Promise<{ balances: Map<string, bigint | null>; errors: string[] }> {
  const balances = new Map<string, bigint | null>();
  const errors: string[] = [];
  let pending = [...addresses];
  for (const rpc of ETH_RPCS) {
    if (pending.length === 0) break;
    const res = await tryFetch(rpc, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        pending.map((a, id) => ({ jsonrpc: "2.0", method: "eth_getBalance", params: [a, "latest"], id })),
      ),
    });
    let arr: any[] | null = null;
    try {
      const j = res ? await res.json() : null;
      arr = Array.isArray(j) ? j : null;
    } catch {
      arr = null;
    }
    if (!arr) {
      errors.push(`${rpc}: réponse invalide`);
      continue;
    }
    const byId = new Map<number, any>(arr.map((r) => [Number(r?.id), r]));
    const still: string[] = [];
    pending.forEach((a, i) => {
      const r = byId.get(i);
      if (typeof r?.result === "string" && /^0x[0-9a-f]*$/i.test(r.result)) {
        balances.set(a, BigInt(r.result === "0x" ? "0x0" : r.result));
      } else still.push(a);
    });
    if (still.length) errors.push(`${rpc}: ${still.length} adresse(s) non lue(s)`);
    pending = still;
  }
  for (const a of pending) balances.set(a, null);
  return { balances, errors };
}

/** JSON depuis la liste esplora (BTC/LTC), en repli. */
export async function esploraJson(chain: "btc" | "ltc", path: string): Promise<any | null> {
  for (const base of ESPLORA[chain]) {
    const res = await tryFetch(`${base}${path}`, { headers: { accept: "application/json" } });
    if (!res) continue;
    try {
      return await res.json();
    } catch {
      /* fournisseur suivant */
    }
  }
  return null;
}

export async function esploraTip(chain: "btc" | "ltc"): Promise<number> {
  for (const base of ESPLORA[chain]) {
    const res = await tryFetch(`${base}/blocks/tip/height`);
    if (!res) continue;
    const n = parseInt(await res.text(), 10);
    if (n > 0) return n;
  }
  return 0;
}
