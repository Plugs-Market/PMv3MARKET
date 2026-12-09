import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";

/**
 * Le rattrapage du schéma (kit-schema-audit) recrée tout ce que l'empreinte de
 * référence attend. Si une migration supprime une table, une colonne ou un
 * index sans que l'empreinte soit mise à jour, le rattrapage le recréerait
 * sur chaque boutique. On rejoue donc l'historique des migrations, dans
 * l'ordre réel d'installation, pour connaître le dernier geste sur chaque objet.
 */
const ID = String.raw`(?:public\.)?"?([a-z_][a-z0-9_]*)"?`;

function migrationFiles(): string[] {
  const base = readdirSync("drizzle/base").filter((f) => f.endsWith(".sql")).sort().map((f) => `drizzle/base/${f}`);
  const journal = JSON.parse(readFileSync("drizzle/migrations/meta/_journal.json", "utf8")) as {
    entries: { idx: number; tag: string }[];
  };
  const ordered = [...journal.entries].sort((a, b) => a.idx - b.idx).map((e) => `drizzle/migrations/${e.tag}.sql`);
  return [...base, ...ordered];
}

function replay() {
  const tables = new Map<string, boolean>();
  const columns = new Map<string, boolean>();
  const indexes = new Map<string, boolean>();
  for (const file of migrationFiles()) {
    const sql = readFileSync(file, "utf8").replace(/--[^\n]*/g, "").toLowerCase();
    for (const statement of sql.split(";")) {
      const created = new RegExp(String.raw`create\s+table\s+(?:if\s+not\s+exists\s+)?${ID}`).exec(statement);
      if (created) {
        tables.set(created[1]!, true);
        for (const key of [...columns.keys()]) if (key.startsWith(`${created[1]}.`)) columns.delete(key);
      }
      // « ALTER PUBLICATION … DROP TABLE » retire une table du temps réel, sans la supprimer.
      const dropped = /alter\s+publication/.test(statement) ? null : /drop\s+table\s+(?:if\s+exists\s+)?([^;]+)/.exec(statement);
      if (dropped) {
        for (const part of dropped[1]!.replace(/\b(cascade|restrict)\b/g, "").split(",")) {
          const name = new RegExp(`^\\s*${ID}\\s*$`).exec(part)?.[1];
          if (name) tables.set(name, false);
        }
      }
      const altered = new RegExp(String.raw`alter\s+table\s+(?:if\s+exists\s+)?(?:only\s+)?${ID}`).exec(statement);
      if (altered) {
        const t = altered[1]!;
        for (const m of statement.matchAll(new RegExp(String.raw`add\s+column\s+(?:if\s+not\s+exists\s+)?"?([a-z_][a-z0-9_]*)"?`, "g")))
          columns.set(`${t}.${m[1]}`, true);
        for (const m of statement.matchAll(new RegExp(String.raw`drop\s+column\s+(?:if\s+exists\s+)?"?([a-z_][a-z0-9_]*)"?`, "g")))
          columns.set(`${t}.${m[1]}`, false);
      }
      for (const m of statement.matchAll(/create\s+(?:unique\s+)?index\s+(?:concurrently\s+)?(?:if\s+not\s+exists\s+)?"?([a-z_][a-z0-9_]*)"?/g))
        indexes.set(m[1]!, true);
      for (const m of statement.matchAll(/drop\s+index\s+(?:concurrently\s+)?(?:if\s+exists\s+)?(?:public\.)?"?([a-z_][a-z0-9_]*)"?/g))
        indexes.set(m[1]!, false);
    }
  }
  return { tables, columns, indexes };
}

const expected = JSON.parse(readFileSync("src/lib/kit-schema-expected.json", "utf8")).tables as Record<
  string,
  { name: string }[]
>;
const objects = JSON.parse(readFileSync("src/lib/kit-schema-objects.json", "utf8")).objects as {
  k: string;
  t: string | null;
  n: string;
}[];

describe("empreinte du schéma et migrations de suppression", () => {
  const { tables, columns, indexes } = replay();

  it("ne contient aucune table supprimée par une migration", () => {
    expect(Object.keys(expected).filter((t) => tables.get(t) === false)).toEqual([]);
  });

  it("ne contient aucune colonne supprimée par une migration", () => {
    const retired = Object.entries(expected).flatMap(([t, cols]) =>
      cols.filter((c) => columns.get(`${t}.${c.name}`) === false).map((c) => `${t}.${c.name}`),
    );
    expect(retired).toEqual([]);
  });

  it("ne contient aucun objet rattaché à une table supprimée, ni index supprimé", () => {
    const orphans = objects.filter((o) => (o.t && tables.get(o.t) === false) || (o.k === "index" && indexes.get(o.n) === false));
    expect(orphans.map((o) => `${o.k}:${o.t}:${o.n}`)).toEqual([]);
  });

  it("voit bien les suppressions récentes (contrôle du rejeu)", () => {
    expect(tables.get("bitrefill_invoices")).toBe(false);
    expect(columns.get("products.kinguin_product_id")).toBe(false);
    expect(indexes.get("idx_products_bitrefill_product_id")).toBe(false);
  });
});
