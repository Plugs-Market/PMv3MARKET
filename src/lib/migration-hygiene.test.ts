import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";

const ORIGIN_REF = "fjnlealojdadgtldlzyy";
// Fichiers historiques verrouillés, corrigés à l'installation par 0041 (kit.cron.retarget).
const LEGACY_ORIGIN = new Set([
  "20260612195454_6990380e-ad39-403e-8604-dadf9d4d173b.sql",
  "20260725000121_ea38d4fd-dd0f-4ceb-a7d8-f6fa1d3c68cc.sql",
]);
// Schéma de base : regroupe tel quel les anciennes migrations supabase (dont les deux
// fichiers ci-dessus), corrigées à l'installation par 0041 (kit.cron.retarget).
LEGACY_ORIGIN.add("0000_schema_de_base.sql");

const files = [
  ...readdirSync("drizzle/base").filter((f) => f.endsWith(".sql")).map((f) => ["drizzle/base", f] as const),
  ...readdirSync("drizzle/migrations").filter((f) => f.endsWith(".sql")).map((f) => ["drizzle/migrations", f] as const),
];
const code = (src: string) => src.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");

describe("hygiène des migrations pour les remix VPS", () => {
  it("aucune ligne orpheline après un bloc commenté", () => {
    for (const [dir, f] of files) {
      const src = readFileSync(`${dir}/${f}`, "utf8");
      const lines = src.split("\n");
      lines.forEach((l, i) => {
        if (/^\s*[),;(]+\s*;?\s*$/.test(l) && i > 0 && (lines[i - 1] ?? "").trim().startsWith("--"))
          expect.fail(`${f}:${i + 1} ligne orpheline « ${l.trim()} »`);
      });
    }
  });
  it("aucune nouvelle migration ne cible l'adresse de la boutique d'origine", () => {
    for (const [dir, f] of files) {
      if (LEGACY_ORIGIN.has(f)) continue;
      expect(code(readFileSync(`${dir}/${f}`, "utf8")).includes(ORIGIN_REF), f).toBe(false);
    }
  });
});
