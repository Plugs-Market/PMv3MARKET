/**
 * Lecture blockchain fiable. Soldes ETH/Base : 4 s par appel, lots de 5 lus en parallèle (≤3), fournisseur tournant par lot,
 * trois fournisseurs au maximum par adresse et budget global borné.
 * Une erreur réseau ou une réponse invalide n'est JAMAIS comptée comme 0.
 */

// Verified 2026-11-18: batch JSON-RPC accepted. Removed: llamarpc (525), cloudflare-eth (internal error), drpc (batch ≤3).
export const ETH_RPCS = ["https://ethereum-rpc.publicnode.com", "https://rpc.mevblocker.io", "https://eth-mainnet.public.blastapi.io", "https://1rpc.io/eth"];
export const BASE_RPCS = ["https://mainnet.base.org", "https://base-rpc.publicnode.com", "https://1rpc.io/base"];
export const ETH_BALANCE_RPCS = ["https://ethereum.publicnode.com", "https://rpc.mevblocker.io", "https://eth-mainnet.public.blastapi.io", "https://1rpc.io/eth"];
export const BASE_BALANCE_RPCS = ["https://mainnet.base.org", "https://base-rpc.publicnode.com", "https://1rpc.io/base"];
export const ETH_BALANCE_TIMEOUT_MS = 4_000;
export const ETH_ESTIMATE_BUDGET_MS = 20_000;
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
  options: {
    deadline?: number;
    signal?: AbortSignal;
    blockTag?: "latest" | "pending";
    onBatch?: (balances: Map<string, bigint | null>) => Promise<boolean>;
  } = {},
): Promise<{ balances: Map<string, bigint | null>; errors: string[] }> {
  const network = ethNetwork(chainId);
  const rpcs = network.chain_id === 1 ? ETH_BALANCE_RPCS : BASE_BALANCE_RPCS;
  const deadline = options.deadline ?? Date.now() + ETH_ESTIMATE_BUDGET_MS;
  const balances = new Map<string, bigint | null>(addresses.map(a => [a, null]));
  const errors: string[] = [];
  const unique = [...new Set(addresses)];
  const lots: string[][] = [];
  for (let offset = 0; offset < unique.length; offset += 5) lots.push(unique.slice(offset, offset + 5));
  let stop = false, next = 0;
  // Lots read in parallel (≤5 in flight, under the 6-connection cap); each lot falls back provider by provider.
  const readLot = async (lot: string[]) => {
    let pending = lot;
    for (let pass = 0; pass < Math.min(3, rpcs.length) && pending.length && !stop; pass++) {
      const remaining = deadline - Date.now();
      if (remaining <= 0 || options.signal?.aborted) { stop = true; break; }
      const rpc = rpcs[(pass + lots.indexOf(lot)) % rpcs.length];
      const host = new URL(rpc).hostname;
      const batch = pending;
      const controller = new AbortController();
      const abort = () => controller.abort();
      options.signal?.addEventListener("abort", abort, { once: true });
      const timer = setTimeout(abort, Math.min(ETH_BALANCE_TIMEOUT_MS, remaining));
      try {
        const res = await fetch(rpc, {
          method: "POST", headers: { "Content-Type": "application/json" }, signal: controller.signal,
          body: JSON.stringify([{ jsonrpc: "2.0", method: "eth_chainId", params: [], id: "chain" },
            ...batch.map((a, id) => ({ jsonrpc: "2.0", method: "eth_getBalance", params: [a, options.blockTag ?? "latest"], id }))]),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const arr = await res.json() as Array<{ id?: unknown; result?: unknown; error?: unknown }>;
        if (!Array.isArray(arr)) throw new Error("réponse invalide");
        const chain = arr.find(r => r?.id === "chain");
        if (chain?.error || typeof chain?.result !== "string" || !/^0x[0-9a-f]+$/i.test(chain.result) || BigInt(chain.result) !== BigInt(network.chain_id))
          throw new Error("réseau non vérifié");
        const byId = new Map(arr.map(r => [r?.id, r]));
        pending = batch.filter((a, i) => {
          const r = byId.get(i);
          if (!r?.error && typeof r?.result === "string" && /^0x[0-9a-f]+$/i.test(r.result)) {
            balances.set(a, BigInt(r.result));
            return false;
          }
          return true;
        });
        if (pending.length) errors.push(`${host} ${pending.length} réponse(s) invalide(s)`);
      } catch (error) {
        errors.push(`${host} ${error instanceof Error && !controller.signal.aborted ? error.message : "délai"}`);
      } finally {
        clearTimeout(timer);
        options.signal?.removeEventListener("abort", abort);
      }
      // A partial withdrawal may already be covered, even if another address failed.
      if (!stop && options.onBatch && await options.onBatch(balances)) { stop = true; break; }
    }
  };
  const worker = async () => { while (!stop && next < lots.length) await readLot(lots[next++]); };
  await Promise.all(Array.from({ length: Math.min(3, lots.length) }, worker));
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
