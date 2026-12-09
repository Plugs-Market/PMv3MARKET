import { afterAll, describe, expect, it, vi } from "vitest";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "pmv3-run-"));
process.env["PMV3_RUN_DIR"] = dir;
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { rpc: vi.fn() } }));
vi.mock("@/lib/kit-schema-install.server", () => ({ ensureKitSchema: async () => ({ bootstrap: { available: false } }) }));
const { BRIDGE_ACTIONS, BRIDGE_CAPABILITIES } = await import("./panel-bridge-actions.server");
const { resolveBridgePolicy } = await import("./panel-bridge-cache.server");

afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("diagnostic du serveur via le pont signé", () => {
  it("annoncé et jamais mis en cache", () => {
    for (const a of ["server.doctor.run", "server.doctor.result", "server.backup.run", "server.backup.result", "server.update.run", "server.update.result", "server.restart.run", "server.restart.result"]) {
      expect(BRIDGE_CAPABILITIES).toContain(a);
      expect(resolveBridgePolicy(a).kind).toBe("bypass");
    }
  });

  it("dépose une demande horodatée, sans rien exécuter", async () => {
    const r = (await BRIDGE_ACTIONS["server.doctor.run"]!({})) as Record<string, unknown>;
    expect(r["available"]).toBe(true);
    expect(readFileSync(join(dir, "doctor.request"), "utf8").trim()).toBe(r["requested_at"]);
  });

  it("ne relance pas un diagnostic déjà en cours", async () => {
    writeFileSync(join(dir, "doctor.json"), JSON.stringify({ state: "running", requested_at: "x", started_at: new Date().toISOString() }));
    const r = (await BRIDGE_ACTIONS["server.doctor.run"]!({})) as Record<string, unknown>;
    expect(r["already_running"]).toBe(true);
  });

  it("relit le résultat écrit par l'hôte", async () => {
    writeFileSync(join(dir, "doctor.json"), JSON.stringify({ state: "done", requested_at: "a", started_at: "b", finished_at: "c", exit_code: 1, output: "  ÉCHEC  kong" }));
    const r = (await BRIDGE_ACTIONS["server.doctor.result"]!({})) as { available: boolean; result: Record<string, unknown> };
    expect(r.available).toBe(true);
    expect(r.result).toMatchObject({ state: "done", exit_code: 1, output: "  ÉCHEC  kong" });
  });

  it("sauvegarde : demande séparée, pas de relance juste après une sauvegarde", async () => {
    const r = (await BRIDGE_ACTIONS["server.backup.run"]!({})) as Record<string, unknown>;
    expect(r["available"]).toBe(true);
    expect(readFileSync(join(dir, "backup.request"), "utf8").trim()).toBe(r["requested_at"]);
    writeFileSync(join(dir, "backup.json"), JSON.stringify({ state: "done", requested_at: r["requested_at"], finished_at: new Date().toISOString(), exit_code: 0, output: "  OK  Sauvegarde" }));
    const again = (await BRIDGE_ACTIONS["server.backup.run"]!({})) as Record<string, unknown>;
    expect(again["cooldown"]).toBe(true);
    const res = (await BRIDGE_ACTIONS["server.backup.result"]!({})) as { result: Record<string, unknown> };
    expect(res.result).toMatchObject({ state: "done", exit_code: 0 });
  });

  it("mise à jour : réservée aux serveurs prêts, version x.y.z uniquement", async () => {
    const before = (await BRIDGE_ACTIONS["server.update.run"]!({ version: "4.150.0" })) as Record<string, unknown>;
    expect(before["available"]).toBe(false); // service de mise à jour pas encore installé
    expect(String(before["message"])).toContain("terminal");
    writeFileSync(join(dir, "update.enabled"), "");
    const bad = (await BRIDGE_ACTIONS["server.update.run"]!({ version: "4.150.0; rm -rf /" })) as Record<string, unknown>;
    expect(bad["cooldown"]).toBe(true);
    expect(existsSync(join(dir, "update.request"))).toBe(false);
    const r = (await BRIDGE_ACTIONS["server.update.run"]!({ version: "4.150.0" })) as Record<string, unknown>;
    expect(r["available"]).toBe(true);
    expect(readFileSync(join(dir, "update.version"), "utf8").trim()).toBe("4.150.0");
    expect(readFileSync(join(dir, "update.request"), "utf8").trim()).toBe(r["requested_at"]);
    const res = (await BRIDGE_ACTIONS["server.update.result"]!({})) as Record<string, unknown>;
    expect(res["installed_version"]).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it("redémarrage : réservé aux serveurs prêts, simple demande horodatée", async () => {
    const before = (await BRIDGE_ACTIONS["server.restart.run"]!({})) as Record<string, unknown>;
    expect(before["available"]).toBe(false);
    writeFileSync(join(dir, "restart.enabled"), "");
    const r = (await BRIDGE_ACTIONS["server.restart.run"]!({})) as Record<string, unknown>;
    expect(r["available"]).toBe(true);
    expect(readFileSync(join(dir, "restart.request"), "utf8").trim()).toBe(r["requested_at"]);
    writeFileSync(join(dir, "restart.json"), JSON.stringify({ state: "done", finished_at: new Date().toISOString(), exit_code: 0, output: "" }));
    expect(((await BRIDGE_ACTIONS["server.restart.run"]!({})) as Record<string, unknown>)["cooldown"]).toBe(true);
  });

  it("indisponible sans dossier partagé (VPS non mis à jour)", async () => {
    rmSync(dir, { recursive: true, force: true });
    const r = (await BRIDGE_ACTIONS["server.doctor.run"]!({})) as Record<string, unknown>;
    expect(r["available"]).toBe(false);
    expect(String(r["message"])).toContain("mettez à jour votre serveur");
  });
});
