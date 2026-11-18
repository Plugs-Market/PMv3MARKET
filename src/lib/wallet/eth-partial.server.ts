/** Exact bigint planner. No wallet, signature or network access. */
export type EthSource = { index: number | null; address: string; balance: bigint | null; fees: bigint; nonce: number };
export type EthPlannedSource = EthSource & { balance: bigint; amount: bigint };
export function parseRequestedWei(body: Record<string, unknown>): bigint | undefined {
  if (!Object.prototype.hasOwnProperty.call(body, "amount_wei")) return undefined;
  const value = body.amount_wei;
  if (typeof value !== "string" || !/^[0-9]+$/.test(value)) throw new Error("amount_wei doit être une chaîne entière positive");
  const amount = BigInt(value);
  if (amount <= 0n || amount >= 2n ** 256n) throw new Error("amount_wei hors limites");
  return amount;
}
export function planEthWithdrawal(sources: EthSource[], requested?: bigint, keepWei = 0n) {
  if (keepWei < 0n) throw new Error("Réserve invalide");
  if (requested !== undefined) keepWei = 0n;
  if (sources.some(s => s.balance === null)) throw new Error("Solde illisible : nouvelle estimation requise");
  let remaining = requested;
  const planned: EthPlannedSource[] = [];
  let available = 0n;
  for (const source of sources) {
    if (source.balance === null || source.fees < 0n) throw new Error("Source invalide");
    const sendable = source.balance > source.fees ? source.balance - source.fees : 0n;
    if (source.index !== null) available += sendable;
    if (source.index === null || sendable === 0n || remaining === 0n) continue;
    const amount = remaining === undefined || remaining > sendable ? sendable : remaining;
    planned.push({ ...source, balance: source.balance, amount });
    if (remaining !== undefined) remaining -= amount;
  }
  const skipped = sources.filter(s => s.index !== null && s.balance !== null && s.balance > 0n && s.balance <= s.fees).map(s => s.address);
  let kept = 0n;
  if (requested === undefined && keepWei > 0n && planned.length) {
    // Keep the reserve on the largest source; if it cannot hold it, leave that source untouched.
    const i = planned.reduce((best, s, j) => s.amount > planned[best].amount ? j : best, 0);
    if (planned[i].amount > keepWei) { planned[i] = { ...planned[i], amount: planned[i].amount - keepWei }; kept = keepWei; }
    else { kept = planned[i].amount; planned.splice(i, 1); }
  }
  if (remaining !== undefined && remaining !== 0n) throw new Error("Fonds insuffisants après réservation des frais");
  const total = planned.reduce((sum, s) => sum + s.amount, 0n);
  if (requested !== undefined && total !== requested) throw new Error("Plan de retrait incohérent");
  return { sources: planned, total, available, kept, skipped, fees: planned.reduce((sum, s) => sum + s.fees, 0n) };
}
export function assertEthSourceUnchanged(source: EthPlannedSource, balance: bigint, nonce: number, fees: bigint) {
  if (balance !== source.balance || nonce !== source.nonce || fees > source.fees || balance < source.amount + fees)
    throw new Error("Solde, nonce ou frais modifiés : nouvelle estimation requise");
}