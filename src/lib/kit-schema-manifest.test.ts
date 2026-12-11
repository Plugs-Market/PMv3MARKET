import { describe, expect, it } from "vitest";
import { existsSync, readdirSync, readFileSync } from "node:fs";

const m = JSON.parse(readFileSync("src/lib/kit-schema-manifest.json", "utf8"));

describe("manifeste du kit", () => {
  it("annonce le kit 4.146.1 demandé", () => {
    expect(m.kit_version).toBe("4.146.1");
  });
  it("chaque fichier du kit existe", () => {
    for (const f of m.kit_files) expect(existsSync(f), f).toBe(true);
  });
  it("chaque migration drizzle est déclarée", () => {
    const declared = new Set([
      ...m.installable,
      ...m.privileged,
      ...m.excluded.map((e: { file: string }) => e.file),
    ]);
    for (const f of readdirSync("drizzle/migrations").filter((x) => x.endsWith(".sql")))
      expect(declared.has(f), f).toBe(true);
    for (const f of m.workflow_order) expect(existsSync(`drizzle/migrations/${f}`), f).toBe(true);
  });
  it("garde un inventaire sans doublon et entièrement exécutable", () => {
    const installable = m.installable as string[];
    const privileged = m.privileged as string[];
    expect(new Set(installable).size).toBe(installable.length);
    expect(new Set(privileged).size).toBe(privileged.length);
    expect(installable.filter((f) => privileged.includes(f))).toEqual([]);
    expect(m.workflow_order).toEqual(installable);
    expect(installable).toContain("0011_kit_auto_bootstrap_4946.sql");
  });
  it("la version du pont correspond", () => {
    const src = readFileSync("src/lib/panel-bridge-actions.server.ts", "utf8");
    expect(src).toContain(`BRIDGE_KIT_VERSION = "${m.kit_version}"`);
  });
});

describe("empreinte du schéma", () => {
  it("est déclarée dans le kit et non vide", () => {
    const exp = JSON.parse(readFileSync("src/lib/kit-schema-expected.json", "utf8"));
    expect(m.kit_files).toContain("src/lib/kit-schema-expected.json");
    expect(Object.keys(exp.tables).length).toBeGreaterThan(50);
  });
});
