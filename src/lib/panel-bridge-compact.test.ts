import { beforeEach, describe, expect, it, vi } from "vitest";
import { BRIDGE_ACTIONS, BRIDGE_CAPABILITIES, bridgeCapabilitiesFast } from "./panel-bridge-actions.server";
import { resolveBridgePolicy } from "./panel-bridge-cache.server";

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { rpc } }));
vi.mock("@/lib/kit-schema-install.server", () => ({ ensureKitSchema: async () => ({ bootstrap: { available: false } }) }));

describe("compactage via le pont signé", () => {
  beforeEach(() => rpc.mockReset());

  it("annonce l’action disponible et la classe comme écriture sans cache", () => {
    expect(typeof BRIDGE_ACTIONS["cron.logs.compact"]).toBe("function");
    expect(BRIDGE_CAPABILITIES).toContain("cron.logs.compact");
    expect(bridgeCapabilitiesFast()).toContain("cron.logs.compact");
    expect(resolveBridgePolicy("cron.logs.compact").kind).toBe("write");
  });

  it("transmet la confirmation explicite et retourne les mesures réelles", async () => {
    const result = { ok: true, http_before: 1024, http_after: 0, runs_before: 2048, runs_after: 512, runs_kept: 3 };
    rpc.mockResolvedValue({ data: result, error: null });
    const handler = BRIDGE_ACTIONS["cron.logs.compact"];
    if (!handler) throw new Error("Missing action");
    expect(await handler({ force: true })).toEqual(result);
    expect(rpc).toHaveBeenCalledWith("compact_automation_logs", { p_force: true });
    await handler({ force: "true" });
    expect(rpc).toHaveBeenLastCalledWith("compact_automation_logs", { p_force: false });
  });

  it("signale un schéma manquant au lieu de simuler un succès", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "PGRST202", message: "missing function" } });
    const handler = BRIDGE_ACTIONS["cron.logs.compact"];
    if (!handler) throw new Error("Missing action");
    await expect(handler({ force: true })).rejects.toThrow("compact_logs_schema_missing");
  });

  it("propage les autres erreurs sans les qualifier d’action indisponible", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "57014", message: "timeout" } });
    const handler = BRIDGE_ACTIONS["cron.logs.compact"];
    if (!handler) throw new Error("Missing action");
    await expect(handler({ force: true })).rejects.toThrow("compact_logs_failed: timeout");
  });

  it("signale une tâche concurrente sans annoncer un compactage réussi", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "55P03", message: "lock timeout" } });
    const handler = BRIDGE_ACTIONS["cron.logs.compact"];
    if (!handler) throw new Error("Missing action");
    await expect(handler({ force: true })).rejects.toThrow("compact_logs_busy");
  });
});