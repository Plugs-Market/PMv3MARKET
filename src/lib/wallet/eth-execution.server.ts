import { ethers } from "ethers";
import { ethNetwork } from "./chain-read.server";
import { assertEthSourceUnchanged, type EthPlannedSource } from "./eth-partial.server";

export async function verifiedEthProvider(chainId: number, timeoutMs = 10_000) {
  for (const rpc of ethNetwork(chainId).rpcs) {
    const connection = new ethers.FetchRequest(rpc); connection.timeout = timeoutMs;
    const provider = new ethers.JsonRpcProvider(connection, chainId, { cacheTimeout: -1, staticNetwork: true });
    try { await assertEthNetwork(provider, chainId); return provider; } catch { provider.destroy(); }
  }
  throw new Error("Aucun fournisseur sur le réseau demandé");
}
type RpcCall = { method: string; params: unknown[] };
/**
 * Light JSON-RPC client for preparation: one batched POST per call group, chain id
 * verified in every batch, second provider hedged after `hedgeMs`, first valid answer wins.
 */
export function lightEthClient(chainId: number, opts: { timeoutMs?: number; hedgeMs?: number; signal?: AbortSignal; rpcs?: string[] } = {}) {
  const rpcs = opts.rpcs ?? ethNetwork(chainId).rpcs;
  const timeoutMs = opts.timeoutMs ?? 3_000, hedgeMs = opts.hedgeMs ?? 1_200;
  const one = async (rpc: string, calls: RpcCall[], signal: AbortSignal) => {
    const res = await fetch(rpc, { method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]),
      body: JSON.stringify([{ jsonrpc: "2.0", id: "chain", method: "eth_chainId", params: [] }, ...calls.map((c, id) => ({ jsonrpc: "2.0", id, ...c }))]) });
    if (!res.ok) throw new Error("fournisseur indisponible");
    const arr = await res.json() as Array<{ id?: unknown; result?: unknown; error?: unknown }>;
    if (!Array.isArray(arr)) throw new Error("réponse invalide");
    const chain = arr.find(r => r?.id === "chain");
    if (typeof chain?.result !== "string" || !/^0x[0-9a-f]+$/i.test(chain.result) || BigInt(chain.result) !== BigInt(chainId)) throw new Error("Réseau du fournisseur incorrect");
    return calls.map((_, i) => { const r = arr.find(x => x?.id === i); if (!r || r.error || r.result === undefined) throw new Error("réponse incomplète"); return r.result; });
  };
  const batch = (calls: RpcCall[]): Promise<unknown[]> => new Promise((resolve, reject) => {
    const ctrl = new AbortController();
    const outer = () => ctrl.abort(); opts.signal?.addEventListener("abort", outer, { once: true });
    let started = 0, failed = 0, done = false; let hedge: ReturnType<typeof setTimeout> | undefined;
    const finish = () => { done = true; clearTimeout(hedge); opts.signal?.removeEventListener("abort", outer); };
    const launch = () => {
      if (done || started >= rpcs.length) return;
      const rpc = rpcs[started++];
      clearTimeout(hedge); hedge = setTimeout(launch, hedgeMs);
      one(rpc, calls, ctrl.signal).then(r => { if (!done) { finish(); ctrl.abort(); resolve(r); } }, () => {
        if (done) return;
        if (++failed >= rpcs.length) { finish(); reject(new Error("Fournisseurs réseau injoignables")); } else launch();
      });
    };
    launch();
  });
  return {
    batch,
    send: async (method: string, params: unknown[]) => (await batch([{ method, params }]))[0] as string,
    getCode: async (address: string, tag = "pending") => (await batch([{ method: "eth_getCode", params: [address, tag] }]))[0] as string,
  };
}
export type LightEthClient = ReturnType<typeof lightEthClient>;

export async function assertEthNetwork(provider: Pick<ethers.JsonRpcProvider, "send">, chainId: number) {
  const raw = await provider.send("eth_chainId", []);
  if (typeof raw !== "string" || !/^0x[0-9a-f]+$/i.test(raw) || BigInt(raw) !== BigInt(chainId)) throw new Error("Réseau du fournisseur incorrect");
}
export async function assertEthDestination(provider: Pick<ethers.JsonRpcProvider, "getCode">, destination: string, addresses: string[]) {
  if (!ethers.isAddress(destination) || destination.toLowerCase() === ethers.ZeroAddress || addresses.some(a => a.toLowerCase() === destination.toLowerCase())) throw new Error("Destination invalide, nulle ou interne au portefeuille");
  if (await provider.getCode(destination, "pending") !== "0x") throw new Error("Destination contrat non prise en charge");
}
export const ETH_GAS = 21000n;
/** Signed gas price: network price +25 % for fast inclusion. */
export const boostGasPrice = (read: bigint) => (read * 125n + 99n) / 100n;
const oracleInterface = new ethers.Interface(["function getL1FeeUpperBound(uint256) view returns (uint256)", "function getOperatorFee(uint256) view returns (uint256)"]);
const oracle = "0x420000000000000000000000000000000000000F";
export async function reserveEthFees(provider: Pick<ethers.JsonRpcProvider, "send">, chainId: number, destination: string, value: bigint, nonce: number, gasPrice: bigint) {
  if (gasPrice <= 0n) throw new Error("Frais réseau illisibles");
  // Type-0 transfer to an EOA uses exactly 21 000 gas at the signed gasPrice: exact cost, no dust.
  let fees = gasPrice * ETH_GAS;
  if (chainId === 8453) {
    const tx = ethers.Transaction.from({ to: destination, value, nonce, gasPrice, gasLimit: ETH_GAS, chainId, type: 0 });
    const unsignedSize = BigInt(ethers.getBytes(tx.unsignedSerialized).length);
    for (const [method, args] of [["getL1FeeUpperBound", [unsignedSize]], ["getOperatorFee", [ETH_GAS]]] as const) {
      const data = oracleInterface.encodeFunctionData(method, [...args]);
      const raw = await provider.send("eth_call", [{ to: oracle, data }, "pending"]);
      const fee = BigInt(oracleInterface.decodeFunctionResult(method, raw)[0]);
      fees += fee * 2n; // Reserve double the publication/operator quote; failure is fatal, never zero.
    }
  }
  return fees;
}
/** Injectable executor; no retry after an uncertain submission. */
export async function executeEthPlan(sources: EthPlannedSource[], hooks: {
  check: (source: EthPlannedSource) => Promise<void>;
  submit: (source: EthPlannedSource) => Promise<string>;
  record: (results: Record<string, unknown>[], total: bigint) => Promise<void>;
}) {
  const results: Record<string, unknown>[] = [];
  let total = 0n;
  let historyError = false;
  // Verify every source before the first signature.
  for (const source of sources) await hooks.check(source);
  for (const source of sources) {
    try {
      await hooks.check(source);
      const txid = await hooks.submit(source);
      if (!/^0x[0-9a-f]{64}$/i.test(txid)) throw new Error("Soumission incertaine");
      total += source.amount;
      results.push({ index: source.index, address: source.address, amount_wei: source.amount.toString(), txid });
    } catch {
      results.push({ index: source.index, address: source.address, amount_wei: source.amount.toString(), error: "Envoi interrompu ou incertain : vérifier l’historique avant toute nouvelle tentative" });
      await hooks.record(results, total);
      break;
    }
    // Persist submissions as they happen, not only after the last source.
    try { await hooks.record(results, total); } catch { historyError = true; break; }
  }
  return { results, total, history_error: historyError, success_count: results.filter(r => r.txid).length, partial: historyError || results.filter(r => r.txid).length !== sources.length };
}
export { assertEthSourceUnchanged };