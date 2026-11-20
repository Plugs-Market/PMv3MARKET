import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";

const ORIGIN_REF = "fjnlealojdadgtldlzyy";
// Fichiers historiques verrouillés, corrigés à l'installation par 0041 (kit.cron.retarget).
const LEGACY_ORIGIN = new Set([
  "20260612195454_6990380e-ad39-403e-8604-dadf9d4d173b.sql",
  "20260725000121_ea38d4fd-dd0f-4ceb-a7d8-f6fa1d3c68cc.sql",
]);
// Fichier historique verrouillé dont la ligne orpheline est neutralisée par le script VPS.
const LEGACY_ORPHAN = new Set(["20260808102731_b4af6246-6cba-4f9a-941f-0eeb360fb3e1.sql"]);

const files = [
  ...readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).map((f) => ["supabase/migrations", f] as const),
  ...readdirSync("drizzle/migrations").filter((f) => f.endsWith(".sql")).map((f) => ["drizzle/migrations", f] as const),
];
const code = (src: string) => src.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");

describe("hygiène des migrations pour les remix VPS", () => {
  it("aucune ligne orpheline après un bloc commenté", () => {
    for (const [dir, f] of files) {
      if (LEGACY_ORPHAN.has(f)) continue;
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
