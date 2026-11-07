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
export const BASE_RPCS = ["https://base-rpc.publicnode.com", "https://base.drpc.org", "https://mainnet.base.org"];
export function ethNetwork(value: unknown = 1) {
  if (value !== 1 && value !== "1" && value !== 8453 && value !== "8453") throw new Error("Réseau ETH non pris en charge");
  return Number(value) === 8453
    ? { chain_id: 8453, network: "Base", rpcs: BASE_RPCS, explorer: "https://base.blockscout.com/api/v2" }
    : { chain_id: 1, network: "Ethereum", rpcs: ETH_RPCS, explorer: "https://eth.blockscout.com/api/v2" };
}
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
  chainId: unknown = 1,
): Promise<{ balances: Map<string, bigint | null>; errors: string[] }> {
  const network = ethNetwork(chainId);
  const balances = new Map<string, bigint | null>(addresses.map(a => [a, null]));
  const errors: string[] = [];
  let pending = [...new Set(addresses)];
  for (let pass = 0; pass < 3; pass++) {
    const rpc = network.rpcs[pass % network.rpcs.length];
    if (pending.length === 0) break;
    const still: string[] = [];
    const size = pass === 0 ? 20 : 5;
    for (let offset = 0; offset < pending.length; offset += size) {
    const batch = pending.slice(offset, offset + size);
    const res = await tryFetch(rpc, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        [{ jsonrpc: "2.0", method: "eth_chainId", params: [], id: "chain" }, ...batch.map((a, id) => ({ jsonrpc: "2.0", method: "eth_getBalance", params: [a, "latest"], id }))],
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
      still.push(...batch);
      continue;
    }
    const chain = arr.find(r => r?.id === "chain");
    if (chain?.error || typeof chain?.result !== "string" || !/^0x[0-9a-f]+$/i.test(chain.result) || BigInt(chain.result) !== BigInt(network.chain_id)) {
      errors.push(`${rpc}: réseau non vérifié`);
      still.push(...batch);
      continue;
    }
    const byId = new Map<number, any>(arr.filter(r => typeof r?.id === "number").map((r) => [r.id, r]));
    batch.forEach((a, i) => {
      const r = byId.get(i);
      if (!r?.error && typeof r?.result === "string" && /^0x[0-9a-f]+$/i.test(r.result)) {
        balances.set(a, BigInt(r.result));
      } else still.push(a);
    });
    }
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
