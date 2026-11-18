import { afterEach, describe, expect, it, vi } from "vitest";
import { ethGetBalances, ethNetwork, ETH_BALANCE_RPCS, BASE_BALANCE_RPCS } from "./chain-read.server";
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
describe("lectures réseau", () => {
  it("Ethereum défaut et Base distinct", () => { expect(ethNetwork().chain_id).toBe(1); expect(ethNetwork(8453).chain_id).toBe(8453); expect(() => ethNetwork(56)).toThrow(); });
  it("associe des réponses mélangées par identifiant", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json([{ id: 1, result: "0x2" }, { id: "chain", result: "0x2105" }, { id: 0, result: "0x0" }])));
    const r = await ethGetBalances(["a", "b"], 8453); expect(r.balances.get("a")).toBe(0n); expect(r.balances.get("b")).toBe(2n);
  });
  it("mauvais réseau et hex invalide restent inconnus", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json([{ id: "chain", result: "0x1" }, { id: 0, result: "0x" }])));
    const r = await ethGetBalances(["a"], 8453); expect(r.balances.get("a")).toBeNull(); expect(r.errors.filter(e => e.includes("réseau non vérifié"))).toHaveLength(3);
  });
  it("repli récupère une lecture échouée", async () => {
    let n = 0; vi.stubGlobal("fetch", vi.fn(async () => ++n === 1 ? new Response("", { status: 503 }) : Response.json([{ id: "chain", result: "0x1" }, { id: 0, result: "0x5" }])));
    expect((await ethGetBalances(["a"])).balances.get("a")).toBe(5n);
  });
  it("conserve l’ordre demandé des fournisseurs ETH et Base", () => {
    expect(ETH_BALANCE_RPCS).toEqual(["https://ethereum.publicnode.com", "https://rpc.mevblocker.io", "https://eth-mainnet.public.blastapi.io", "https://1rpc.io/eth"]);
    expect(BASE_BALANCE_RPCS).toEqual(["https://mainnet.base.org", "https://base-rpc.publicnode.com", "https://1rpc.io/base"]);
    expect([...ETH_BALANCE_RPCS, ...BASE_BALANCE_RPCS].some(u => /llamarpc|cloudflare-eth|drpc/.test(u))).toBe(false);
  });
  it("réessaie uniquement chaque adresse en échec, trois fois maximum", async () => {
    const batches: string[][] = [], urls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
      urls.push(url);
      const requests = JSON.parse(String(init.body)).filter((r: any) => r.method === "eth_getBalance");
      batches.push(requests.map((r: any) => r.params[0]));
      return Response.json([{ id: "chain", result: "0x1" }, ...requests.map((r: any) => r.params[0] === "bad" ? { id: r.id, error: {} } : { id: r.id, result: "0x5" })]);
    }));
    const r = await ethGetBalances(["good", "bad"]);
    expect(batches).toEqual([["good", "bad"], ["bad"], ["bad"]]);
    expect(urls).toEqual(ETH_BALANCE_RPCS.slice(0, 3));
    expect(r.balances.get("bad")).toBeNull();
  });
  it("limite les lots à cinq adresses et les appels simultanés", async () => {
    let active = 0, maxActive = 0;
    const sizes: number[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
      maxActive = Math.max(maxActive, ++active);
      const requests = JSON.parse(String(init.body)).filter((r: any) => r.method === "eth_getBalance");
      sizes.push(requests.length);
      await Promise.resolve(); active--;
      return Response.json([{ id: "chain", result: "0x1" }, ...requests.map((r: any) => ({ id: r.id, result: "0x1" }))]);
    }));
    const r = await ethGetBalances(Array.from({ length: 26 }, (_, i) => String(i)));
    expect(sizes).toEqual([5, 5, 5, 5, 5, 1]); expect(maxActive).toBeLessThanOrEqual(5);
    expect([...r.balances.values()].filter(v => v === 1n)).toHaveLength(26);
  });
  it("lit les lots en parallèle : 26 adresses muettes abandonnées en 12 s, jamais comptées à 0", async () => {
    vi.useFakeTimers();
    const started = Date.now(), durations: number[] = [];
    vi.stubGlobal("fetch", vi.fn((_url: string, init: RequestInit) => new Promise((_resolve, reject) => {
      const begin = Date.now();
      init.signal?.addEventListener("abort", () => { durations.push(Date.now() - begin); reject(new Error("aborted")); });
    })));
    const pending = ethGetBalances(Array.from({ length: 26 }, (_, i) => String(i)));
    await vi.advanceTimersByTimeAsync(20_000);
    const r = await pending;
    expect(durations.every(d => d === 4000)).toBe(true); expect(durations.length).toBeLessThanOrEqual(18);
    expect(started).toBeLessThanOrEqual(Date.now());
    expect([...r.balances.values()].every(v => v === null)).toBe(true);
  });
  it("arrêt anticipé laisse les adresses non nécessaires inconnues", async () => {
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      const requests = JSON.parse(String(init.body)).filter((r: any) => r.method === "eth_getBalance");
      return Response.json([{ id: "chain", result: "0x1" }, ...requests.map((r: any) => ({ id: r.id, result: "0x10" }))]);
    });
    vi.stubGlobal("fetch", fetchMock);
    const r = await ethGetBalances(Array.from({ length: 26 }, (_, i) => String(i)), 1, { onBatch: async b => [...b.values()].reduce<bigint>((s, v) => s + (v ?? 0n), 0n) >= 18n });
    expect(fetchMock.mock.calls.length).toBeLessThanOrEqual(5); expect(r.balances.get("25")).toBeNull();
  });
});