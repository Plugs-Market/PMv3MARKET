import { afterEach, describe, expect, it, vi } from "vitest";
import { ethGetBalances, ethNetwork } from "./chain-read.server";
afterEach(() => vi.unstubAllGlobals());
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
});