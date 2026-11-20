import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const TABLES = ["categories", "subcategories", "farms", "faq_items", "blog_posts", "blog_categories"];
const stripComments = (sql: string) => sql.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");

describe("nouveaux remix : base vide", () => {
  for (const dir of ["supabase/migrations", "drizzle/migrations"]) {
    let files: string[] = [];
    try { files = readdirSync(dir).filter((f) => f.endsWith(".sql")); } catch { continue; }
    it(`aucune donnée vitrine insérée dans ${dir}`, () => {
      const bad: string[] = [];
      for (const f of files) {
        const sql = stripComments(readFileSync(join(dir, f), "utf8"));
        for (const t of TABLES) {
          if (new RegExp(`insert\\s+into\\s+(public\\.)?${t}\\b`, "i").test(sql)) bad.push(`${f}:${t}`);
        }
      }
      expect(bad).toEqual([]);
    });
  }
});
