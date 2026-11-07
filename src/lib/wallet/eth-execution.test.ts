import { describe, expect, it, vi } from "vitest";
import { assertEthDestination, assertEthNetwork, executeEthPlan, reserveEthFees } from "./eth-execution.server";
describe("préparation et soumission ETH", () => {
  const address = "0x1111111111111111111111111111111111111111";
  it("refuse un fournisseur sur Ethereum pour Base", async () => { await expect(assertEthNetwork({ send: vi.fn(async () => "0x1") }, 8453)).rejects.toThrow(); });
  it.each(["0x0000000000000000000000000000000000000000", address, "invalid"])("refuse nulle interne invalide", async to => {
    await expect(assertEthDestination({ getCode: vi.fn(async () => "0x") }, to, [address])).rejects.toThrow();
  });
  it("refuse les contrats", async () => { await expect(assertEthDestination({ getCode: vi.fn(async () => "0x1234") }, address, [])).rejects.toThrow(); });
  it("Base sans frais publication/opérateur échoue", async () => { await expect(reserveEthFees({ send: vi.fn(async () => { throw new Error("offline"); }) }, 8453, address, 1n, 0, 1n)).rejects.toThrow(); });
  it("arrête un envoi incertain et compte uniquement les txids", async () => {
    let attempts = 0;
    const sources = [0, 1, 2].map(index => ({ index, address, balance: 100n, fees: 10n, amount: 50n, nonce: 0 }));
    const r = await executeEthPlan(sources, { check: vi.fn(async () => {}), submit: vi.fn(async () => { if (++attempts === 2) throw new Error("timeout"); return "0x" + "1".repeat(64); }), record: vi.fn(async () => {}) });
    expect(attempts).toBe(2); expect(r.total).toBe(50n); expect(r.success_count).toBe(1); expect(r.partial).toBe(true);
  });
  it("validation de toutes les sources avant signature", async () => {
    const submit = vi.fn();
    await expect(executeEthPlan([{ index: 0, address, balance: 100n, fees: 10n, amount: 50n, nonce: 0 }], { check: async () => { throw new Error("changed"); }, submit, record: vi.fn() })).rejects.toThrow();
    expect(submit).not.toHaveBeenCalled();
  });
  it("échec d’historique ne devient pas un succès complet", async () => {
    const r = await executeEthPlan([{ index: 0, address, balance: 100n, fees: 10n, amount: 50n, nonce: 0 }], { check: async () => {}, submit: async () => "0x" + "1".repeat(64), record: async () => { throw new Error("db"); } });
    expect(r.total).toBe(50n); expect(r.history_error).toBe(true); expect(r.partial).toBe(true);
  });
});