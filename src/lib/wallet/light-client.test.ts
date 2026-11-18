import { afterEach, describe, expect, it, vi } from "vitest";
import { lightEthClient } from "./eth-execution.server";
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
const ok = (init: RequestInit, chain = "0x1") => Response.json([{ id: "chain", result: chain }, ...JSON.parse(String(init.body)).slice(1).map((c: any) => ({ id: c.id, result: "0x7" }))]);
describe("client réseau léger", () => {
  it("bascule sur un autre fournisseur si le premier échoue", async () => {
    const urls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (u: string, init: RequestInit) => { urls.push(u); return urls.length === 1 ? new Response("", { status: 503 }) : ok(init); }));
    const r = await lightEthClient(1, { rpcs: ["a", "b"] }).batch([{ method: "eth_gasPrice", params: [] }]);
    expect(r).toEqual(["0x7"]); expect(urls).toEqual(["a", "b"]);
  });
  it("interroge un second fournisseur si le premier est lent", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn((u: string, init: RequestInit) => u === "slow" ? new Promise(() => {}) : Promise.resolve(ok(init))));
    const p = lightEthClient(1, { rpcs: ["slow", "fast"], hedgeMs: 1000 }).batch([{ method: "eth_gasPrice", params: [] }]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(await p).toEqual(["0x7"]);
  });
  it("refuse un fournisseur sur le mauvais réseau", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init: RequestInit) => ok(init, "0x2105")));
    await expect(lightEthClient(1, { rpcs: ["a", "b"] }).batch([{ method: "eth_gasPrice", params: [] }])).rejects.toThrow("injoignables");
  });
});
