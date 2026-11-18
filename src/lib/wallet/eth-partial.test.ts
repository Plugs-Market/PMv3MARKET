import { describe, expect, it } from "vitest";
import { planEthWithdrawal, parseRequestedWei, assertEthSourceUnchanged } from "./eth-partial.server";
describe("montants exacts", () => {
  it("absence conserve le retrait complet", () => expect(parseRequestedWei({})).toBeUndefined());
  it.each([undefined, null, "", "0", "-1", "1.5", "1e18", 1, " 1", (2n ** 256n).toString()])("refuse %s sans retrait complet", value => {
    expect(() => parseRequestedWei({ amount_wei: value })).toThrow();
  });
  it("accepte les grandes valeurs exactes", () => expect(parseRequestedWei({ amount_wei: "1000000000000000001" })).toBe(1000000000000000001n));
  const source = (index: number, balance: bigint | null) => ({ index, balance, address: String(index), fees: 10n, nonce: 0 });
  it("montant exact mono-source", () => expect(planEthWithdrawal([source(0, 100n)], 50n).total).toBe(50n));
  it("montant exact multi-sources, frais non déduits du bénéficiaire", () => {
    const p = planEthWithdrawal([source(0, 100n), source(1, 100n)], 150n);
    expect(p.sources.map(s => s.amount)).toEqual([90n, 60n]); expect(p.fees).toBe(20n);
  });
  it("insuffisance avant signature", () => expect(() => planEthWithdrawal([source(0, 100n)], 91n)).toThrow());
  it("solde inconnu bloque la préparation", () => expect(() => planEthWithdrawal([source(0, null)], 1n)).toThrow());
  it.each([[99n, 0, 10n], [100n, 1, 10n], [100n, 0, 11n]] as const)("changement de solde nonce ou frais", (balance, nonce, fees) => {
    const p = planEthWithdrawal([source(0, 100n)], 50n);
    expect(() => assertEthSourceUnchanged(p.sources[0], balance, nonce, fees)).toThrow();
  });
  it("tout retirer : frais payés, 1 centime conservé sur la plus grosse adresse", () => {
    const p = planEthWithdrawal([source(0, 100n), source(1, 1000n)], undefined, 7n);
    expect(p.sources.map(s => s.amount)).toEqual([90n, 983n]); expect(p.kept).toBe(7n); expect(p.fees).toBe(20n);
  });
  it("adresse sous ses frais ignorée et signalée", () => {
    const p = planEthWithdrawal([source(0, 8n), source(1, 100n)], undefined, 0n);
    expect(p.skipped).toEqual(["0"]); expect(p.sources).toHaveLength(1);
  });
  it("la réserve ne s’applique pas au montant exact", () => expect(planEthWithdrawal([source(0, 100n)], 50n, 7n).total).toBe(50n));
});
