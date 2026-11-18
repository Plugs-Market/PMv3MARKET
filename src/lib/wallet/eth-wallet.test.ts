import { beforeEach, describe, expect, it, vi } from "vitest";
const fixtures = vi.hoisted(() => ({
  balance: 1000000000000000000n as bigint | null,
  password: true,
  submit: vi.fn(),
  record: vi.fn(),
  reads: vi.fn(),
  live: undefined as undefined | ((address: string, index: number) => bigint | null),
  nextIndex: 1,
  hangFees: false,
}));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: {
  rpc: vi.fn(async () => ({ data: true, error: null })),
  from: (table: string) => {
    const row = table === "ethereum_wallet" ? { seed_encrypted: "test-fixture", next_derivation_index: fixtures.nextIndex, address: "test" } : table === "app_users" ? { password_hash: "$2b$mock", username: "test" } : null;
    const chain: any = { select: () => chain, eq: () => chain, order: () => chain, limit: () => chain,
      maybeSingle: async () => ({ data: row, error: null }), range: async () => ({ data: [], error: null }),
      upsert: fixtures.record };
    return chain;
  },
} }));
vi.mock("@/lib/server/session.server", () => ({ requireAdmin: vi.fn(async () => ({ id: "00000000-0000-4000-8000-000000000001", grade: "Admin" })) }));
vi.mock("@/lib/crypto/aes.server", () => ({ decryptAES: vi.fn(async () => "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about"), encryptAES: vi.fn() }));
vi.mock("bcryptjs", () => ({ default: { compare: vi.fn(async () => fixtures.password) } }));
vi.mock("./crypto-rate-sources.server", () => ({ getCryptoEurRate: vi.fn(async () => 1000) }));
vi.mock("./chain-read.server", async importOriginal => ({ ...await importOriginal<object>(), ethGetBalances: vi.fn(async (addresses: string[], chainId: number, options?: { onBatch?: (b: Map<string, bigint | null>) => Promise<boolean> }) => {
  fixtures.reads(addresses, chainId);
  const balances = new Map<string, bigint | null>(addresses.map(a => [a, null]));
  for (let offset = 0; offset < addresses.length; offset += 5) {
    addresses.slice(offset, offset + 5).forEach((a, i) => balances.set(a, fixtures.live ? fixtures.live(a, offset + i) : fixtures.balance));
    if (options?.onBatch && await options.onBatch(balances)) break;
  }
  return { balances, errors: [] };
}) }));
vi.mock("./eth-execution.server", async importOriginal => ({ ...await importOriginal<object>(), verifiedEthProvider: vi.fn(async () => ({
  destroy: vi.fn(), getCode: vi.fn(async () => "0x"), getFeeData: vi.fn(async () => fixtures.hangFees ? await new Promise<never>(() => {}) : { gasPrice: 1n }), getTransactionCount: vi.fn(async () => 0), send: fixtures.submit,
})), reserveEthFees: vi.fn(async () => 10n) }));
import { handleEthWallet, validateEthDerivationIndex } from "./eth-wallet.server";
beforeEach(() => { fixtures.balance = 1000000000000000000n; fixtures.password = true; fixtures.submit.mockClear(); fixtures.record.mockClear(); fixtures.reads.mockClear(); fixtures.live = undefined; fixtures.nextIndex = 1; fixtures.hangFees = false; });
describe("contrat wallet ETH", () => {
  it.each([-1, 0.5, 2147483648, "1", null])("index de récupération invalide %s", value => expect(() => validateEthDerivationIndex(value)).toThrow());
  it("index 0 par défaut", () => expect(validateEthDerivationIndex()).toBe(0));
  it("export sans mot de passe refusé, même avec attestation navigateur", async () => {
    await expect(handleEthWallet({ action: "reveal_seed", pmv2_admin_confirmation: { role: "admin" } })).rejects.toThrow("Mot de passe");
  });
  it("mot de passe incorrect refuse export", async () => {
    fixtures.password = false; await expect(handleEthWallet({ action: "reveal_seed", password: "incorrect" })).rejects.toThrow("incorrect");
  });
  it("récupération par index, même adresse Ethereum/Base", async () => {
    const a = await handleEthWallet({ action: "reveal_seed", password: "fixture", derivation_index: 1 });
    const b = await handleEthWallet({ action: "reveal_seed", password: "fixture", derivation_index: 1, chain_id: 8453 });
    expect(a.secrets.derivation_path).toBe("m/44'/60'/0'/0/1"); expect(a.secrets.address).toBe(b.secrets.address);
  });
  it("échec de toutes les lectures reste inconnu sur les deux réseaux", async () => {
    fixtures.balance = null;
    const r = await handleEthWallet({ action: "get_balance", force_refresh: true, chain_id: 8453 });
    expect(r.balance.total_wei).toBeNull(); expect(r.balance.total_eur).toBeNull(); expect(r.balance.partial).toBe(true);
    expect(r.balance.other_network_balances[0].chain_id).toBe(1); expect(r.balance.other_network_balances[0].total_wei).toBeNull();
  });
  it.each([null, "0", 1, "1e18"])("amount explicite invalide bloque avant signature %s", async amount => {
    await expect(handleEthWallet({ action: "withdraw", amount_wei: amount })).rejects.toThrow(); expect(fixtures.submit).not.toHaveBeenCalled();
  });
  it.each([1, 8453])("estimation réseau %s exacte et lecture seule", async chain_id => {
    const r = await handleEthWallet({ action: "estimate_withdraw", chain_id, amount_wei: "1500000000000000000", destination: "0x1111111111111111111111111111111111111111" });
    expect(r.estimate.requested_amount_wei).toBe("1500000000000000000"); expect(r.estimate.total_sendable_wei).toBe("1500000000000000000"); expect(r.estimate.tx_count).toBe(2);
    expect(r.chain_id).toBe(chain_id); expect(fixtures.submit).not.toHaveBeenCalled(); expect(fixtures.record).not.toHaveBeenCalled();
    expect(JSON.stringify(r)).not.toMatch(/private_key|mnemonic/);
  });
  it("refuse une estimation acceptée devenue différente avant signature", async () => {
    await expect(handleEthWallet({ action: "withdraw", password: "fixture", amount_wei: "1", destination: "0x1111111111111111111111111111111111111111", estimate: { chain_id: 8453 } })).rejects.toThrow("Estimation modifiée");
    expect(fixtures.submit).not.toHaveBeenCalled(); expect(fixtures.record).not.toHaveBeenCalled();
  });
  it("18 EUR avec 26 adresses : partiel accepté sans lire les adresses inutiles", async () => {
    fixtures.nextIndex = 6;
    const amount = 18000000000000000n; // 18 EUR at fixture rate 1000 EUR/ETH.
    fixtures.live = (_a, i) => i === 0 ? amount + 10n : null;
    const started = Date.now();
    const r = await handleEthWallet({ action: "estimate_withdraw", chain_id: 1, amount_wei: amount.toString(), destination: "0x1111111111111111111111111111111111111111" });
    expect(fixtures.reads.mock.calls[0][0]).toHaveLength(26); expect(r.estimate.total_sendable_wei).toBe("18000000000000000");
    expect(r.estimate.tx_count).toBe(1); expect(Date.now() - started).toBeLessThan(20000);
    expect(fixtures.submit).not.toHaveBeenCalled(); expect(fixtures.record).not.toHaveBeenCalled();
  });
  it("Tout retirer refuse une adresse illisible", async () => {
    fixtures.nextIndex = 6; fixtures.live = (_a, i) => i === 25 ? null : 100n;
    await expect(handleEthWallet({ action: "estimate_withdraw", chain_id: 8453, destination: "0x1111111111111111111111111111111111111111" })).rejects.toThrow("Base : 1 adresse(s) non lue(s) ; Tout retirer refusé");
    expect(fixtures.submit).not.toHaveBeenCalled();
  });
  it("partiel refuse les fonds relus ne couvrant pas les frais", async () => {
    fixtures.live = (_a, i) => i === 0 ? 100n : null;
    await expect(handleEthWallet({ action: "estimate_withdraw", amount_wei: "100", destination: "0x1111111111111111111111111111111111111111" })).rejects.toThrow("fonds relus insuffisants");
  });
  it("les indices mémorisés ordonnent sans remplacer les soldes directs", async () => {
    let richest = "";
    fixtures.live = (a, i) => { if (i === 20) richest = a; return i === 20 ? 1000n : 0n; };
    await handleEthWallet({ action: "get_balance", force_refresh: true });
    fixtures.reads.mockClear(); fixtures.live = () => 0n;
    await expect(handleEthWallet({ action: "estimate_withdraw", amount_wei: "1", destination: "0x1111111111111111111111111111111111111111" })).rejects.toThrow("Fonds insuffisants");
    expect(fixtures.reads.mock.calls[0][0][0]).toBe(richest); expect(fixtures.submit).not.toHaveBeenCalled();
  });
  it("une préparation bloquée répond au plus tard à 20 s", async () => {
    vi.useFakeTimers(); fixtures.hangFees = true;
    try {
      const result = expect(handleEthWallet({ action: "estimate_withdraw", amount_wei: "1", destination: "0x1111111111111111111111111111111111111111" })).rejects.toThrow("après 20 s");
      await vi.advanceTimersByTimeAsync(20000); await result;
      expect(fixtures.submit).not.toHaveBeenCalled();
    } finally { vi.useRealTimers(); }
  });
});