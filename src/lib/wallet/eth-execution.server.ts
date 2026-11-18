import { ethers } from "ethers";
import { ethNetwork } from "./chain-read.server";
import { assertEthSourceUnchanged, type EthPlannedSource } from "./eth-partial.server";

export async function verifiedEthProvider(chainId: number, timeoutMs = 10_000) {
  for (const rpc of ethNetwork(chainId).rpcs) {
    const connection = new ethers.FetchRequest(rpc); connection.timeout = timeoutMs;
    const provider = new ethers.JsonRpcProvider(connection, undefined, { cacheTimeout: -1 });
    try { await assertEthNetwork(provider, chainId); return provider; } catch { provider.destroy(); }
  }
  throw new Error("Aucun fournisseur sur le réseau demandé");
}
export async function assertEthNetwork(provider: Pick<ethers.JsonRpcProvider, "send">, chainId: number) {
  const raw = await provider.send("eth_chainId", []);
  if (typeof raw !== "string" || !/^0x[0-9a-f]+$/i.test(raw) || BigInt(raw) !== BigInt(chainId)) throw new Error("Réseau du fournisseur incorrect");
}
export async function assertEthDestination(provider: Pick<ethers.JsonRpcProvider, "getCode">, destination: string, addresses: string[]) {
  if (!ethers.isAddress(destination) || destination.toLowerCase() === ethers.ZeroAddress || addresses.some(a => a.toLowerCase() === destination.toLowerCase())) throw new Error("Destination invalide, nulle ou interne au portefeuille");
  if (await provider.getCode(destination, "pending") !== "0x") throw new Error("Destination contrat non prise en charge");
}
export const ETH_GAS = 21000n;
const oracleInterface = new ethers.Interface(["function getL1FeeUpperBound(uint256) view returns (uint256)", "function getOperatorFee(uint256) view returns (uint256)"]);
const oracle = "0x420000000000000000000000000000000000000F";
export async function reserveEthFees(provider: Pick<ethers.JsonRpcProvider, "send">, chainId: number, destination: string, value: bigint, nonce: number, gasPrice: bigint) {
  if (gasPrice <= 0n) throw new Error("Frais réseau illisibles");
  // 25% execution margin; official Base upper bound includes signature-size allowance.
  let fees = (gasPrice * ETH_GAS * 125n + 99n) / 100n;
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