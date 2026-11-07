import { describe, expect, it, vi } from "vitest";
import { runBridgeAction } from "../panel-bridge-cache.server";
describe("wallet hors cache partagé", () => {
  it("réponse secrète sans empreinte et jamais réutilisée", async () => {
    const handler = vi.fn(async () => ({ secrets: { mnemonic: "public-test-fixture" } }));
    const r = await runBridgeAction("wallet.eth.reveal_seed", handler, {});
    await runBridgeAction("wallet.eth.reveal_seed", handler, {});
    expect(r.etag).toBe(""); expect(r.cache).toBe("bypass"); expect(handler).toHaveBeenCalledTimes(2);
  });
  it("no_cache et force_refresh transmis au wallet", async () => {
    const handler = vi.fn(async () => ({ balance: { partial: true } }));
    await runBridgeAction("wallet.eth.overview", handler, { no_cache: true, force_refresh: true, chain_id: 8453 });
    expect(handler).toHaveBeenCalledWith({ no_cache: true, force_refresh: true, chain_id: 8453 });
  });
});